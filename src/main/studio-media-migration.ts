/**
 * main/studio-media-migration.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * One-time bridge from global/absolute media to project-local storage.
 *
 * Projects created before project-local storage reference imported files by
 * absolute path.  This migration copies each existing file into the owning
 * project's `showcase/media/` folder, rewrites the stored path to a relative
 * one, and marks the asset with `migratedAt`.  The original file is left in
 * place, so a failed copy only leaves the asset on its old path for the next
 * launch.
 *
 * Runs once per process, in the background: a large library must not delay
 * the Studio window from opening, and the protocol handler still serves the
 * absolute path until the rewrite lands.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  listStudioMediaAssetTakeRecords,
  updateStudioTakeMediaAssets,
  type StudioMediaAsset,
} from './db/studio-store.js';
import { isAbsoluteMediaPath } from '../lib/studio/media-paths.js';
import { archiveImportedMedia } from './studio-project-media.js';

export interface StudioMediaMigrationSummary {
  takes: number;
  assets: number;
  copied: number;
  failed: number;
}

/**
 * Copy every absolute media asset that has an owning project.
 *
 * Migration is idempotent: relative paths are skipped, so a second launch
 * does nothing.  A failed copy is reported and retried next time.
 */
export async function migrateLegacyStudioMedia(
  options: { now?: () => number } = {},
): Promise<StudioMediaMigrationSummary> {
  const now = options.now ?? Date.now;
  const summary: StudioMediaMigrationSummary = {
    takes: 0,
    assets: 0,
    copied: 0,
    failed: 0,
  };

  for (const record of listStudioMediaAssetTakeRecords()) {
    if (!record.projectId) continue;

    let changed = false;
    const migrated: StudioMediaAsset[] = [];

    for (const asset of record.assets) {
      summary.assets++;
      if (!isAbsoluteMediaPath(asset.path)) {
        migrated.push(asset);
        continue;
      }

      try {
        const archived = await archiveImportedMedia({
          projectId: record.projectId,
          sourcePath: asset.path,
          fileName: asset.name,
          kind: asset.kind,
        });
        migrated.push({
          ...asset,
          projectId: archived.projectId ?? record.projectId,
          path: archived.path,
          webPath: archived.webPath ?? asset.webPath,
          migratedAt: Math.floor(now() / 1000),
        });
        summary.copied++;
        changed = true;
      } catch (error) {
        console.warn(
          '[studio] Could not migrate media asset:',
          asset.path,
          error instanceof Error ? error.message : error,
        );
        summary.failed++;
        migrated.push(asset);
      }
    }

    if (changed) {
      try {
        updateStudioTakeMediaAssets(record.takeId, migrated);
        summary.takes++;
      } catch (error) {
        console.warn(
          '[studio] Could not save migrated media assets:',
          record.takeId,
          error instanceof Error ? error.message : error,
        );
      }
    }
  }

  if (summary.copied > 0) {
    console.info(
      `[studio] Migrated ${summary.copied} media asset(s) into project storage.`,
    );
  }
  return summary;
}

let scheduled = false;

/** Start the migration once per process without blocking startup. */
export function scheduleLegacyStudioMediaMigration(): void {
  if (scheduled) return;
  scheduled = true;
  void migrateLegacyStudioMedia().catch((error) => {
    console.warn(
      '[studio] Media migration failed:',
      error instanceof Error ? error.message : error,
    );
  });
}
