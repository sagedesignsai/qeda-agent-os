/**
 * main/media/illustration.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Serves `qeda-media://illustration/<file>.(png|svg)` — SVG/PNG assets saved
 * by the Vector Graphics Specialist (`generateVectorGraphic`).
 *
 * Strictly allow-listed to `[A-Za-z0-9_-]+\.(png|svg)` under
 * `userData/illustrations` with path containment.
 */

import path from 'node:path';
import { app } from 'electron';
import { serveFileRequest } from './http.js';

const FILE_NAME_PATTERN = /^[A-Za-z0-9_-]+\.(png|svg)$/;

export async function serveIllustration(request: Request): Promise<Response> {
  let segments: string[];
  try {
    segments = new URL(request.url).pathname
      .split('/')
      .filter(Boolean)
      .map((part) => decodeURIComponent(part));
  } catch {
    return new Response(null, { status: 400 });
  }

  const [filename] = segments;
  if (segments.length !== 1 || !FILE_NAME_PATTERN.test(filename ?? '')) {
    return new Response(null, { status: 404 });
  }

  const root = path.join(app.getPath('userData'), 'illustrations');
  const filePath = path.join(root, filename);
  if (!filePath.startsWith(root + path.sep)) {
    return new Response(null, { status: 404 });
  }

  return serveFileRequest(request, filePath);
}
