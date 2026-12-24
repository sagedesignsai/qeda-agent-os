/** Shared video assets stay live while an evaluated clip uses them. */
export function shouldPauseSharedVideo(
  assetId: string,
  activeSharedVideoAssetIds: ReadonlySet<string>,
): boolean {
  return !activeSharedVideoAssetIds.has(assetId);
}
