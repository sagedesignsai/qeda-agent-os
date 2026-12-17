/**
 * @jest-environment node
 *
 * __tests__/studio-showcase-orchestration.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Showcase Copilot orchestration: cache-aware sequential edits, scene-aware
 * commits, Trace/Motion authoring → packaging → pinned placement, and policy
 * coverage for the Showcase-only tool surface.
 * ─────────────────────────────────────────────────────────────────────────────
 */

jest.mock('ai', () => ({
  tool: jest.fn((config: unknown) => config),
  ToolLoopAgent: jest.fn().mockImplementation((config: unknown) => config),
  isStepCount: jest.fn(),
}));

jest.mock('electron', () => ({
  app: {
    getPath: jest.fn().mockReturnValue('/tmp/test-studio-orchestration'),
    getAppPath: jest.fn().mockReturnValue('/tmp/test-studio-orchestration-app'),
  },
  BrowserWindow: {
    getAllWindows: jest.fn().mockReturnValue([]),
  },
  safeStorage: {
    isEncryptionAvailable: jest.fn().mockReturnValue(false),
  },
  ipcMain: {
    handle: jest.fn(),
  },
}));

import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { applyMigrations } from '../main/db/schema';
import { useTestDatabase } from '../main/db/client';
import {
  saveStudioTake,
  getStudioTake,
  DEFAULT_STUDIO_STYLING,
  type StudioTake,
} from '../main/db/studio-store';
import { createStudioTools } from '../main/tools/studio';
import { studioToolPolicies } from '../main/tools/policies/studio';
import { TraceProjectStore } from '../main/trace/trace-project-store';
import type { TraceProjectIndexRow } from '../main/trace/trace-project-index';
import { MotionProjectStore } from '../main/motion/project-store';
import type { MotionProjectIndexRow } from '../main/motion/project-index';
import { resolveTraceProgramSnapshot } from '../lib/studio/primitives/trace/render';
import { resolveMotionProgramSnapshot } from '../lib/studio/primitives/motion/render';
import { getStudioScenes } from '../lib/studio/scenes';

class MemoryTraceIndex {
  rows = new Map<string, TraceProjectIndexRow>();
  list() {
    return [...this.rows.values()];
  }
  get(id: string) {
    return this.rows.get(id);
  }
  upsert(row: TraceProjectIndexRow) {
    this.rows.set(row.id, row);
  }
  markMissing(id: string, missing: boolean) {
    const row = this.rows.get(id);
    if (row) this.rows.set(id, { ...row, missing: missing ? 1 : 0 });
  }
  touch(id: string, openedAt: string) {
    const row = this.rows.get(id);
    if (row) this.rows.set(id, { ...row, last_opened_at: openedAt });
  }
  setThumbnail(id: string, thumbnailSvg: string | null) {
    const row = this.rows.get(id);
    if (row) this.rows.set(id, { ...row, thumbnail_svg: thumbnailSvg });
  }
  delete(id: string) {
    this.rows.delete(id);
  }
}

class MemoryMotionIndex {
  rows = new Map<string, MotionProjectIndexRow>();
  list() {
    return [...this.rows.values()];
  }
  get(id: string) {
    return this.rows.get(id);
  }
  upsert(row: MotionProjectIndexRow) {
    this.rows.set(row.id, row);
  }
  markMissing(id: string, missing: boolean) {
    const row = this.rows.get(id);
    if (row) this.rows.set(id, { ...row, missing: missing ? 1 : 0 });
  }
  delete(id: string) {
    this.rows.delete(id);
  }
}

const TAKE_ID = 'take-orchestration';

function makeTake(overrides: Partial<StudioTake> = {}): StudioTake {
  return {
    id: TAKE_ID,
    projectId: null,
    title: 'Showcase Explainer',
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

describe('Showcase Copilot orchestration', () => {
  let db: Database.Database;
  let root: string;
  let traceStore: TraceProjectStore;
  let motionStore: MotionProjectStore;
  let traceCounter: number;
  let motionCounter: number;
  const mockBroadcast = jest.fn();

  const makeTools = (options: Record<string, unknown> = {}) =>
    createStudioTools({
      activeTakeId: TAKE_ID,
      includeContextTools: false,
      includeShowcaseOrchestration: true,
      traceStore,
      motionStore,
      broadcastChanged: mockBroadcast,
      ...options,
    }) as Record<string, any>;

  const run = async (
    tools: Record<string, any>,
    name: string,
    input: Record<string, unknown> = {},
  ) => tools[name].execute(input, {} as any);

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'studio-orchestration-'));
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    applyMigrations(db);
    useTestDatabase(db);
    mockBroadcast.mockClear();

    traceCounter = 0;
    traceStore = new TraceProjectStore(
      path.join(root, 'trace'),
      new MemoryTraceIndex(),
      () => new Date('2026-12-17T00:00:00.000Z'),
      () => `trc_test_${++traceCounter}`,
    );
    motionCounter = 0;
    motionStore = new MotionProjectStore(
      path.join(root, 'motion'),
      new MemoryMotionIndex(),
      () => new Date('2026-12-17T00:00:00.000Z'),
      () => `prj_test_${++motionCounter}`,
    );
    saveStudioTake(makeTake());
  });

  afterEach(async () => {
    useTestDatabase(null as any);
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  it('preserves sequential edits through cache-aware, scene-coherent commits', async () => {
    const tools = makeTools();

    const zoom = await run(tools, 'addKineticZoom', {
      startMs: 1000,
      endMs: 2500,
      scale: 1.6,
    });
    expect(zoom.success).toBe(true);
    const captions = await run(tools, 'setCaptions', {
      captions: [{ startMs: 0, endMs: 1500, text: 'Hello' }],
    });
    expect(captions.success).toBe(true);

    const added = await run(tools, 'addStudioScene', {
      name: 'Beat 2',
      templateId: 'blank',
    });
    expect(added.success).toBe(true);
    const beatId = added.sceneId as string;

    // Two sequential editing calls on the materialized active scene must see
    // each other's writes (track creation then clip placement).
    const track = await run(tools, 'createTrack', { type: 'overlays' });
    expect(track.success).toBe(true);
    const clip = await run(tools, 'addClip', {
      trackId: track.track.id,
      name: 'Callout',
      itemType: 'overlay',
      startMs: 100,
      durationMs: 900,
      payload: { x: 0.25, y: 0.25 },
    });
    expect(clip.success).toBe(true);

    const saved = getStudioTake(TAKE_ID)!;
    const mainScene = saved.scenes?.find((scene) => scene.id === 'scene-main');
    expect(mainScene?.zooms).toHaveLength(1);
    expect(mainScene?.captions).toHaveLength(1);
    expect(saved.zooms ?? []).toHaveLength(0);
    expect(saved.captions ?? []).toHaveLength(0);
    expect(saved.activeSceneId).toBe(beatId);
    const beat = saved.scenes?.find((scene) => scene.id === beatId);
    expect(beat?.tracks?.[0].clips.map((entry) => entry.id)).toEqual([
      clip.clip.id,
    ]);
    // Projected top-level tracks match the active scene content.
    expect(saved.tracks?.[0].clips.map((entry) => entry.id)).toEqual([
      clip.clip.id,
    ]);

    // Switch away and back: scene content survives and remains coherent.
    await run(tools, 'selectStudioScene', { sceneId: 'scene-main' });
    const main = getStudioTake(TAKE_ID)!;
    expect(main.activeSceneId).toBe('scene-main');
    expect(main.tracks ?? []).toHaveLength(0);

    await run(tools, 'selectStudioScene', { sceneId: beatId });
    const restored = getStudioTake(TAKE_ID)!;
    expect(restored.activeSceneId).toBe(beatId);
    expect(restored.tracks?.[0].clips[0].name).toBe('Callout');
    expect(
      restored.scenes?.find((scene) => scene.id === beatId)?.tracks?.[0]
        .clips[0].name,
    ).toBe('Callout');
  });

  it('adds, renames, reorders, selects and transitions scenes with derived timing', async () => {
    const tools = makeTools();

    const implicit = await run(tools, 'getStudioScenes');
    expect(implicit.scenes).toHaveLength(1);
    expect(implicit.scenes[0].id).toBe('scene-main');

    const intro = await run(tools, 'addStudioScene', {
      name: 'Intro',
      templateId: 'intro',
    });
    expect(intro.success).toBe(true);
    const outro = await run(tools, 'addStudioScene', {
      name: 'Outro',
      templateId: 'outro',
    });
    expect(outro.success).toBe(true);

    const renamed = await run(tools, 'renameStudioScene', {
      sceneId: intro.sceneId,
      name: 'Opening',
    });
    expect(renamed.success).toBe(true);

    const reordered = await run(tools, 'reorderStudioScenes', {
      fromIndex: 2,
      toIndex: 1,
    });
    expect(reordered.success).toBe(true);
    expect(reordered.scenes.map((scene: any) => scene.name)).toEqual([
      'Scene 1',
      'Outro',
      'Opening',
    ]);

    const selected = await run(tools, 'selectStudioScene', {
      sceneId: 'scene-main',
    });
    expect(selected.activeSceneId).toBe('scene-main');

    const transition = await run(tools, 'setStudioSceneTransition', {
      sceneId: intro.sceneId,
      type: 'crossfade',
      durationMs: 300,
    });
    expect(transition.success).toBe(true);
    const targetItem = transition.sequence.items.find(
      (item: any) => item.sceneId === intro.sceneId,
    );
    const previousItem = transition.sequence.items.find(
      (item: any) => item.sceneId === outro.sceneId,
    );
    expect(targetItem.transitionIn).toEqual({
      type: 'crossfade',
      durationMs: 300,
    });
    expect(targetItem.startMs).toBe(
      previousItem.startMs + previousItem.durationMs - 300,
    );

    const saved = getStudioTake(TAKE_ID)!;
    expect(saved.scenes?.map((scene) => scene.name)).toEqual([
      'Scene 1',
      'Outro',
      'Opening',
    ]);
    expect(saved.sequence?.items).toHaveLength(3);
    expect(saved.activeSceneId).toBe('scene-main');
  });

  it('authors, packages, pins and places a Trace program without following later source edits', async () => {
    const tools = makeTools();
    const scene = await run(tools, 'addStudioScene', {
      name: 'Infographic',
      templateId: 'blank',
    });
    const sceneId = scene.sceneId as string;

    const created = await run(tools, 'traceCreateProject', {
      name: 'Revenue infographic',
      width: 1280,
      height: 720,
      durationMs: 4000,
    });
    expect(created.projectId).toBeTruthy();
    const projectId = created.projectId as string;

    const authored = await run(tools, 'traceAddElements', {
      projectId,
      elements: [
        {
          id: 'headline',
          type: 'text',
          name: 'Headline',
          x: 120,
          y: 140,
          text: 'Quarterly results',
          fontSize: 64,
        },
        {
          id: 'photo',
          type: 'image',
          name: 'Photo',
          x: 120,
          y: 320,
          width: 400,
          height: 200,
          href: 'https://assets.example.test/photo.png',
        },
      ],
    });
    expect(authored.error).toBeUndefined();
    expect(authored.addedIds).toEqual(['headline', 'photo']);

    const placed = await run(tools, 'placeTraceProgram', {
      projectId,
      sceneId,
      startMs: 250,
    });
    expect(placed.success).toBe(true);
    expect(placed.sourceProjectId).toBe(projectId);
    expect(placed.sourceRevision).toBe(1);
    expect(placed.programId).toBe(`trace:${projectId}`);
    expect(placed.programVersion).toBe('r1');
    expect(placed.pinnedNewSnapshot).toBe(true);
    expect(placed.sceneId).toBe(sceneId);
    expect(placed.placementStartMs).toBe(250);
    expect(placed.unresolvedMedia).toEqual([
      'https://assets.example.test/photo.png',
    ]);
    expect(placed.warnings.length).toBeGreaterThan(0);

    let saved = getStudioTake(TAKE_ID)!;
    expect(saved.tracePrograms).toHaveLength(1);
    expect(saved.tracePrograms?.[0].version).toBe('r1');
    const sceneAfterPlace = saved.scenes?.find((entry) => entry.id === sceneId);
    const firstClip = sceneAfterPlace?.tracks
      ?.flatMap((track) => track.clips)
      .find((clip) => clip.id === placed.clipId);
    expect(firstClip?.itemType).toBe('primitive');
    expect(firstClip?.payload?.primitive?.traceProgram).toEqual({
      programId: placed.programId,
      programVersion: 'r1',
    });
    expect(
      resolveTraceProgramSnapshot(
        firstClip!.payload!.primitive!.traceProgram as any,
        saved.tracePrograms!,
      )?.version,
    ).toBe('r1');

    // A later source revision must not change the existing placement.
    const revised = await run(tools, 'traceAddElements', {
      projectId,
      elements: [
        {
          id: 'subtitle',
          type: 'text',
          name: 'Subtitle',
          x: 120,
          y: 240,
          text: 'Updated numbers',
          fontSize: 36,
        },
      ],
    });
    expect(revised.error).toBeUndefined();
    expect((await traceStore.openProject(projectId)).revision).toBe(2);
    saved = getStudioTake(TAKE_ID)!;
    expect(saved.tracePrograms?.map((program) => program.version)).toEqual([
      'r1',
    ]);
    expect(
      saved.scenes
        ?.find((entry) => entry.id === sceneId)
        ?.tracks?.flatMap((track) => track.clips)
        .find((clip) => clip.id === placed.clipId)?.payload?.primitive
        ?.traceProgram,
    ).toEqual({ programId: placed.programId, programVersion: 'r1' });

    // Explicitly re-placing packages revision 2 and leaves revision 1 pinned.
    const second = await run(tools, 'placeTraceProgram', {
      projectId,
      sceneId,
      startMs: 500,
    });
    expect(second.success).toBe(true);
    expect(second.sourceRevision).toBe(2);
    expect(second.programVersion).toBe('r2');
    expect(second.pinnedNewSnapshot).toBe(true);
    saved = getStudioTake(TAKE_ID)!;
    expect(saved.tracePrograms?.map((program) => program.version)).toEqual([
      'r1',
      'r2',
    ]);
    const clips = saved.scenes
      ?.find((entry) => entry.id === sceneId)
      ?.tracks?.flatMap((track) => track.clips);
    expect(
      clips?.find((clip) => clip.id === placed.clipId)?.payload?.primitive
        ?.traceProgram,
    ).toEqual({ programId: second.programId, programVersion: 'r1' });
    expect(
      clips?.find((clip) => clip.id === second.clipId)?.payload?.primitive
        ?.traceProgram,
    ).toEqual({ programId: second.programId, programVersion: 'r2' });

    // Re-placing the same revision reuses the take-level snapshot.
    const repeat = await run(tools, 'placeTraceProgram', {
      projectId,
      sceneId,
      startMs: 750,
    });
    expect(repeat.success).toBe(true);
    expect(repeat.pinnedNewSnapshot).toBe(false);
    expect(getStudioTake(TAKE_ID)?.tracePrograms).toHaveLength(2);

    // Program library stays take-level across scene switches.
    await run(tools, 'selectStudioScene', { sceneId: 'scene-main' });
    expect(getStudioTake(TAKE_ID)?.tracePrograms).toHaveLength(2);
  });

  it('authors, persists, packages and pins a Motion program across revisions', async () => {
    const tools = makeTools();
    const scene = await run(tools, 'addStudioScene', {
      name: 'Motion beat',
      templateId: 'blank',
    });
    const sceneId = scene.sceneId as string;

    const created = await run(tools, 'createMotionProject', {
      name: 'Motion diagram',
      width: 1280,
      height: 720,
      fps: 30,
      durationSec: 3,
    });
    expect(created.success).toBe(true);
    const projectId = created.projectId as string;
    expect(created.revision).toBe(0);

    // Add an asset entry whose file is absent so packaging reports it.
    const opened = await motionStore.openProject(projectId);
    await motionStore.saveProject(
      projectId,
      {
        ...opened.document,
        revision: opened.document.revision + 1,
        assets: [
          ...opened.document.assets,
          {
            id: 'asset_missing',
            name: 'Missing SVG',
            kind: 'image',
            mimeType: 'image/svg+xml',
            path: 'assets/asset_missing/source.svg',
            hash: 'b'.repeat(64),
            byteSize: 4,
            frameCount: 1,
            createdAt: '2026-12-17T00:00:00.000Z',
          },
        ],
      },
      { expectedRevision: opened.document.revision },
    );
    const selected = await run(tools, 'selectMotionProject', { projectId });
    expect(selected.success).toBe(true);
    expect(selected.revision).toBe(1);

    // Each motion.* call saves its own revision immediately.
    const added = await run(tools, 'motion.scene.director', {
      action: 'addNode',
      node: { nodeId: 'extra_text', type: 'text.title', name: 'Extra' },
    });
    expect(added.success).toBe(true);
    expect(added.applied).toBe(1);
    let doc = (await motionStore.openProject(projectId)).document;
    expect(doc.revision).toBe(2);
    expect(doc.scene.nodes.some((node) => node.id === 'extra_text')).toBe(true);

    const updated = await run(tools, 'motion.scene.director', {
      action: 'updateNode',
      node: { nodeId: 'extra_text', name: 'Extra updated' },
    });
    expect(updated.success).toBe(true);
    doc = (await motionStore.openProject(projectId)).document;
    expect(doc.revision).toBe(3);
    expect(
      doc.scene.nodes.find((node) => node.id === 'extra_text')?.name,
    ).toBe('Extra updated');

    const placed = await run(tools, 'placeMotionProgram', {
      projectId,
      sceneId,
      startMs: 100,
    });
    expect(placed.success).toBe(true);
    expect(placed.sourceProjectId).toBe(projectId);
    expect(placed.sourceRevision).toBe(3);
    expect(placed.programId).toBe(`motion:${projectId}`);
    expect(placed.programVersion).toBe('r3');
    expect(placed.pinnedNewSnapshot).toBe(true);
    expect(placed.sceneId).toBe(sceneId);
    expect(placed.placementStartMs).toBe(100);
    expect(placed.unresolvedAssets).toEqual(['Missing SVG']);
    expect(placed.warnings.length).toBeGreaterThan(0);

    let saved = getStudioTake(TAKE_ID)!;
    expect(saved.motionPrograms).toHaveLength(1);
    expect(saved.motionPrograms?.[0].version).toBe('r3');
    expect(saved.motionPrograms?.[0].unresolvedAssets).toEqual([
      'Missing SVG',
    ]);
    const firstClip = saved.scenes
      ?.find((entry) => entry.id === sceneId)
      ?.tracks?.flatMap((track) => track.clips)
      .find((clip) => clip.id === placed.clipId);
    expect(firstClip?.payload?.primitive?.motionProgram).toEqual({
      programId: placed.programId,
      programVersion: 'r3',
    });
    expect(
      resolveMotionProgramSnapshot(
        firstClip!.payload!.primitive!.motionProgram as any,
        saved.motionPrograms!,
      )?.version,
    ).toBe('r3');

    // A later Motion edit keeps the existing Showcase placement pinned.
    await run(tools, 'motion.scene.director', {
      action: 'updateNode',
      node: { nodeId: 'extra_text', name: 'Extra updated again' },
    });
    doc = (await motionStore.openProject(projectId)).document;
    expect(doc.revision).toBe(4);
    saved = getStudioTake(TAKE_ID)!;
    expect(saved.motionPrograms?.map((program) => program.version)).toEqual([
      'r3',
    ]);
    expect(
      saved.scenes
        ?.find((entry) => entry.id === sceneId)
        ?.tracks?.flatMap((track) => track.clips)
        .find((clip) => clip.id === placed.clipId)?.payload?.primitive
        ?.motionProgram,
    ).toEqual({ programId: placed.programId, programVersion: 'r3' });

    const second = await run(tools, 'placeMotionProgram', {
      projectId,
      sceneId,
      startMs: 300,
    });
    expect(second.success).toBe(true);
    expect(second.sourceRevision).toBe(4);
    expect(second.programVersion).toBe('r4');
    expect(second.pinnedNewSnapshot).toBe(true);
    saved = getStudioTake(TAKE_ID)!;
    expect(saved.motionPrograms?.map((program) => program.version)).toEqual([
      'r3',
      'r4',
    ]);
    const clips = saved.scenes
      ?.find((entry) => entry.id === sceneId)
      ?.tracks?.flatMap((track) => track.clips);
    expect(
      clips?.find((clip) => clip.id === placed.clipId)?.payload?.primitive
        ?.motionProgram,
    ).toEqual({ programId: second.programId, programVersion: 'r3' });
    expect(
      clips?.find((clip) => clip.id === second.clipId)?.payload?.primitive
        ?.motionProgram,
    ).toEqual({ programId: second.programId, programVersion: 'r4' });

    // Re-placing the same revision reuses the pinned snapshot.
    const repeat = await run(tools, 'placeMotionProgram', {
      projectId,
      sceneId,
      startMs: 500,
    });
    expect(repeat.success).toBe(true);
    expect(repeat.pinnedNewSnapshot).toBe(false);
    expect(getStudioTake(TAKE_ID)?.motionPrograms).toHaveLength(2);
    const finalTake = getStudioTake(TAKE_ID)!;
    const activeScene = getStudioScenes(finalTake).find(
      (scene) => scene.id === finalTake.activeSceneId,
    );
    expect(activeScene?.id).toBe(sceneId);
  });

  it('classifies every Showcase orchestration tool and keeps them out of edit mode', async () => {
    const showcaseTools = makeTools();
    for (const name of Object.keys(showcaseTools)) {
      expect(studioToolPolicies[name]).toBeDefined();
    }
    expect(studioToolPolicies.placeTraceProgram?.capability).toBe('write-local');
    expect(studioToolPolicies.placeMotionProgram?.capability).toBe('write-local');
    expect(studioToolPolicies.getStudioScenes?.capability).toBe('read');
    expect(studioToolPolicies.listTraceProjects?.capability).toBe('read');
    expect(studioToolPolicies['motion.scene.director']?.capability).toBe(
      'write-local',
    );

    const editTools = createStudioTools({
      activeTakeId: TAKE_ID,
      includeContextTools: false,
    }) as Record<string, any>;
    expect(editTools.getStudioScenes).toBeUndefined();
    expect(editTools.placeTraceProgram).toBeUndefined();
    expect(editTools.placeMotionProgram).toBeUndefined();
    expect(editTools.createMotionProject).toBeUndefined();
  });
});
