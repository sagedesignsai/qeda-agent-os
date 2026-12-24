/**
 * lib/studio/primitives/pack-sync.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Renderer-side sync. The main process owns the installed-pack set; each window
 * applies that set to its own registry, because the render path reads the
 * registry synchronously.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  applyInstalledPrimitivePacks,
  type InstalledPrimitivePack,
} from './packs';

export async function syncInstalledPrimitivePacks(): Promise<void> {
  const installed = await window.electron.ipc.invoke<InstalledPrimitivePack[]>(
    'studio:primitive-pack-installed',
  );
  applyInstalledPrimitivePacks(installed);
}
