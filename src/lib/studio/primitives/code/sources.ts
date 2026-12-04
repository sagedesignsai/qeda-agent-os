/**
 * lib/studio/primitives/code/sources.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Source registry for sandboxed code primitives.
 *
 * Built-ins are compiled into the app. Installed packs will register their
 * vendored files here (phase 6) so the renderer can resolve an `execution.entry`
 * without touching the filesystem.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const SOURCES = new Map<string, string>();

export function registerCodePrimitiveSource(entry: string, source: string): void {
  SOURCES.set(entry, source);
}

export function getCodePrimitiveSource(entry: string): string | undefined {
  return SOURCES.get(entry);
}

export function hasCodePrimitiveSource(entry: string): boolean {
  return SOURCES.has(entry);
}

export function listCodePrimitiveEntries(): string[] {
  return [...SOURCES.keys()];
}
