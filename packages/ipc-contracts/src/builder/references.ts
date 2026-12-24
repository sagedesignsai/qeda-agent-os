/**
 * lib/builder/references.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Reference images attached to an Architect builder session.
 *
 * The renderer displays `url` (a data URL returned by the file picker) while the
 * main process uses `path` for camera/vision work. References are session
 * inputs, not Motion assets; they never enter the project bundle.
 */

export interface BuilderReference {
  id: string;
  name: string;
  path: string;
  /** Data URL for the renderer thumbnail. */
  url: string;
  mimeType: string;
  width?: number;
  height?: number;
  createdAt: string;
}