/**
 * lib/studio/primitives/motion/frame-host.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * In-renderer R3F host for Motion program frames. Showcase preview and export
 * both ask for individual frames at arbitrary local times; mounting Motion's
 * existing export stage offscreen keeps scene sequencing, transitions, and
 * asset readiness identical to Motion's own renderer without paying a
 * BrowserWindow round-trip per frame.
 */

import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { MotionExportStageView } from '@/components/motion/export/MotionExportApp';
import type { MotionExportStage } from '@/components/motion/export/run-motion-export';
import { waitForMotionAssets } from '@/lib/motion/asset-readiness';
import type { MotionRenderJobPayload } from '@/lib/motion/export/protocol';
import { motionProgramDurationSeconds } from '@/lib/motion/showcase-program';
import type { MotionProgramSnapshot } from '../../systems/studio/src/lib/types';
import type {
  MotionProgramFrameBackend,
  MotionProgramFrameRequest,
  MotionProgramFrameResult,
} from '../../systems/studio/src/lib/primitives/motion/backend';

const HOST_SETTLE_MS = 400;
const HOST_IDLE_MS = 20_000;
const MAX_HOSTS = 4;

type ProgramHost = {
  key: string;
  container: HTMLDivElement;
  root: Root;
  stagePromise: Promise<MotionExportStage>;
  settlePromise: Promise<MotionExportStage>;
  queue: Promise<unknown>;
  busy: number;
  disposed: boolean;
  idleTimer: ReturnType<typeof setTimeout> | null;
};

const hosts = new Map<string, ProgramHost>();

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      setTimeout(resolve, 16);
      return;
    }
    requestAnimationFrame(() => resolve());
  });
}

function hostKey(request: MotionProgramFrameRequest): string {
  const document = request.snapshot.document;
  return [
    request.snapshot.sourceProjectId,
    request.snapshot.sourceRevision,
    document.meta.id,
    `${Math.round(request.width)}x${Math.round(request.height)}`,
  ].join(':');
}

function disposeHost(host: ProgramHost): void {
  if (host.disposed) return;
  host.disposed = true;
  if (host.idleTimer) clearTimeout(host.idleTimer);
  hosts.delete(host.key);
  try {
    host.root.unmount();
  } catch {
    // Unmounting a host that never committed is harmless.
  }
  host.container.remove();
}

function evictIfNeeded(): void {
  if (hosts.size < MAX_HOSTS) return;
  const idle = [...hosts.values()].filter((host) => host.busy === 0);
  while (hosts.size >= MAX_HOSTS && idle.length > 0) {
    const oldest = idle.shift();
    if (oldest) disposeHost(oldest);
  }
}

function createHost(request: MotionProgramFrameRequest): ProgramHost {
  const key = hostKey(request);
  const existing = hosts.get(key);
  if (existing) {
    existing.busy += 1;
    if (existing.idleTimer) {
      clearTimeout(existing.idleTimer);
      existing.idleTimer = null;
    }
    return existing;
  }
  evictIfNeeded();

  const snapshot: MotionProgramSnapshot = request.snapshot;
  const width = Math.max(1, Math.round(request.width));
  const height = Math.max(1, Math.round(request.height));
  const duration = Math.max(
    request.timeSeconds,
    motionProgramDurationSeconds(snapshot.document),
  );
  const fps = Math.max(1, Math.round(snapshot.document.meta.output.fps || 30));
  const job: MotionRenderJobPayload = {
    jobId: `showcase_${snapshot.sourceRevision}_${Date.now().toString(36)}`,
    mode: 'still',
    document: snapshot.document,
    settings: {
      width,
      height,
      fps,
      bitrate: 1,
      extension: '.mp4',
      container: 'mp4',
      codecs: [],
    },
    range: { start: 0, end: Math.max(1 / fps, duration), sequence: true },
    frameCount: 1,
  };

  const container = document.createElement('div');
  container.dataset.showcaseMotionHost = key;
  Object.assign(container.style, {
    position: 'fixed',
    left: '-100000px',
    top: '0',
    width: `${width}px`,
    height: `${height}px`,
    overflow: 'hidden',
    pointerEvents: 'none',
    opacity: '0',
  });
  document.body.appendChild(container);

  let resolveStage!: (stage: MotionExportStage) => void;
  const stagePromise = new Promise<MotionExportStage>((resolve) => {
    resolveStage = resolve;
  });
  const root = createRoot(container);
  const host: ProgramHost = {
    key,
    container,
    root,
    stagePromise,
    settlePromise: stagePromise,
    queue: Promise.resolve(),
    busy: 1,
    disposed: false,
    idleTimer: null,
  };
  hosts.set(key, host);

  root.render(
    createElement(MotionExportStageView, {
      job,
      onStage: (stage: MotionExportStage) => {
        if (host.disposed) return;
        resolveStage(stage);
      },
    }),
  );

  host.settlePromise = (async () => {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready.catch(() => undefined);
    }
    const stage = await stagePromise;
    if (host.disposed) return stage;
    await nextPaint();
    await nextPaint();
    await waitForMotionAssets({ timeoutMs: 15_000 });
    await new Promise((resolve) => setTimeout(resolve, HOST_SETTLE_MS));
    return stage;
  })();

  return host;
}

function scheduleIdleDispose(host: ProgramHost): void {
  if (host.disposed || host.idleTimer) return;
  host.idleTimer = setTimeout(() => {
    if (host.busy === 0) disposeHost(host);
  }, HOST_IDLE_MS);
}

async function renderWithHost(
  request: MotionProgramFrameRequest,
): Promise<MotionProgramFrameResult> {
  const host = createHost(request);
  const run = async () => {
    try {
      const stage = await host.settlePromise;
      if (host.disposed) throw new Error('Motion program host was disposed.');
      if (typeof document !== 'undefined' && document.fonts?.ready) {
        await document.fonts.ready.catch(() => undefined);
      }
      await stage.renderFrame(request.timeSeconds);
      if (typeof createImageBitmap !== 'function') {
        throw new Error(
          'Motion program rendering requires createImageBitmap support.',
        );
      }
      const bitmap = await createImageBitmap(stage.canvas);
      return { key: request.key, bitmap };
    } finally {
      host.busy = Math.max(0, host.busy - 1);
      if (host.busy === 0) scheduleIdleDispose(host);
    }
  };
  const next = host.queue.then(run, run);
  host.queue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export const browserMotionProgramFrameBackend: MotionProgramFrameBackend = {
  renderFrame: renderWithHost,
};

export function getBrowserMotionProgramFrameBackend(): MotionProgramFrameBackend {
  return browserMotionProgramFrameBackend;
}

export function disposeMotionProgramFrameHosts(): void {
  for (const host of [...hosts.values()]) disposeHost(host);
}
