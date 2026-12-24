/**
 * lib/builder/live.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Renderer-safe types and URL helpers for the live Blender panel.
 *
 * The addon socket is request/response on Blender's main thread. This is a
 * live control/preview channel, not a 60 fps frame stream.
 */

export const BUILDER_LIVE_HOST = 'builder-live';

export type BuilderLiveState =
  'disconnected' | 'connecting' | 'connected' | 'error';

export interface BuilderLiveStatus {
  state: BuilderLiveState;
  host: string;
  port: number;
  blenderVersion?: string;
  addonVersion?: string;
  protocolVersion?: number;
  sceneName?: string;
  error?: string;
  lastSeen?: number;
}

export interface BuilderLiveObject {
  name: string;
  type: string;
  parent?: string;
  visible?: boolean;
  materials?: string[];
  dimensions?: [number, number, number];
  location?: [number, number, number];
  triangles?: number;
}

export interface BuilderLiveCamera {
  name: string;
  location: [number, number, number];
  rotation: [number, number, number];
  lens?: number;
  sensorWidth?: number;
}

export interface BuilderLiveSnapshot {
  sceneName: string;
  objectCount: number;
  frameCurrent: number;
  frameStart: number;
  frameEnd: number;
  fps: number;
  camera: BuilderLiveCamera | null;
  objects: BuilderLiveObject[];
  truncated: boolean;
  blenderVersion?: string;
}

export interface BuilderLiveViewport {
  url: string;
  seq: number;
  width: number;
  height: number;
  capturedAt: number;
  sceneName?: string;
  method?: string;
  error?: string;
}

export interface BuilderLivePickResult {
  object: {
    name: string;
    type: string;
    detail?: string;
    location?: [number, number, number];
  } | null;
  mismatch?: string;
  current?: string;
}

export interface BuilderLiveExecuteResult {
  executed: boolean;
  result: string;
}

export function builderLiveFrameUrl(
  sessionId: string,
  filename: string,
  version?: number,
): string {
  const base = `qeda-media://${BUILDER_LIVE_HOST}/${encodeURIComponent(sessionId)}/${encodeURIComponent(filename)}`;
  // The media host serves captures with `cache-control: no-store`, but the
  // renderer still needs a distinct URL per capture or an unchanged `src`
  // would not reload the frame. The version is only a cache-buster.
  return version === undefined ? base : `${base}?v=${version}`;
}
