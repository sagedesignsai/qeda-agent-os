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
const SOURCE_FILES = new Map<string, Readonly<Record<string, string>>>();

/** Register sandbox source plus optional vendored `data:image/*` files. */
export function registerCodePrimitiveSource(
  entry: string,
  source: string,
  files: Readonly<Record<string, string>> = {},
): void {
  SOURCES.set(entry, source);
  SOURCE_FILES.set(entry, { ...files });
}

export function getCodePrimitiveSource(entry: string): string | undefined {
  return SOURCES.get(entry);
}

export function unregisterCodePrimitiveSource(entry: string): void {
  SOURCES.delete(entry);
  SOURCE_FILES.delete(entry);
}

/** Resolve only files explicitly named by the manifest. */
export function getCodePrimitiveFiles(
  entry: string,
  requested: readonly string[] = [],
): Record<string, string> {
  if (requested.length > 12) {
    throw new Error('A code primitive may request at most 12 vendored image files');
  }
  const registered = SOURCE_FILES.get(entry) ?? {};
  const result: Record<string, string> = Object.create(null) as Record<string, string>;
  let totalLength = 0;
  for (const name of requested) {
    const dataUrl = registered[name];
    if (!dataUrl || !/^data:image\/(?:png|jpeg|webp|gif|svg\+xml);/i.test(dataUrl)) {
      throw new Error(`Code primitive file "${name}" is missing or is not a vendored image`);
    }
    if (dataUrl.length > 8_000_000) {
      throw new Error(`Code primitive file "${name}" exceeds the 8 MB limit`);
    }
    totalLength += dataUrl.length;
    if (totalLength > 20_000_000) {
      throw new Error('Code primitive vendored images exceed the 20 MB total limit');
    }
    result[name] = dataUrl;
  }
  return result;
}

export function hasCodePrimitiveSource(entry: string): boolean {
  return SOURCES.has(entry);
}

export function listCodePrimitiveEntries(): string[] {
  return [...SOURCES.keys()];
}
