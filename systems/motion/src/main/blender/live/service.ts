import { getMotionHost } from '../../host';
/**
 * main/blender/live/service.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The live Blender session used by Model Builder's Architect mode.
 *
 * One addon connection, one command queue. The service owns viewport frame
 * files (served through `qeda-media://builder-live/...`), the last capture's
 * view matrices for click-to-select, and the small status snapshot the panel
 * polls. It deliberately does not subscribe to Blender events: the addon is a
 * request/response socket, so the renderer polls only while the panel is open.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { app } from '../../runtime';

import { getSettings } from '../../host';
import { BlenderLiveClient } from './client';
import { builderLiveFrameUrl } from '@qeda/ipc-contracts';
import type {
  BuilderLivePickResult,
  BuilderLiveSnapshot,
  BuilderLiveStatus,
  BuilderLiveViewport,
} from '@qeda/ipc-contracts';

type AddonInfo = {
  name?: string;
  addon_version?: number[];
  protocol_version?: number;
  blender_version?: string;
  capabilities?: string[];
};

type SnapshotRaw = {
  name?: string;
  object_count?: number;
  frame_current?: number;
  frame_start?: number;
  frame_end?: number;
  fps?: number;
  objects?: Array<{
    name?: string;
    type?: string;
    parent?: string;
    visible?: boolean;
    materials?: string[];
    dimensions?: number[];
    location?: number[];
    mesh?: { polygons?: number; vertices?: number };
  }>;
  objects_truncated?: boolean;
  camera?: {
    name?: string;
    location?: number[];
    rotation?: number[];
    lens?: number;
    sensor_width?: number;
  } | null;
  blender_version?: string;
};

type CaptureRaw = {
  success?: boolean;
  width?: number;
  height?: number;
  filepath?: string;
  method?: string;
  scene?: string;
  error?: string;
  view?: {
    view_matrix?: number[][];
    window_matrix?: number[][];
    width?: number;
    height?: number;
    file?: string;
    scene?: string;
  };
};

type PickRaw = {
  object?: {
    name?: string;
    type?: string;
    detail?: string;
    location?: number[];
  } | null;
  mismatch?: string;
  current?: string;
};

type ExecuteRaw = {
  executed?: boolean;
  result?: string;
};

const MAX_OBJECTS = 250;
/**
 * Captures rotate between two files. The panel only ever shows the newest
 * frame, so writing a fresh file per poll (and deleting the old ones) was pure
 * disk churn. Two slots also keep a file from being overwritten while the
 * renderer is still loading it.
 */
const CAPTURE_SLOTS = 2;
/** Background panel polls closer together than this reuse the last capture. */
const MIN_BACKGROUND_CAPTURE_SPACING_MS = 400;
/** The live panel is small; 1100 px PNGs cost more than they show. */
const DEFAULT_VIEWPORT_MAX_SIZE = 768;
const MAX_VIEWPORT_MAX_SIZE = 1_280;
/** Legacy per-capture filenames cleaned up once per session. */
const LEGACY_FRAME_PATTERN = /^frame-\d{6}-\d+\.png$/;

export interface BuilderLiveViewportInput {
  sessionId: string;
  maxSize?: number;
  /**
   * Capture a new frame even if one is already in flight or was taken a moment
   * ago. Agent tools that just changed the scene should leave this on; the
   * panel's background poll passes `false` so it can coalesce.
   */
  fresh?: boolean;
}

function vector(value: unknown): [number, number, number] | undefined {
  if (!Array.isArray(value) || value.length < 3) return undefined;
  const [x, y, z] = value;
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof z !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z)
  ) {
    return undefined;
  }
  return [x, y, z];
}

class BlenderLiveService {
  private client: BlenderLiveClient | null = null;
  private status: BuilderLiveStatus = {
    state: 'disconnected',
    host: '127.0.0.1',
    port: 9876,
  };
  private lastView:
    | {
        viewMatrix: number[][];
        windowMatrix: number[][];
        width: number;
        height: number;
        file?: string;
        scene?: string;
      }
    | undefined;
  private sequence = 0;
  private lastCapturePath: string | undefined;
  private captureSlot = 0;
  private lastCaptureAt = 0;
  private lastViewport: {
    sessionId: string;
    result: BuilderLiveViewport;
  } | null = null;
  private viewportInFlight: {
    sessionId: string;
    promise: Promise<BuilderLiveViewport>;
  } | null = null;
  private snapshotInFlight: Promise<BuilderLiveSnapshot> | null = null;
  private cachedSnapshot: { result: BuilderLiveSnapshot; at: number } | null =
    null;
  private cleanedSessions = new Set<string>();
  private preparedSessions = new Set<string>();

  getLastCapturePath(): string | undefined {
    return this.lastCapturePath;
  }

  getEndpoint(): { host: string; port: number } {
    return this.hostPort();
  }

  /**
   * Retry a connection while a just-launched Blender finishes opening. The
   * add-on binds its socket during startup, so the first attempts commonly see
   * ECONNREFUSED; those are expected, not an error to show the user.
   */
  async connectWithRetry(timeoutMs = 20_000): Promise<BuilderLiveStatus> {
    const deadline = Date.now() + Math.max(0, timeoutMs);
    let status = await this.connect();
    while (status.state !== 'connected' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 750));
      status = await this.connect();
    }
    return status;
  }

  getStatus(): BuilderLiveStatus {
    if (
      this.status.state === 'connected' &&
      this.client &&
      !this.client.isConnected()
    ) {
      this.status = {
        ...this.status,
        state: 'disconnected',
        error: 'Blender disconnected.',
      };
    }
    return { ...this.status };
  }

  private hostPort(): { host: string; port: number } {
    const settings = getSettings().blender?.live;
    const envHost = process.env.BLENDER_HOST?.trim();
    const envPort = Number.parseInt(process.env.BLENDER_PORT ?? '', 10);
    return {
      host: settings?.host?.trim() || envHost || '127.0.0.1',
      port: Math.max(
        1,
        Math.min(
          65_535,
          settings?.port ??
            (Number.isFinite(envPort) && envPort > 0 ? envPort : 9876),
        ),
      ),
    };
  }

  private clientFor(): BlenderLiveClient {
    const { host, port } = this.hostPort();
    if (
      !this.client ||
      this.client.target.host !== host ||
      this.client.target.port !== port
    ) {
      this.client?.close();
      this.client = new BlenderLiveClient({ host, port });
    }
    return this.client;
  }

  async connect(): Promise<BuilderLiveStatus> {
    const { host, port } = this.hostPort();
    this.status = {
      ...this.status,
      state: 'connecting',
      host,
      port,
      error: undefined,
    };
    try {
      const client = this.clientFor();
      await client.connect();
      let info: AddonInfo = {};
      try {
        info = await client.request<AddonInfo>('get_addon_info', {}, 10_000);
      } catch {
        // Older addons do not expose get_addon_info; a ping still proves the
        // socket and command loop are alive. The live tools degrade by
        // capability rather than refusing the whole session.
      }
      await client.ping();
      this.status = {
        state: 'connected',
        host,
        port,
        blenderVersion: info?.blender_version,
        addonVersion: Array.isArray(info?.addon_version)
          ? info.addon_version.join('.')
          : undefined,
        protocolVersion:
          typeof info?.protocol_version === 'number'
            ? info.protocol_version
            : undefined,
        lastSeen: Date.now(),
      };
      return this.getStatus();
    } catch (error) {
      this.client?.close();
      this.client = null;
      this.status = {
        state: 'error',
        host,
        port,
        error: error instanceof Error ? error.message : String(error),
      };
      return this.getStatus();
    }
  }

  disconnect(): BuilderLiveStatus {
    this.client?.close();
    this.client = null;
    this.lastView = undefined;
    this.lastViewport = null;
    this.viewportInFlight = null;
    this.snapshotInFlight = null;
    this.cachedSnapshot = null;
    this.lastCaptureAt = 0;
    this.status = {
      state: 'disconnected',
      host: this.status.host,
      port: this.status.port,
    };
    return this.getStatus();
  }

  private async ensureConnected(): Promise<BlenderLiveClient> {
    if (this.status.state !== 'connected' || !this.client?.isConnected()) {
      const status = await this.connect();
      if (status.state !== 'connected' || !this.client) {
        throw new Error(status.error ?? 'Blender is not connected.');
      }
    }
    this.status = { ...this.status, lastSeen: Date.now() };
    return this.client!;
  }

  async snapshot(
    options: {
      /** Reuse a snapshot younger than this instead of asking Blender again. */
      maxAgeMs?: number;
    } = {},
  ): Promise<BuilderLiveSnapshot> {
    const maxAgeMs = Math.max(0, options.maxAgeMs ?? 0);
    if (
      maxAgeMs > 0 &&
      this.cachedSnapshot &&
      Date.now() - this.cachedSnapshot.at <= maxAgeMs
    ) {
      return this.cachedSnapshot.result;
    }
    // The addon runs this on Blender's main thread, so two callers must not
    // queue two full-scene walks back to back.
    if (this.snapshotInFlight) return this.snapshotInFlight;
    const run = this.fetchSnapshot();
    this.snapshotInFlight = run;
    const clear = () => {
      if (this.snapshotInFlight === run) this.snapshotInFlight = null;
    };
    void run.then(clear, clear);
    return run;
  }

  private async fetchSnapshot(): Promise<BuilderLiveSnapshot> {
    const client = await this.ensureConnected();
    const raw = await client.request<SnapshotRaw>(
      'get_world_state_snapshot',
      {},
      30_000,
    );
    const objects = (raw.objects ?? []).slice(0, MAX_OBJECTS).map((object) => ({
      name: object.name ?? 'Object',
      type: object.type ?? 'UNKNOWN',
      parent: object.parent,
      visible: object.visible,
      materials: object.materials,
      dimensions: vector(object.dimensions),
      location: vector(object.location),
      triangles:
        typeof object.mesh?.polygons === 'number'
          ? object.mesh.polygons
          : undefined,
    }));
    const camera = raw.camera
      ? {
          name: raw.camera.name ?? 'Camera',
          location: vector(raw.camera.location) ?? [0, 0, 0],
          rotation: vector(raw.camera.rotation) ?? [0, 0, 0],
          lens: raw.camera.lens,
          sensorWidth: raw.camera.sensor_width,
        }
      : null;
    this.status = {
      ...this.status,
      sceneName: raw.name ?? this.status.sceneName,
      blenderVersion: raw.blender_version ?? this.status.blenderVersion,
      lastSeen: Date.now(),
    };
    const result: BuilderLiveSnapshot = {
      sceneName: raw.name ?? 'Blender scene',
      objectCount: raw.object_count ?? objects.length,
      frameCurrent: raw.frame_current ?? 1,
      frameStart: raw.frame_start ?? 1,
      frameEnd: raw.frame_end ?? 250,
      fps: raw.fps ?? 24,
      camera,
      objects,
      truncated:
        Boolean(raw.objects_truncated) ||
        (raw.objects?.length ?? 0) > objects.length,
      blenderVersion: raw.blender_version,
    };
    this.cachedSnapshot = { result, at: Date.now() };
    return result;
  }

  async viewport(
    input: BuilderLiveViewportInput,
  ): Promise<BuilderLiveViewport> {
    const fresh = input.fresh ?? true;
    const sessionId = this.sanitizeSessionId(input.sessionId);
    if (!fresh) {
      // The panel's background poll is allowed to join a capture that is
      // already running instead of queuing a second one behind it.
      if (
        this.viewportInFlight &&
        this.viewportInFlight.sessionId === sessionId
      ) {
        return this.viewportInFlight.promise;
      }
      if (
        this.lastViewport?.sessionId === sessionId &&
        Date.now() - this.lastCaptureAt < MIN_BACKGROUND_CAPTURE_SPACING_MS
      ) {
        return this.lastViewport.result;
      }
    }
    const run = this.captureViewport({
      sessionId,
      maxSize: input.maxSize,
    });
    this.viewportInFlight = { sessionId, promise: run };
    const clear = () => {
      if (this.viewportInFlight?.promise === run) this.viewportInFlight = null;
    };
    void run.then(clear, clear);
    return run;
  }

  private sanitizeSessionId(value: string): string {
    return value.replace(/[^a-zA-Z0-9._-]/g, '_') || 'session';
  }

  private async captureViewport(input: {
    sessionId: string;
    maxSize?: number;
  }): Promise<BuilderLiveViewport> {
    const { sessionId } = input;
    this.sequence += 1;
    const seq = this.sequence;
    const directory = path.join(
      app.getPath('userData'),
      'builder-live',
      sessionId,
    );
    if (!this.preparedSessions.has(sessionId)) {
      await fs.mkdir(directory, { recursive: true });
      this.preparedSessions.add(sessionId);
    }
    // Rotate between two fixed files instead of writing and deleting a new
    // frame per poll. The URL carries the sequence only as a cache-buster.
    const filename = `frame-${this.captureSlot}.png`;
    const stagingName = `frame-${this.captureSlot}.next.png`;
    this.captureSlot = (this.captureSlot + 1) % CAPTURE_SLOTS;
    const filepath = path.join(directory, filename);
    const stagingPath = path.join(directory, stagingName);
    const maxSize = Math.max(
      320,
      Math.min(
        MAX_VIEWPORT_MAX_SIZE,
        Math.round(input.maxSize ?? DEFAULT_VIEWPORT_MAX_SIZE),
      ),
    );
    try {
      const client = await this.ensureConnected();
      const result = await client.request<CaptureRaw>(
        'get_viewport_screenshot',
        { max_size: maxSize, filepath: stagingPath, format: 'png' },
        45_000,
      );
      if (!result?.success || result.error) {
        await fs.unlink(stagingPath).catch(() => undefined);
        return {
          url: '',
          seq,
          width: 0,
          height: 0,
          capturedAt: Date.now(),
          sceneName: result?.scene,
          method: result?.method,
          error: result?.error ?? 'Blender did not return a viewport image.',
        };
      }
      // The addon wrote the staging file; rename it into the display slot so
      // an in-flight image request can never observe a partial PNG.
      try {
        await fs.rename(stagingPath, filepath);
      } catch (error) {
        await fs.unlink(stagingPath).catch(() => undefined);
        return {
          url: '',
          seq,
          width: 0,
          height: 0,
          capturedAt: Date.now(),
          sceneName: result.scene,
          method: result.method,
          error:
            error instanceof Error
              ? `Blender captured the viewport but the frame could not be stored: ${error.message}`
              : 'Blender captured the viewport but the frame could not be stored.',
        };
      }
      if (result.view?.view_matrix && result.view.window_matrix) {
        this.lastView = {
          viewMatrix: result.view.view_matrix,
          windowMatrix: result.view.window_matrix,
          width: result.view.width ?? result.width ?? maxSize,
          height: result.view.height ?? result.height ?? maxSize,
          file: result.view.file,
          scene: result.view.scene,
        };
      }
      this.lastCapturePath = filepath;
      this.lastCaptureAt = Date.now();
      this.status = {
        ...this.status,
        sceneName: result.scene ?? this.status.sceneName,
        lastSeen: this.lastCaptureAt,
      };
      const viewport: BuilderLiveViewport = {
        url: builderLiveFrameUrl(sessionId, filename, seq),
        seq,
        width: result.width ?? 0,
        height: result.height ?? 0,
        capturedAt: this.lastCaptureAt,
        sceneName: result.scene,
        method: result.method,
      };
      this.lastViewport = { sessionId, result: viewport };
      if (!this.cleanedSessions.has(sessionId)) {
        this.cleanedSessions.add(sessionId);
        void this.cleanLegacyFrames(directory);
      }
      return viewport;
    } catch (error) {
      await fs.unlink(stagingPath).catch(() => undefined);
      return {
        url: '',
        seq,
        width: 0,
        height: 0,
        capturedAt: Date.now(),
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Older builds wrote `frame-000123-<timestamp>.png` for every capture and
   * pruned them with a directory scan. Remove whatever they left behind, once.
   */
  private async cleanLegacyFrames(directory: string): Promise<void> {
    try {
      const entries = await fs.readdir(directory, { withFileTypes: true });
      await Promise.all(
        entries
          .filter(
            (entry) => entry.isFile() && LEGACY_FRAME_PATTERN.test(entry.name),
          )
          .map((entry) =>
            fs.unlink(path.join(directory, entry.name)).catch(() => undefined),
          ),
      );
    } catch {
      // Cleanup is best-effort and must never fail a capture.
    }
  }

  async pick(input: { x: number; y: number }): Promise<BuilderLivePickResult> {
    const client = await this.ensureConnected();
    const view = this.lastView;
    if (!view) {
      return { object: null, mismatch: 'no-capture' };
    }
    const x = Math.max(0, Math.min(1, input.x));
    const y = Math.max(0, Math.min(1, input.y));
    const raw = await client.request<PickRaw>(
      'pick_viewport_object',
      {
        view_matrix: view.viewMatrix,
        window_matrix: view.windowMatrix,
        width: view.width,
        height: view.height,
        x,
        y,
        file: view.file,
        scene: view.scene,
      },
      15_000,
    );
    const object = raw.object;
    return {
      object: object
        ? {
            name: object.name ?? 'Object',
            type: object.type ?? 'UNKNOWN',
            detail: object.detail,
            location: vector(object.location),
          }
        : null,
      mismatch: raw.mismatch,
      current: raw.current,
    };
  }

  async execute(
    code: string,
    timeoutMs = 120_000,
  ): Promise<{
    executed: boolean;
    result: string;
  }> {
    const client = await this.ensureConnected();
    const raw = await client.request<ExecuteRaw>(
      'execute_code',
      { code },
      timeoutMs,
    );
    return {
      executed: raw?.executed ?? true,
      result: raw?.result ?? '',
    };
  }

  async exportScene(input: {
    filepath: string;
    objectNames?: string[];
    selectionOnly?: boolean;
  }): Promise<{ path: string; bytes: number; exported: string[] }> {
    const client = await this.ensureConnected();
    const raw = await client.request<{
      path?: string;
      bytes?: number;
      exported?: string[];
      error?: string;
    }>(
      'export_scene',
      {
        filepath: input.filepath,
        format: 'glb',
        object_names: input.objectNames ?? [],
        selection_only: input.selectionOnly ?? false,
        apply_modifiers: true,
      },
      180_000,
    );
    if (raw?.error) throw new Error(raw.error);
    if (!raw?.path) throw new Error('Blender did not return an export path.');
    return {
      path: raw.path,
      bytes: raw.bytes ?? 0,
      exported: raw.exported ?? [],
    };
  }

  /** Select objects in the open Blender viewport. */
  async selectObjects(names: string[]): Promise<string> {
    const cleaned = names
      .map((name) => name.replace(/[^\w .:/'()-]/g, ''))
      .filter(Boolean)
      .slice(0, 80);
    if (cleaned.length === 0) return '';
    const code = [
      'import bpy',
      'bpy.ops.object.select_all(action="DESELECT")',
      `names = ${JSON.stringify(cleaned)}`,
      'selected = []',
      'for name in names:',
      '    obj = bpy.data.objects.get(name)',
      '    if obj is not None:',
      '        obj.select_set(True)',
      '        selected.append(obj.name)',
      'if selected:',
      '    bpy.context.view_layer.objects.active = bpy.data.objects.get(selected[0])',
      'print("SELECTED:" + ",".join(selected))',
    ].join('\n');
    const result = await this.execute(code, 30_000);
    return result.result;
  }

  /** Set the scene frame (used by the live panel's frame control). */
  async setFrame(frame: number): Promise<number> {
    const target = Math.max(0, Math.round(frame));
    const result = await this.execute(
      `import bpy\nbpy.context.scene.frame_set(${target})\nprint(bpy.context.scene.frame_current)`,
      15_000,
    );
    const parsed = Number.parseInt(result.result.trim(), 10);
    return Number.isFinite(parsed) ? parsed : target;
  }
}

export const builderLiveService = new BlenderLiveService();
export { BlenderLiveService };
