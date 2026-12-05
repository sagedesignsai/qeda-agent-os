/**
 * lib/studio/voiceover/history.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Turns the flat, persisted TTS asset list into the grouped take history the
 * Voiceover Studio shows. A "group" is one generation request: assets with the
 * same label created within a short window. No fabricated takes — empty groups
 * are simply omitted.
 */

import type { TtsAsset } from '@/lib/tts/types';

const GROUP_WINDOW_MS = 5 * 60 * 1000;

export interface VoiceoverAssetGroup {
  id: string;
  label: string;
  text: string;
  createdAt: number;
  /** Oldest → newest, so variation numbers read naturally. */
  assets: TtsAsset[];
}

export function voiceoverAssetLabel(asset: TtsAsset): string {
  return (asset.label || '').trim() || 'Voiceover';
}

export function groupVoiceoverAssets(
  assets: TtsAsset[],
): VoiceoverAssetGroup[] {
  const sorted = [...assets].sort((a, b) => b.createdAt - a.createdAt);
  const groups: Array<
    Omit<VoiceoverAssetGroup, 'assets'> & { raw: TtsAsset[] }
  > = [];

  for (const asset of sorted) {
    const label = voiceoverAssetLabel(asset);
    const current = groups[groups.length - 1];
    if (
      current &&
      current.label === label &&
      Math.abs(current.createdAt - asset.createdAt) <= GROUP_WINDOW_MS
    ) {
      current.raw.push(asset);
      continue;
    }
    groups.push({
      id: `${label}-${asset.createdAt}-${asset.id}`,
      label,
      text: asset.text,
      createdAt: asset.createdAt,
      raw: [asset],
    });
  }

  return groups.map((group) => ({
    id: group.id,
    label: group.label,
    text: group.text,
    createdAt: group.createdAt,
    assets: [...group.raw].reverse(),
  }));
}

export function favoriteVoiceoverAssets(
  assets: TtsAsset[],
  favoriteIds: ReadonlySet<string>,
): TtsAsset[] {
  return assets
    .filter((asset) => favoriteIds.has(asset.id))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export const VOICEOVER_FAVORITES_STORAGE_PREFIX = 'qeda.voiceover.favorites';

export function voiceoverFavoritesStorageKey(
  projectId?: string | null,
): string {
  return `${VOICEOVER_FAVORITES_STORAGE_PREFIX}.${projectId || 'global'}`;
}

export function readFavoriteVoiceoverIds(
  projectId?: string | null,
): Set<string> {
  try {
    const raw = window.localStorage.getItem(
      voiceoverFavoritesStorageKey(projectId),
    );
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

export function writeFavoriteVoiceoverIds(
  projectId: string | null | undefined,
  ids: ReadonlySet<string>,
): void {
  try {
    window.localStorage.setItem(
      voiceoverFavoritesStorageKey(projectId),
      JSON.stringify([...ids]),
    );
  } catch {
    // Storage can be unavailable (private mode, quota). Favourites then last
    // for the session only; the rest of the studio keeps working.
  }
}
