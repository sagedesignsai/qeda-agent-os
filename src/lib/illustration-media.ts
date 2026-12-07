/**
 * lib/illustration-media.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * URL builder for `qeda-media://illustration/<file>.png` (and `.svg`).
 */

export const ILLUSTRATION_HOST = 'illustration';

export function illustrationUrl(fileName: string): string {
  return `qeda-media://${ILLUSTRATION_HOST}/${encodeURIComponent(fileName)}`;
}
