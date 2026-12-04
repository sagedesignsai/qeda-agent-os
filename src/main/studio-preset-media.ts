/**
 * main/studio-preset-media.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Preset application can receive raw video paths. Those imports must follow
 * the same project-local rules as the Media panel, otherwise presets become the
 * one workflow that still stores absolute external paths.
 *
 * This helper copies each path into the project's `showcase/media/` folder,
 * adds (or reuses) a media-pool asset, and rewrites the preset input to reference
 * that asset by id. The pure preset code then runs against the normalized pool.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import path from 'node:path';

import { createMediaAsset } from '../lib/studio/editing/media.js';
import type {
  ApplyShowcasePresetInput,
  ShowcasePresetRecordingInput,
} from '../lib/studio/showcase-presets.js';
import type { StudioMediaAsset, StudioTake } from '../lib/studio/types.js';
import {
  archiveImportedMedia,
  resolveShowcaseStoredPath,
} from './studio-project-media.js';

export interface PreparedPresetMedia {
  take: StudioTake;
  input: ApplyShowcasePresetInput;
  error?: string;
}

/**
 * Archive preset video paths and convert them to asset references.
 *
 * Already-copied media is detected by its resolved absolute path, so applying
 * the same preset twice does not duplicate the asset or the file.
 */
export async function archivePresetVideoPaths(
  take: StudioTake,
  input: ApplyShowcasePresetInput,
): Promise<PreparedPresetMedia> {
  const projectId = take.projectId;
  const videos = input.videos ?? input.recordings;
  if (!projectId || !videos || videos.length === 0) {
    return { take, input };
  }

  const assets: StudioMediaAsset[] = [...(take.mediaAssets ?? [])];
  const assetIdByPath = new Map<string, string>();

  const discoverExisting = (absolutePath: string): StudioMediaAsset | undefined => {
    for (const asset of assets) {
      if (asset.kind !== 'video') continue;
      const owner = asset.projectId ?? projectId;
      const resolved = resolveShowcaseStoredPath(owner, asset.path);
      if (resolved && path.resolve(resolved) === path.resolve(absolutePath)) {
        return asset;
      }
    }
    return undefined;
  };

  const nextVideos: ShowcasePresetRecordingInput[] = [];

  try {
    for (const video of videos) {
      if (video.assetId || !video.path) {
        nextVideos.push(video);
        continue;
      }

      const archived = await archiveImportedMedia({
        projectId,
        sourcePath: video.path,
        fileName: video.name,
        kind: 'video',
      });
      const absolutePath =
        resolveShowcaseStoredPath(
          archived.projectId ?? projectId,
          archived.path,
        ) ?? path.resolve(video.path);

      const cacheKey = path.resolve(absolutePath);
      let assetId = assetIdByPath.get(cacheKey);
      if (!assetId) {
        const existing = discoverExisting(absolutePath);
        if (existing) {
          assetId = existing.id;
        } else {
          const asset = createMediaAsset({
            path: archived.path,
            projectId: archived.projectId,
            webPath: archived.webPath,
            kind: 'video',
            name: video.name,
            durationMs: video.durationMs,
          });
          assets.push(asset);
          assetId = asset.id;
        }
        assetIdByPath.set(cacheKey, assetId);
      }

      nextVideos.push({ ...video, assetId });
    }
  } catch (error) {
    return {
      take,
      input,
      error:
        error instanceof Error
          ? `Could not copy preset video into the project: ${error.message}`
          : 'Could not copy preset video into the project.',
    };
  }

  return {
    take: { ...take, mediaAssets: assets },
    input: {
      ...input,
      videos: nextVideos,
      ...(input.recordings ? { recordings: nextVideos } : {}),
    },
  };
}
