/**
 * Shared localhost URL extraction used by Terminal output and Builder preview.
 */

export const LOCALHOST_REGEX =
  /(https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?(?:\/[^\s"')\]]*)?)/gi;

export function extractLocalhostUrls(text: string): string[] {
  if (!text) return [];
  const matches = text.match(LOCALHOST_REGEX);
  if (!matches) return [];
  const cleaned = matches.map((u) => u.replace(/[.,;:)\]]+$/, ''));
  return Array.from(new Set(cleaned));
}
