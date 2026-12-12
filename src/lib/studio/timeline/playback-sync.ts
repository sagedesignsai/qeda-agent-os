/**
 * Correct multi-track video drift only after it becomes visible, and never
 * interrupt a seek that the media element is already processing.
 */
export const MULTITRACK_VIDEO_DRIFT_TOLERANCE_MS = 120;

export function shouldSeekForPlaybackDrift(
  driftMs: number,
  isSeeking: boolean,
): boolean {
  return (
    !isSeeking &&
    Number.isFinite(driftMs) &&
    driftMs > MULTITRACK_VIDEO_DRIFT_TOLERANCE_MS
  );
}
