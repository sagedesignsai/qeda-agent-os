/**
 * main/motion/service.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Main-process composition root for Motion project persistence.
 */

import { app } from '../runtime';
import path from 'node:path';

import { MotionProjectIndex } from './project-index.js';
import { MotionProjectStore } from './project-store.js';
import { MotionAssetStore } from './asset-store.js';
import type { MotionRenderHost } from './render-host.js';

let store: MotionProjectStore | null = null;
let assetStore: MotionAssetStore | null = null;
let renderHost: MotionRenderHost | null = null;

export function getMotionProjectStore(): MotionProjectStore {
  if (!store) {
    const directory = path.join(app.getPath('userData'), 'motion');
    store = new MotionProjectStore(directory, new MotionProjectIndex());
  }
  return store;
}

export function getMotionAssetStore(): MotionAssetStore {
  if (!assetStore) assetStore = new MotionAssetStore(getMotionProjectStore());
  return assetStore;
}

export function setMotionRenderHost(host: MotionRenderHost | null): void {
  renderHost = host;
}

export function getMotionRenderHost(): MotionRenderHost | null {
  return renderHost;
}
