/**
 * Render embedded Trace source snapshots for Studio's canvas compositor.
 * Trace remains the editable source; Studio consumes deterministic frames.
 */

import type {
  EditorTimelineFrame,
  EvaluatedTimelineClip,
} from '../../timeline/evaluate';
import type {
  EmbeddedTraceProgramSnapshot,
  PrimitiveClipPayload,
  TraceProgramReference,
  TraceProgramSnapshot,
} from '../../types';
import type { PrimitiveManifest } from '../manifest';
import type { TraceProject } from '@/lib/trace/types';
import { traceProgramFrameSvg } from '@/lib/trace/program-frame';

export const TRACE_PROGRAM_PRIMITIVE_ID = 'qeda.trace/project';
export const TRACE_PROGRAM_PRIMITIVE_VERSION = '1.0.0';
export const TRACE_PROGRAM_ENTRY = 'native/trace-program';

/** Internal manifest used by the native display-list dispatcher. */
export const TRACE_PROGRAM_MANIFEST: PrimitiveManifest = {
  schemaVersion: 1,
  id: TRACE_PROGRAM_PRIMITIVE_ID,
  version: TRACE_PROGRAM_PRIMITIVE_VERSION,
  kind: 'native',
  category: 'motion',
  title: 'Trace Program',
  description: 'A portable, editable Trace source snapshot.',
  tags: ['trace', 'program'],
  durationMs: 6000,
  variables: [],
  useWhen: 'A native Trace source snapshot is placed in a Showcase composition.',
  avoidWhen: 'The clip does not contain a Trace source snapshot.',
  execution: { entry: TRACE_PROGRAM_ENTRY },
  layer: 'content',
  space: 'content',
};

/** Create a pinned document snapshot from an opened Trace project. */
export function createTraceProgramSnapshot(
  project: TraceProject,
  sourceRevision: number,
): TraceProgramSnapshot {
  if (!project.id) {
    throw new Error('Trace program source must have a saved project id.');
  }
  if (!Number.isSafeInteger(sourceRevision) || sourceRevision < 0) {
    throw new RangeError('Trace program source revision must be a non-negative integer.');
  }
  return {
    formatVersion: 1,
    id: `trace:${project.id}`,
    version: `r${sourceRevision}`,
    sourceProjectId: project.id,
    sourceRevision,
    // Trace documents are JSON data, so this also works in render/test
    // environments that do not expose the newer structuredClone global.
    project: JSON.parse(JSON.stringify(project)) as TraceProject,
  };
}

/** Linked image sources left outside the embedded document package. */
export function traceProgramExternalMediaReferences(
  project: TraceProject,
): string[] {
  return [
    ...new Set(
      Object.values(project.elements)
        .filter((element) => element.type === 'image')
        .map((element) =>
          String(element.attributes.href ?? element.attributes.src ?? '').trim(),
        )
        .filter(
          (source) =>
            source.length > 0 &&
            !/^data:/i.test(source) &&
            !source.startsWith('#'),
        ),
    ),
  ];
}

export function createTraceProgramClipPayload(
  snapshot: TraceProgramSnapshot,
): PrimitiveClipPayload {
  return {
    primitiveId: TRACE_PROGRAM_PRIMITIVE_ID,
    primitiveVersion: TRACE_PROGRAM_PRIMITIVE_VERSION,
    vars: {},
    traceProgram: {
      programId: snapshot.id,
      programVersion: snapshot.version,
    },
  };
}

export interface TraceProgramFrameRequest {
  key: string;
  snapshot: TraceProgramSnapshot;
  frameTimeMs: number;
  width: number;
  height: number;
}

export interface TraceProgramFrameResult {
  key: string;
  bitmap: ImageBitmap;
}

export function resolveTraceProgramSnapshot(
  reference: TraceProgramReference | EmbeddedTraceProgramSnapshot,
  programs: readonly TraceProgramSnapshot[],
): TraceProgramSnapshot | undefined {
  if ('project' in reference) {
    const legacy = reference as EmbeddedTraceProgramSnapshot &
      Partial<Pick<TraceProgramSnapshot, 'id' | 'version'>>;
    return {
      ...legacy,
      id: legacy.id ?? `trace:${legacy.sourceProjectId}`,
      version: legacy.version ?? `r${legacy.sourceRevision}`,
    };
  }
  return programs.find(
    (program) =>
      program.id === reference.programId &&
      program.version === reference.programVersion,
  );
}

const snapshotHashes = new WeakMap<TraceProgramSnapshot, string>();

function hashSnapshot(snapshot: TraceProgramSnapshot): string {
  const cached = snapshotHashes.get(snapshot);
  if (cached) return cached;
  const source = JSON.stringify(snapshot.project);
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  const result = (hash >>> 0).toString(36);
  snapshotHashes.set(snapshot, result);
  return result;
}

export function traceProgramFrameKey(input: {
  clipId: string;
  snapshot: TraceProgramSnapshot;
  localTimeMs: number;
  width: number;
  height: number;
}): string {
  const fps = Math.max(1, Math.round(input.snapshot.project.fps || 30));
  const frameIndex = Math.max(
    0,
    Math.round((input.localTimeMs * fps) / 1000),
  );
  return [
    'trace',
    input.clipId,
    input.snapshot.sourceProjectId,
    input.snapshot.sourceRevision,
    hashSnapshot(input.snapshot),
    `${Math.round(input.width)}x${Math.round(input.height)}`,
    frameIndex,
  ].join(':');
}

export function resolveTraceProgramFrameRequest(input: {
  item: EvaluatedTimelineClip;
  programs: readonly TraceProgramSnapshot[];
  width: number;
  height: number;
}): TraceProgramFrameRequest | null {
  const reference = input.item.clip.payload?.primitive?.traceProgram;
  if (!reference || input.item.itemType !== 'primitive') return null;
  const snapshot = resolveTraceProgramSnapshot(reference, input.programs);
  if (!snapshot) return null;

  const fps = Math.max(1, Math.round(snapshot.project.fps || 30));
  const frameTimeMs =
    Math.max(0, Math.round((input.item.localTimeMs * fps) / 1000)) *
    (1000 / fps);
  return {
    key: traceProgramFrameKey({
      clipId: input.item.clip.id,
      snapshot,
      localTimeMs: input.item.localTimeMs,
      width: input.width,
      height: input.height,
    }),
    snapshot,
    frameTimeMs,
    width: input.width,
    height: input.height,
  };
}

export async function renderTraceProgramFrame(
  request: TraceProgramFrameRequest,
): Promise<TraceProgramFrameResult> {
  if (typeof createImageBitmap !== 'function') {
    throw new Error('Trace program rendering requires createImageBitmap support.');
  }
  const svg = traceProgramFrameSvg({
    project: request.snapshot.project,
    localTimeMs: request.frameTimeMs,
    width: request.width,
    height: request.height,
  });
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const bitmap = await createImageBitmap(blob);
  return { key: request.key, bitmap };
}

export interface PreparedTraceProgramFrames {
  frames: Map<string, CanvasImageSource>;
  dispose: () => void;
}

function collectTraceProgramItems(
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
      Boolean(item.clip.payload?.primitive?.traceProgram),
  );
}

export async function prepareTraceProgramFrames(input: {
  evaluatedTimeline: EditorTimelineFrame;
  programs: readonly TraceProgramSnapshot[];
  width: number;
  height: number;
  signal?: AbortSignal;
}): Promise<PreparedTraceProgramFrames> {
  const frames = new Map<string, CanvasImageSource>();
  const bitmaps: ImageBitmap[] = [];
  try {
    for (const item of collectTraceProgramItems(input.evaluatedTimeline)) {
      if (input.signal?.aborted) break;
      const request = resolveTraceProgramFrameRequest({
        item,
        programs: input.programs,
        width: input.width,
        height: input.height,
      });
      if (!request || frames.has(request.key)) continue;
      const result = await renderTraceProgramFrame(request);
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
