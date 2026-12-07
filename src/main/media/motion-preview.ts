/**
 * main/media/motion-preview.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Serves `qeda-media://motion-preview/<projectId>/<file>.png` — still-frame
 * previews rendered by the hidden Motion export window for the Motion Copilot.
 *
 * Allow-listed to `[A-Za-z0-9_-]+` project IDs and `[A-Za-z0-9_-]+.png`
 * filenames under `userData/motion-previews` with strict path containment.
 */

import path from 'node:path';
import { app } from 'electron';
import { serveFileRequest } from './http.js';

const PROJECT_ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const FILE_NAME_PATTERN = /^[A-Za-z0-9_-]+\.png$/;

export async function serveMotionPreview(request: Request): Promise<Response> {
  let segments: string[];
  try {
    segments = new URL(request.url).pathname
      .split('/')
      .filter(Boolean)
      .map((part) => decodeURIComponent(part));
  } catch {
    return new Response(null, { status: 400 });
  }

  const [projectId, filename] = segments;
  if (
    segments.length !== 2 ||
    !PROJECT_ID_PATTERN.test(projectId ?? '') ||
    !FILE_NAME_PATTERN.test(filename ?? '')
  ) {
    return new Response(null, { status: 404 });
  }

  const previewsRoot = path.join(app.getPath('userData'), 'motion-previews');
  const filePath = path.join(previewsRoot, projectId, filename);
  if (!filePath.startsWith(previewsRoot + path.sep)) {
    return new Response(null, { status: 404 });
  }

  return serveFileRequest(request, filePath);
}
