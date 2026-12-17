import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TraceProject } from '../../lib/trace/types';

const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 96 * 1024 * 1024;

const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

export interface BundledTraceProjectMedia {
  project: TraceProject;
  bundledMediaCount: number;
  unresolvedMedia: string[];
}

function localImagePath(source: string, projectDirectory: string): string | null {
  if (path.isAbsolute(source)) return source;
  if (/^file:/i.test(source)) {
    try {
      return fileURLToPath(new URL(source));
    } catch {
      return null;
    }
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(source) || source.startsWith('//')) {
    return null;
  }
  return path.resolve(projectDirectory, source);
}

/**
 * Trace's project file picker normally embeds images as data URIs already.
 * Imported SVGs and pasted local paths can still refer to files outside the
 * document bundle, so inline supported local image files when making a
 * Showcase-owned package. Network URLs are deliberately left linked.
 */
export async function bundleTraceProjectMedia(
  project: TraceProject,
  projectDirectory: string,
): Promise<BundledTraceProjectMedia> {
  const bundledBySource = new Map<string, string>();
  const unresolvedMedia = new Set<string>();
  let bundledMediaCount = 0;
  let bundledByteCount = 0;
  const elements = { ...project.elements };

  for (const [id, element] of Object.entries(project.elements)) {
    if (element.type !== 'image') continue;
    const source = String(element.attributes.href ?? element.attributes.src ?? '').trim();
    if (!source || /^data:/i.test(source) || source.startsWith('#')) continue;

    const cached = bundledBySource.get(source);
    if (cached) {
      elements[id] = {
        ...element,
        attributes: { ...element.attributes, href: cached },
      };
      continue;
    }

    const filePath = localImagePath(source, projectDirectory);
    if (!filePath) {
      unresolvedMedia.add(source);
      continue;
    }

    const mime = IMAGE_MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()];
    if (!mime) {
      unresolvedMedia.add(source);
      continue;
    }

    try {
      const stat = await fs.stat(filePath);
      if (
        !stat.isFile() ||
        stat.size > MAX_IMAGE_BYTES ||
        bundledByteCount + stat.size > MAX_TOTAL_IMAGE_BYTES
      ) {
        unresolvedMedia.add(source);
        continue;
      }
      const bytes = await fs.readFile(filePath);
      if (
        bytes.byteLength > MAX_IMAGE_BYTES ||
        bundledByteCount + bytes.byteLength > MAX_TOTAL_IMAGE_BYTES
      ) {
        unresolvedMedia.add(source);
        continue;
      }
      const dataUrl = `data:${mime};base64,${bytes.toString('base64')}`;
      bundledBySource.set(source, dataUrl);
      bundledMediaCount += 1;
      bundledByteCount += bytes.byteLength;
      elements[id] = {
        ...element,
        attributes: { ...element.attributes, href: dataUrl },
      };
    } catch {
      unresolvedMedia.add(source);
    }
  }

  return {
    project: { ...project, elements },
    bundledMediaCount,
    unresolvedMedia: [...unresolvedMedia],
  };
}
