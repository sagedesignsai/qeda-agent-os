/**
 * lib/studio/primitives/motion/render.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Render embedded Motion program snapshots for Studio's canvas compositor.
 * Motion remains the editable source; Showcase pins a document snapshot and
 * consumes deterministic raster frames from the same boundary as Trace.
 */

import type {
  EditorTimelineFrame,
  EvaluatedTimelineClip,
} from '../../timeline/evaluate';
import type {
  EmbeddedMotionProgramSnapshot,
  MotionProgramReference,
  MotionProgramSnapshot,
  PrimitiveClipPayload,
} from '../../types';
import type { PrimitiveManifest } from '../manifest';
import {
  motionProgramDocumentForStorage,
  motionProgramDurationMs,
  motionProgramSnapshotId,
  motionProgramVersion,
} from '@/lib/motion/showcase-program';
import {
  getMotionProgramFrameBackend,
  setMotionProgramFrameBackend,
  type MotionProgramFrameBackend,
  type MotionProgramFrameRequest,
  type MotionProgramFrameResult,
} from './backend';

export type {
  MotionProgramFrameRequest,
  MotionProgramFrameResult,
} from './backend';

export const MOTION_PROGRAM_PRIMITIVE_ID = 'qeda.motion/project';
export const MOTION_PROGRAM_PRIMITIVE_VERSION = '1.0.0';
export const MOTION_PROGRAM_ENTRY = 'native/motion-program';

/** Internal manifest used by the native display-list dispatcher. */
export const MOTION_PROGRAM_MANIFEST: PrimitiveManifest = {
  schemaVersion: 1,
  id: MOTION_PROGRAM_PRIMITIVE_ID,
  version: MOTION_PROGRAM_PRIMITIVE_VERSION,
  kind: 'native',
  category: 'motion',
  title: 'Motion Program',
  description: 'A portable, editable Motion composition snapshot.',
  tags: ['motion', 'program'],
  durationMs: 6000,
  variables: [],
  useWhen: 'A native Motion composition snapshot is placed in a Showcase composition.',
  avoidWhen: 'The clip does not contain a Motion composition snapshot.',
  execution: { entry: MOTION_PROGRAM_ENTRY },
  layer: 'content',
  space: 'content',
};

/** Create a pinned program snapshot from an opened Motion project document. */
export function createMotionProgramSnapshot(
  document: import('@/lib/motion/types').MotionDocument,
  sourceRevision: number,
  options: { unresolvedAssets?: string[] } = {},
): MotionProgramSnapshot {
  const sourceProjectId = document.meta.id;
  if (!sourceProjectId) {
    throw new Error('Motion program source must have a saved project id.');
  }
  const version = motionProgramVersion(sourceRevision);
  return {
    formatVersion: 1,
    id: motionProgramSnapshotId(sourceProjectId),
    version,
    sourceProjectId,
    sourceRevision,
    document: motionProgramDocumentForStorage(
      document,
      sourceProjectId,
      sourceRevision,
    ),
    ...(options.unresolvedAssets?.length
      ? { unresolvedAssets: [...options.unresolvedAssets] }
      : {}),
  };
}

export function createMotionProgramClipPayload(
  snapshot: MotionProgramSnapshot,
): PrimitiveClipPayload {
  return {
    primitiveId: MOTION_PROGRAM_PRIMITIVE_ID,
    primitiveVersion: MOTION_PROGRAM_PRIMITIVE_VERSION,
    vars: {},
    motionProgram: {
      programId: snapshot.id,
      programVersion: snapshot.version,
    },
  };
}

export function resolveMotionProgramSnapshot(
  reference: MotionProgramReference | EmbeddedMotionProgramSnapshot,
  programs: readonly MotionProgramSnapshot[],
): MotionProgramSnapshot | undefined {
  if ('document' in reference) {
    const legacy = reference as EmbeddedMotionProgramSnapshot &
      Partial<Pick<MotionProgramSnapshot, 'id' | 'version'>>;
    return {
      ...legacy,
      id: legacy.id ?? `motion:${legacy.sourceProjectId}`,
      version: legacy.version ?? `r${legacy.sourceRevision}`,
    };
  }
  return programs.find(
    (program) =>
      program.id === reference.programId &&
      program.version === reference.programVersion,
  );
}

const snapshotHashes = new WeakMap<MotionProgramSnapshot, string>();

function hashSnapshot(snapshot: MotionProgramSnapshot): string {
  const cached = snapshotHashes.get(snapshot);
  if (cached) return cached;
  const source = JSON.stringify(snapshot.document);
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const result = (hash >>> 0).toString(36);
  snapshotHashes.set(snapshot, result);
  return result;
}

function documentFps(snapshot: MotionProgramSnapshot): number {
  return Math.max(1, Math.round(snapshot.document.meta.output.fps || 30));
}

export function motionProgramFrameKey(input: {
  clipId: string;
  snapshot: MotionProgramSnapshot;
  localTimeMs: number;
  width: number;
  height: number;
}): string {
  const fps = documentFps(input.snapshot);
  const frameIndex = Math.max(
    0,
    Math.round((input.localTimeMs * fps) / 1000),
  );
  return [
    'motion',
    input.clipId,
    input.snapshot.sourceProjectId,
    input.snapshot.sourceRevision,
    hashSnapshot(input.snapshot),
    `${Math.round(input.width)}x${Math.round(input.height)}`,
    frameIndex,
  ].join(':');
}

export function resolveMotionProgramFrameRequest(input: {
  item: EvaluatedTimelineClip;
  programs: readonly MotionProgramSnapshot[];
  width: number;
  height: number;
}): MotionProgramFrameRequest | null {
  const reference = input.item.clip.payload?.primitive?.motionProgram;
  if (!reference || input.item.itemType !== 'primitive') return null;
  const snapshot = resolveMotionProgramSnapshot(reference, input.programs);
  if (!snapshot) return null;

  const fps = documentFps(snapshot);
  const frameIndex = Math.max(
    0,
    Math.round((input.item.localTimeMs * fps) / 1000),
  );
  return {
    key: motionProgramFrameKey({
      clipId: input.item.clip.id,
      snapshot,
      localTimeMs: input.item.localTimeMs,
      width: input.width,
      height: input.height,
    }),
    snapshot,
    timeSeconds: frameIndex / fps,
    width: input.width,
    height: input.height,
  };
}

let browserBackendPromise: Promise<MotionProgramFrameBackend> | null = null;

async function resolveBackend(): Promise<MotionProgramFrameBackend> {
  const current = getMotionProgramFrameBackend();
  if (current) return current;
  browserBackendPromise ??= import('./frame-host.js')
    .then(({ getBrowserMotionProgramFrameBackend }) => {
      const backend = getBrowserMotionProgramFrameBackend();
      if (!getMotionProgramFrameBackend()) {
        setMotionProgramFrameBackend(backend);
      }
      return getMotionProgramFrameBackend() ?? backend;
    })
    .catch((error) => {
      browserBackendPromise = null;
      throw error;
    });
  return browserBackendPromise;
}

export async function renderMotionProgramFrame(
  request: MotionProgramFrameRequest,
): Promise<MotionProgramFrameResult> {
  const backend = await resolveBackend();
  return backend.renderFrame(request);
}

export interface PreparedMotionProgramFrames {
  frames: Map<string, CanvasImageSource>;
  dispose: () => void;
}

function collectMotionProgramItems(
  frame: EditorTimelineFrame,
): EvaluatedTimelineClip[] {
  return [
    ...frame.overlays,
    ...frame.effects,
    ...frame.video,
    ...frame.captions,
  ].filter(
    (item) =>
      item.itemType === 'primitive' &&
      Boolean(item.clip.payload?.primitive?.motionProgram),
  );
}

export async function prepareMotionProgramFrames(input: {
  evaluatedTimeline: EditorTimelineFrame;
  programs: readonly MotionProgramSnapshot[];
  width: number;
  height: number;
  signal?: AbortSignal;
}): Promise<PreparedMotionProgramFrames> {
  const frames = new Map<string, CanvasImageSource>();
  const bitmaps: ImageBitmap[] = [];
  try {
    for (const item of collectMotionProgramItems(input.evaluatedTimeline)) {
      if (input.signal?.aborted) break;
      const request = resolveMotionProgramFrameRequest({
        item,
        programs: input.programs,
        width: input.width,
        height: input.height,
      });
      if (!request || frames.has(request.key)) continue;
      const result = await renderMotionProgramFrame(request);
      frames.set(result.key, result.bitmap);
      bitmaps.push(result.bitmap);
    }
  } catch (error) {
    for (const bitmap of bitmaps) bitmap.close();
    throw error;
  }
  return {
    frames,
    dispose: () => {
      for (const bitmap of bitmaps) bitmap.close();
    },
  };
}

/** Convience helper for clip insertion: program duration in milliseconds. */
export function motionProgramSnapshotDurationMs(
  snapshot: MotionProgramSnapshot,
): number {
  return motionProgramDurationMs(snapshot.document);
}
