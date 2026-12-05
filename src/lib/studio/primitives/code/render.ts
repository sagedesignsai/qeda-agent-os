/**
 * lib/studio/primitives/code/render.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Bridges evaluated timeline items to sandboxed code frames.
 *
 * Export uses `prepareCodePrimitiveFrames` to resolve every active code clip for
 * one composition frame before the synchronous rasterizer runs. Preview uses the
 * single-item helper and keeps its own bounded cache.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type {
  EditorTimelineFrame,
  EvaluatedTimelineClip,
} from '../../timeline/evaluate';
import { resolvePrimitiveVars, type PrimitiveManifest } from '../manifest';
import { getPrimitiveRegistry } from '../registry';
import {
  codePrimitiveFrameIndex,
  codePrimitiveFrameKey,
} from './frames';
import { renderCodePrimitiveFrame } from './runtime';
import { hasCodePrimitiveSource } from './sources';

export interface CodePrimitiveFrameResult {
  key: string;
  bitmap: ImageBitmap;
}

export interface ResolveCodeFrameInput {
  item: EvaluatedTimelineClip;
  width: number;
  height: number;
  recordingFrame?: CanvasImageSource;
  recordingFrameKey?: string;
}

export interface CodeFrameRequest {
  key: string;
  manifest: PrimitiveManifest;
  vars: Record<string, unknown>;
  frameIndex: number;
  recordingFrameKey?: string;
}

/** Pure lookup of the frame a code-primitive clip needs right now. */
export function resolveCodeFrameRequest(
  input: ResolveCodeFrameInput,
): CodeFrameRequest | null {
  const payload = input.item.clip.payload?.primitive;
  if (!payload || input.item.itemType !== 'primitive') return null;

  const resolution = getPrimitiveRegistry().resolvePinned(
    payload.primitiveId,
    payload.primitiveVersion,
  );
  if (resolution.status === 'missing') return null;
  const manifest = resolution.manifest;
  if (manifest.kind !== 'code') return null;
  if (!hasCodePrimitiveSource(manifest.execution.entry)) return null;

  const vars = resolvePrimitiveVars(manifest, payload.vars).vars;
  const frameIndex = codePrimitiveFrameIndex(input.item.localTimeMs);
  const key = codePrimitiveFrameKey({
    primitiveId: payload.primitiveId,
    primitiveVersion: payload.primitiveVersion,
    vars,
    width: input.width,
    height: input.height,
    frameIndex,
    inputFrameKey: input.recordingFrameKey,
  });
  return { key, manifest, vars, frameIndex, recordingFrameKey: input.recordingFrameKey };
}

/** Render the frame a single code-primitive clip needs right now. */
export async function renderCodeFrameForItem(
  input: ResolveCodeFrameInput,
): Promise<CodePrimitiveFrameResult | null> {
  const request = resolveCodeFrameRequest(input);
  if (!request) return null;

  const inputFrame = input.recordingFrame
    ? await createImageBitmap(input.recordingFrame)
    : undefined;
  const bitmap = await renderCodePrimitiveFrame(
    {
      manifest: request.manifest,
      vars: request.vars,
      width: input.width,
      height: input.height,
    },
    request.frameIndex,
    inputFrame,
  );
  return { key: request.key, bitmap };
}

export interface PreparedCodePrimitiveFrames {
  frames: Map<string, CanvasImageSource>;
  inputFrameKeys: Map<string, string>;
  dispose: () => void;
}

function collectPrimitiveItems(
  frame: EditorTimelineFrame,
): EvaluatedTimelineClip[] {
  return [
    ...frame.overlays,
    ...frame.effects,
    ...frame.video,
    ...frame.captions,
  ].filter(
    (item) =>
      item.itemType === 'primitive' && Boolean(item.clip.payload?.primitive),
  );
}

/**
 * Resolve every code frame needed for one composition frame. The returned
 * bitmaps are owned by the caller and must be disposed after rasterizing.
 */
export async function prepareCodePrimitiveFrames(input: {
  evaluatedTimeline: EditorTimelineFrame;
  width: number;
  height: number;
  signal?: AbortSignal;
  recordingFrame?: CanvasImageSource;
  recordingFrameKey?: string;
}): Promise<PreparedCodePrimitiveFrames> {
  const frames = new Map<string, CanvasImageSource>();
  const inputFrameKeys = new Map<string, string>();
  const bitmaps: ImageBitmap[] = [];

  try {
    for (const item of collectPrimitiveItems(input.evaluatedTimeline)) {
      if (input.signal?.aborted) break;
      const request = resolveCodeFrameRequest({
        item,
        width: input.width,
        height: input.height,
        recordingFrame: input.recordingFrame,
        recordingFrameKey: input.recordingFrameKey,
      });
      if (request?.recordingFrameKey) {
        inputFrameKeys.set(item.clip.id, request.recordingFrameKey);
      }
      const result = await renderCodeFrameForItem({
        item,
        width: input.width,
        height: input.height,
        recordingFrame: input.recordingFrame,
        recordingFrameKey: input.recordingFrameKey,
      });
      if (!result) continue;
      if (frames.has(result.key)) {
        result.bitmap.close();
        continue;
      }
      frames.set(result.key, result.bitmap);
      bitmaps.push(result.bitmap);
    }
  } catch (error) {
    for (const bitmap of bitmaps) bitmap.close();
    throw error;
  }

  return {
    frames,
    inputFrameKeys,
    dispose: () => {
      for (const bitmap of bitmaps) bitmap.close();
    },
  };
}
