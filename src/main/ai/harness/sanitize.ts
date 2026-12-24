/**
 * main/ai/harness/sanitize.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Bounded JSON-safe copies for the harness trace and timeline.
 *
 * Large payloads, base64 images and data URLs are truncated or replaced so a
 * multi-megabyte tool result cannot flood the terminal or the JSONL trace. The
 * full database state stays available in the separate state artifact.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const DEFAULT_MAX_STRING = 2_000;
export const DEFAULT_MAX_ARRAY = 50;
export const DEFAULT_MAX_OBJECT_KEYS = 100;
export const DEFAULT_MAX_DEPTH = 6;

export interface SanitizeOptions {
  maxString?: number;
  maxArray?: number;
  maxObjectKeys?: number;
  maxDepth?: number;
}

function looksLikeBase64(value: string): boolean {
  return value.length > 400 && /^[A-Za-z0-9+/=\r\n]+$/.test(value.slice(0, 200));
}

/** Deep copy a value with bounded strings, arrays, objects and depth. */
export function sanitizeValue(
  value: unknown,
  options: SanitizeOptions = {},
  depth = 0,
): unknown {
  const maxString = options.maxString ?? DEFAULT_MAX_STRING;
  const maxArray = options.maxArray ?? DEFAULT_MAX_ARRAY;
  const maxObjectKeys = options.maxObjectKeys ?? DEFAULT_MAX_OBJECT_KEYS;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;

  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('data:') && value.length > 120) {
      return `[data-url omitted, ${value.length} chars]`;
    }
    if (looksLikeBase64(value)) {
      return `[base64 omitted, ${value.length} chars]`;
    }
    if (value.length > maxString) {
      return `${value.slice(0, maxString)}… [truncated, ${value.length} chars total]`;
    }
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'function' || typeof value === 'symbol') {
    return `[${typeof value}]`;
  }
  if (value instanceof Uint8Array) {
    return `[binary ${value.byteLength} bytes]`;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeValue(value.message, options, depth + 1),
    };
  }
  if (depth >= maxDepth) return '[max depth reached]';
  if (Array.isArray(value)) {
    const head = value.slice(0, maxArray).map((item) => sanitizeValue(item, options, depth + 1));
    if (value.length > maxArray) {
      head.push(`… [${value.length - maxArray} more items]`);
    }
    return head;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>);
    for (const [key, entry] of entries.slice(0, maxObjectKeys)) {
      out[key] = sanitizeValue(entry, options, depth + 1);
    }
    if (entries.length > maxObjectKeys) {
      out['…'] = `[${entries.length - maxObjectKeys} more keys]`;
    }
    return out;
  }
  return String(value);
}
