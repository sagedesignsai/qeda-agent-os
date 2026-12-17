/**
 * __tests__/studio-programs.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pinned program library helpers: usage counting, explicit batch retargeting
 * across scenes, and unused-pin cleanup.
 */

import {
  countPinnedProgramUsage,
  removeProgramSnapshotFromLibrary,
  replaceProgramPinInTake,
} from '../lib/studio/programs';
import {
  createTraceProgramClipPayload,
  createTraceProgramSnapshot,
} from '../lib/studio/primitives/trace/render';
import { createBlankTraceProject } from '../lib/trace/defaults';
import { DEFAULT_STUDIO_STYLING } from '../lib/studio/styling';
import type { StudioTake, StudioTrack } from '../lib/studio/types';

function makeTake(overrides: Partial<StudioTake> = {}): StudioTake {
  return {
    id: 'take-1',
    projectId: null,
    title: 'Demo',
    description: null,
    sourceType: 'screen',
    sourceName: 'Display',
    durationMs: 10000,
    videoPath: '/tmp/demo.mp4',
    audioPath: null,
    mouseEventsPath: null,
    cuts: [],
    zooms: [],
    captions: [],
    effects: [],
    overlays: [],
    styling: DEFAULT_STUDIO_STYLING,
    socialKit: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function traceTracks(clipId: string, programId: string, version: string): StudioTrack[] {
  return [
    {
      id: 'layer-overlays',
      name: 'Overlays',
      type: 'overlays',
      locked: false,
      visible: true,
      clips: [
        {
          id: clipId,
          trackId: 'layer-overlays',
          itemType: 'primitive',
          name: 'Trace title',
          startMs: 0,
          durationMs: 4000,
          sourceInMs: 0,
          sourceDurationMs: 4000,
          payload: {
            primitive: {
              primitiveId: 'qeda.trace/project',
              primitiveVersion: '1.0.0',
              vars: {},
              traceProgram: { programId, programVersion: version },
            },
          },
        },
      ],
    },
  ];
}

describe('studio program library helpers', () => {
  const project = createBlankTraceProject('Title', {
    id: 'trace-1',
    durationMs: 4000,
  });
  const r1 = createTraceProgramSnapshot(project, 1);
  const r2 = createTraceProgramSnapshot(project, 2);

  it('counts pinned placements across scenes and retargets all of them', () => {
    const take = makeTake({
      tracePrograms: [r1],
      scenes: [
        { id: 'a', name: 'A', durationMs: 4000, tracks: [] },
        {
          id: 'b',
          name: 'B',
          durationMs: 4000,
          tracks: traceTracks('clip-b', r1.id, r1.version),
        },
      ],
      activeSceneId: 'b',
      tracks: traceTracks('clip-b', r1.id, r1.version),
    });

    expect(countPinnedProgramUsage(take, 'trace', r1.id, r1.version)).toBe(1);

    const next = replaceProgramPinInTake(
      take,
      'trace',
      { programId: r1.id, programVersion: r1.version },
      r2,
    );

    expect(next.tracePrograms?.map((entry) => entry.version)).toEqual([
      r2.version,
    ]);
    expect(countPinnedProgramUsage(next, 'trace', r1.id, r1.version)).toBe(0);
    expect(countPinnedProgramUsage(next, 'trace', r2.id, r2.version)).toBe(1);
    expect(
      next.scenes?.[1].tracks?.[0].clips[0].payload?.primitive?.traceProgram,
    ).toEqual({ programId: r2.id, programVersion: r2.version });
    expect(
      next.tracks?.[0].clips[0].payload?.primitive?.traceProgram,
    ).toEqual({ programId: r2.id, programVersion: r2.version });
  });

  it('removes only the requested pinned snapshot from the library', () => {
    const take = makeTake({ tracePrograms: [r1, r2] });
    const next = removeProgramSnapshotFromLibrary(
      take,
      'trace',
      r1.id,
      r1.version,
    );
    expect(next.tracePrograms?.map((entry) => entry.version)).toEqual([
      r2.version,
    ]);
  });

  it('builds clip payloads that reference the pinned version only', () => {
    const payload = createTraceProgramClipPayload(r1);
    expect(payload.traceProgram).toEqual({
      programId: r1.id,
      programVersion: r1.version,
    });
  });
});
