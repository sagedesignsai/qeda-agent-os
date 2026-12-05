/**
 * lib/studio/primitives/code/runtime.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Sandboxed, deterministic runtime for code primitives.
 *
 * One hidden iframe per `(primitive, version, vars, resolution)` runs the author
 * source inside an opaque-origin sandbox. Frames are requested with `seek(t)`
 * and captured as `ImageBitmap`s, which the rasterizer can draw synchronously.
 *
 * The runtime is renderer-only. Importing it on the main process is safe (all
 * DOM access is behind `typeof document` guards) but calling `render` throws.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { PrimitiveManifest } from '../manifest';
import { resolvePrimitiveVars } from '../manifest';
import {
  codePrimitiveFrameTimeMs,
  codePrimitiveHostKey,
  type CodePrimitiveHostAddress,
} from './frames';
import { buildCodePrimitiveDocument, codePrimitiveSeed } from './sandbox';
import { getCodePrimitiveFiles, getCodePrimitiveSource } from './sources';

const READY_TIMEOUT_MS = 10_000;
const FRAME_TIMEOUT_MS = 10_000;
const MAX_LIVE_HOSTS = 8;

export interface CodePrimitiveRenderConfig {
  manifest: PrimitiveManifest;
  vars?: Record<string, unknown>;
  width: number;
  height: number;
}

interface PendingFrame {
  resolve: (bitmap: ImageBitmap) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function resolveVars(
  manifest: PrimitiveManifest,
  vars: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const resolved = resolvePrimitiveVars(manifest, vars ?? {});
  return resolved.vars;
}

class SandboxHost {
  private readonly key: string;
  private readonly config: CodePrimitiveRenderConfig;
  private readonly vars: Record<string, unknown>;
  private files: Record<string, string> = {};
  private iframe: HTMLIFrameElement | null = null;
  private pending = new Map<number, PendingFrame>();
  private ready: Promise<void> | null = null;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((error: Error) => void) | null = null;
  private readyTimer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private disposed = false;

  constructor(key: string, config: CodePrimitiveRenderConfig) {
    this.key = key;
    this.config = config;
    this.vars = resolveVars(config.manifest, config.vars);
  }

  get identity(): string {
    return this.key;
  }

  start(): Promise<void> {
    if (this.ready) return this.ready;
    if (typeof document === 'undefined') {
      return Promise.reject(
        new Error('Code primitive runtime is only available in the renderer'),
      );
    }

    const source = getCodePrimitiveSource(this.config.manifest.execution.entry);
    if (!source) {
      return Promise.reject(
        new Error(
          `No sandboxed source registered for "${this.config.manifest.execution.entry}"`,
        ),
      );
    }
    let files: Record<string, string>;
    try {
      files = getCodePrimitiveFiles(
        this.config.manifest.execution.entry,
        this.config.manifest.execution.files,
      );
    } catch (error) {
      return Promise.reject(error);
    }
    this.files = files;

    this.ready = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });

    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.style.position = 'fixed';
    iframe.style.left = '-100000px';
    iframe.style.top = '0';
    iframe.style.width = `${Math.max(1, this.config.width)}px`;
    iframe.style.height = `${Math.max(1, this.config.height)}px`;
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    iframe.style.border = '0';

    this.iframe = iframe;
    window.addEventListener('message', this.handleMessage);
    iframe.srcdoc = buildCodePrimitiveDocument({
      source,
      title: this.config.manifest.title,
    });

    this.readyTimer = setTimeout(() => {
      this.failReady(new Error('Code primitive sandbox timed out while booting'));
    }, READY_TIMEOUT_MS);

    document.body.appendChild(iframe);

    // `srcdoc` loads asynchronously. The sandbox posts `booted` once its
    // scripts have run; init is sent from the message handler so it can never
    // race the document load.
    return this.ready;
  }

  renderFrame(frameIndex: number, inputFrame?: ImageBitmap): Promise<ImageBitmap> {
    const run = this.queue.then(() => this.dispatchFrame(frameIndex, inputFrame));
    this.queue = run.catch(() => undefined);
    return run;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.readyTimer) clearTimeout(this.readyTimer);
    this.readyTimer = null;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Code primitive runtime disposed'));
    }
    this.pending.clear();
    this.failReady(new Error('Code primitive runtime disposed'));
    window.removeEventListener('message', this.handleMessage);
    if (this.iframe?.parentNode) {
      this.iframe.parentNode.removeChild(this.iframe);
    }
    this.iframe = null;
  }

  private dispatchFrame(frameIndex: number, inputFrame?: ImageBitmap): Promise<ImageBitmap> {
    if (this.disposed) {
      return Promise.reject(new Error('Code primitive runtime disposed'));
    }
    return this.ready!.then(
      () =>
        new Promise<ImageBitmap>((resolve, reject) => {
          const timer = setTimeout(() => {
            this.pending.delete(frameIndex);
            reject(
              new Error(
                `Code primitive frame ${frameIndex} timed out in "${this.config.manifest.id}"`,
              ),
            );
          }, FRAME_TIMEOUT_MS);
          this.pending.set(frameIndex, { resolve, reject, timer });
          this.post(
            {
              type: 'seek',
              frameIndex,
              timeMs: codePrimitiveFrameTimeMs(frameIndex),
              seed: codePrimitiveSeed(`${this.key}|f${frameIndex}`),
              frame: inputFrame,
            },
            inputFrame ? [inputFrame] : [],
          );
        }),
    );
  }

  private post(message: Record<string, unknown>, transfer: Transferable[] = []): void {
    this.iframe?.contentWindow?.postMessage(message, '*', transfer);
  }

  private failReady(error: Error): void {
    if (this.readyTimer) clearTimeout(this.readyTimer);
    this.readyTimer = null;
    this.readyReject?.(error);
    this.readyResolve = null;
    this.readyReject = null;
  }

  private settleReady(): void {
    if (this.readyTimer) clearTimeout(this.readyTimer);
    this.readyTimer = null;
    this.readyResolve?.();
    this.readyResolve = null;
    this.readyReject = null;
  }

  private handleMessage = (event: MessageEvent): void => {
    if (!this.iframe || event.source !== this.iframe.contentWindow) return;
    const message = event.data as
      | { type?: string; frameIndex?: number; bitmap?: ImageBitmap; message?: string }
      | null;
    if (!message || typeof message !== 'object') return;

    if (message.type === 'booted') {
      this.post({
        type: 'init',
        width: this.config.width,
        height: this.config.height,
        vars: this.vars,
        files: this.files,
      });
      return;
    }

    if (message.type === 'ready') {
      this.settleReady();
      return;
    }

    if (message.type === 'frame') {
      if (typeof message.frameIndex !== 'number' || !message.bitmap) return;
      const pending = this.pending.get(message.frameIndex);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(message.frameIndex);
      pending.resolve(message.bitmap);
      return;
    }

    if (message.type === 'error') {
      const error = new Error(
        message.message || `Code primitive "${this.config.manifest.id}" failed`,
      );
      if (typeof message.frameIndex === 'number') {
        const pending = this.pending.get(message.frameIndex);
        if (pending) {
          clearTimeout(pending.timer);
          this.pending.delete(message.frameIndex);
          pending.reject(error);
          return;
        }
      }
      this.failReady(error);
    }
  };
}

const hosts = new Map<string, SandboxHost>();
const hostOrder: string[] = [];

function evictOldestHost(): void {
  while (hostOrder.length >= MAX_LIVE_HOSTS) {
    const key = hostOrder.shift();
    if (!key) return;
    const host = hosts.get(key);
    hosts.delete(key);
    host?.dispose();
  }
}

async function getHost(config: CodePrimitiveRenderConfig): Promise<SandboxHost> {
  const address: CodePrimitiveHostAddress = {
    primitiveId: config.manifest.id,
    primitiveVersion: config.manifest.version,
    vars: resolveVars(config.manifest, config.vars),
    width: config.width,
    height: config.height,
  };
  const key = codePrimitiveHostKey(address);
  const existing = hosts.get(key);
  if (existing) return existing;

  evictOldestHost();
  const host = new SandboxHost(key, config);
  hosts.set(key, host);
  hostOrder.push(key);
  try {
    await host.start();
  } catch (error) {
    hosts.delete(key);
    const index = hostOrder.indexOf(key);
    if (index >= 0) hostOrder.splice(index, 1);
    host.dispose();
    throw error;
  }
  return host;
}

/**
 * Render one frame of a code primitive. Frames are serialized per sandbox, so
 * concurrent callers cannot interleave `seek` calls.
 */
export async function renderCodePrimitiveFrame(
  config: CodePrimitiveRenderConfig,
  frameIndex: number,
  inputFrame?: ImageBitmap,
): Promise<ImageBitmap> {
  try {
    const host = await getHost(config);
    return await host.renderFrame(Math.max(0, Math.round(frameIndex)), inputFrame);
  } catch (error) {
    inputFrame?.close();
    throw error;
  }
}

/** Tear down every live sandbox. Used on preview unmount and in tests. */
export function disposeCodePrimitiveRuntime(): void {
  for (const host of hosts.values()) host.dispose();
  hosts.clear();
  hostOrder.length = 0;
}
