/**
 * lib/motion/preview-media.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * URL builder for `qeda-media://motion-preview/<projectId>/<file>.png`.
 */

export const MOTION_PREVIEW_HOST = 'motion-preview';

export function motionPreviewUrl(projectId: string, fileName: string): string {
  return `qeda-media://${MOTION_PREVIEW_HOST}/${encodeURIComponent(projectId)}/${encodeURIComponent(fileName)}`;
}
