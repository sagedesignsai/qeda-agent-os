/**
 * lib/studio/media-paths.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure path predicates shared by the main process and the renderer.
 *
 * Studio stores two kinds of media path:
 *
 *   - Project-relative, e.g. `media/imported-video.mp4`, resolved against
 *     `userData/projects/<projectId>/showcase`.  New media always uses this
 *     form so a project folder can be moved or copied between machines.
 *   - Absolute, used by projects created before project-local storage and by
 *     assets that still point at an external file.
 *
 * These helpers deliberately avoid `node:path` so the same rules apply in the
 * browser bundle; filesystem joining and containment checks live in
 * `main/studio-project-media.ts`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** True when a stored path is absolute (POSIX, Windows drive, or UNC). */
export function isAbsoluteMediaPath(value: string | null | undefined): boolean {
  if (!value) return false;
  if (value.startsWith('/') || value.startsWith('\\')) return true;
  if (/^[a-zA-Z]:[\\/]/.test(value)) return true;
  // Windows device paths (`\\?\C:\...`) are already covered by the backslash
  // check above; a bare scheme is not an absolute filesystem path.
  return false;
}

/** Normalize separators and drop a leading `./`, without touching `..`. */
export function normalizeMediaPath(value: string): string {
  return value
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/\/{2,}/g, '/');
}

/** True when a value is a URI scheme such as `blob:` or `data:`. */
export function hasMediaPathScheme(value: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value);
}

/**
 * True when a path can be safely joined beneath the project showcase root.
 *
 * Rejects absolute paths, URI schemes, empty/duplicate segments, and any `..`
 * segment. Callers still verify the resolved path stays inside the root, but
 * this keeps traversal input out before it reaches the filesystem.
 */
export function isSafeRelativeMediaPath(
  value: string | null | undefined,
): boolean {
  if (!value || isAbsoluteMediaPath(value) || hasMediaPathScheme(value)) {
    return false;
  }
  const normalized = normalizeMediaPath(value);
  if (!normalized) return false;
  return normalized
    .split('/')
    .every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

/** The last path segment, used as a display name and file name. */
export function mediaPathFileName(value: string): string {
  const normalized = normalizeMediaPath(value);
  const segments = normalized.split('/').filter(Boolean);
  return segments[segments.length - 1] || '';
}
