/**
 * main/media/illustrations.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The `qeda-media://illustration/<file>` host.
 *
 * Generated illustrations are ordinary files in `userData/illustrations`, but
 * the renderer must not be handed a filesystem path it then has to special-case
 * (and the model must never be able to name one). The URL therefore carries an
 * opaque filename, and this module proves that filename matches the shape the
 * `illustrate` tool writes and that the resolved path is still inside the
 * illustrations directory before serving a byte.
 *
 * Range/HEAD handling and MIME detection come from `media/http.ts`, so SVG and
 * PNG behave exactly like the other image hosts.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import path from 'node:path';
import { app } from 'electron';
import {
  ILLUSTRATION_DIR_NAME,
  ILLUSTRATION_FILE_RE,
} from '../../lib/illustration.js';
import { serveFileRequest } from './http.js';

/** Where `illustrate` writes its SVG + PNG pairs. */
export function illustrationDirectory(): string {
  return path.join(app.getPath('userData'), ILLUSTRATION_DIR_NAME);
}

function fileNameFromUrl(request: Request): string | null {
  try {
    const name = decodeURIComponent(
      new URL(request.url).pathname.replace(/^\/+/, ''),
    );
    // A URL like `/../secret` decodes to `../secret`; the allow-list rejects it.
    return ILLUSTRATION_FILE_RE.test(name) ? name : null;
  } catch {
    return null;
  }
}

export async function serveIllustration(request: Request): Promise<Response> {
  const name = fileNameFromUrl(request);
  if (!name) return new Response(null, { status: 404 });

  const directory = illustrationDirectory();
  const filePath = path.join(directory, name);

  // Belt-and-braces: even if the regex were widened later, never serve a path
  // that escaped the directory.
  if (path.dirname(filePath) !== directory) {
    return new Response(null, { status: 404 });
  }

  return serveFileRequest(request, filePath, {
    cacheControl: 'public, max-age=31536000, immutable',
    etag: `"illustration-${name}"`,
  });
}
