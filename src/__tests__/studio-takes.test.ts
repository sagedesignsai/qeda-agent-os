/**
 * __tests__/studio-takes.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Unit tests for Showcase Studio DB operations:
 *   - Schema migration idempotency for studio_takes
 *   - CRUD operations for showcase takes
 *   - Project-scoped filtering
 *   - Keyframe zooms, silence cuts, and styling persistence
 * ─────────────────────────────────────────────────────────────────────────────
 */

import Database from 'better-sqlite3';
import { applyMigrations } from '../main/db/schema';
import { useTestDatabase } from '../main/db/client';
import { createBlankTraceProject } from '../lib/trace/defaults';
import { createTraceProgramSnapshot } from '../lib/studio/primitives/trace/render';
import { createBlankMotionDocument } from '../lib/motion/defaults';
import { createMotionProgramSnapshot } from '../lib/studio/primitives/motion/render';
import {
  listStudioTakes,
  getStudioTake,
  saveStudioTake,
  deleteStudioTake,
  updateStudioTakeMediaPrep,
} from '../main/db/studio-store';

describe('Showcase Studio Database Store', () => {
  let db: InstanceType<typeof Database>;

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    applyMigrations(db);
    useTestDatabase(db);
  });

  afterEach(() => {
    // @ts-expect-error reset test db
    useTestDatabase(null);
    db.close();
  });

  it('saves and retrieves a showcase take with default styling', () => {
    const saved = saveStudioTake({
      id: 'take-1',
      title: 'Initial Feature Demo',
      sourceType: 'window',
      sourceName: 'VS Code',
      durationMs: 8400,
      videoPath: '/tmp/test.webm',
    });

    expect(saved.id).toBe('take-1');
    expect(saved.title).toBe('Initial Feature Demo');
    expect(saved.sourceType).toBe('window');
    expect(saved.durationMs).toBe(8400);
    expect(saved.styling.aspectRatio).toBe('16:9');
    expect(saved.styling.zoomIntensity).toBe(1.5);

    const fetched = getStudioTake('take-1');
    expect(fetched).not.toBeNull();
    expect(fetched?.title).toBe('Initial Feature Demo');
    expect(fetched?.durationMs).toBe(8400);
  });

  it('persists kinetic zoom keyframes, silence cuts, and captions', () => {
    saveStudioTake({
      id: 'take-2',
      title: 'Zoom Demo',
      videoPath: '/tmp/zoom.webm',
      durationMs: 12000,
      zooms: [
        {
          id: 'z-1',
          startMs: 1000,
          endMs: 3500,
          targetX: 0.65,
          targetY: 0.4,
          scale: 1.8,
        },
      ],
      cuts: [
        {
          id: 'c-1',
          startMs: 4000,
          endMs: 5200,
          reason: 'silence',
        },
      ],
      captions: [
        {
          id: 'cap-1',
          startMs: 500,
          endMs: 2500,
          text: 'Building intelligent local agents',
        },
      ],
    });

    const loaded = getStudioTake('take-2');
    expect(loaded?.zooms.length).toBe(1);
    expect(loaded?.zooms[0].scale).toBe(1.8);
    expect(loaded?.zooms[0].targetX).toBe(0.65);

    expect(loaded?.cuts.length).toBe(1);
    expect(loaded?.cuts[0].reason).toBe('silence');

    expect(loaded?.captions.length).toBe(1);
    expect(loaded?.captions[0].text).toBe('Building intelligent local agents');
  });

  it('persists scenes and reports the story duration in the project list', () => {
    saveStudioTake({
      id: 'take-scenes',
      title: 'Multi-scene Demo',
      videoPath: '/tmp/scenes.webm',
      durationMs: 8000,
      scenes: [
        { id: 's1', name: 'Intro', durationMs: 2500, tracks: [] },
        { id: 's2', name: 'Demo', durationMs: 6000, tracks: [] },
      ],
      activeSceneId: 's2',
    });

    const loaded = getStudioTake('take-scenes');
    expect(loaded?.scenes).toHaveLength(2);
    expect(loaded?.activeSceneId).toBe('s2');
    expect(loaded?.scenes?.[1].name).toBe('Demo');

    const summary = listStudioTakes().find((take) => take.id === 'take-scenes');
    expect(summary?.sceneCount).toBe(2);
    expect(summary?.durationMs).toBe(8500);
  });

  it('persists take-level Trace packages across unrelated partial updates', () => {
    const traceProgram = createTraceProgramSnapshot(
      createBlankTraceProject('Reusable diagram', { id: 'trace-diagram' }),
      12,
    );
    saveStudioTake({
      id: 'take-trace-program',
      title: 'Trace-backed explainer',
      videoPath: '/tmp/trace-program.webm',
      tracePrograms: [traceProgram],
    });

    saveStudioTake({
      id: 'take-trace-program',
      title: 'Renamed explainer',
    });

    expect(getStudioTake('take-trace-program')?.tracePrograms).toEqual([
      traceProgram,
    ]);
  });

  it('persists take-level Motion programs across unrelated partial updates', () => {
    const motionProgram = createMotionProgramSnapshot(
      createBlankMotionDocument({
        id: 'motion-diagram',
        name: 'Reusable Motion diagram',
        duration: 3,
        fps: 30,
      }),
      5,
    );
    saveStudioTake({
      id: 'take-motion-program',
      title: 'Motion-backed explainer',
      videoPath: '/tmp/motion-program.webm',
      motionPrograms: [motionProgram],
    });

    saveStudioTake({
      id: 'take-motion-program',
      title: 'Renamed explainer',
    });

    expect(getStudioTake('take-motion-program')?.motionPrograms).toEqual([
      motionProgram,
    ]);
  });

  it('applies partial updates without clearing untouched take fields', () => {
    saveStudioTake({
      id: 'take-patch',
      title: 'Patch Demo',
      videoPath: '/tmp/patch.webm',
      zooms: [
        {
          id: 'z-keep',
          startMs: 100,
          endMs: 900,
          targetX: 0.5,
          targetY: 0.5,
          scale: 1.4,
        },
      ],
    });

    saveStudioTake({ id: 'take-patch', title: 'Renamed Demo' });

    const updated = getStudioTake('take-patch');
    expect(updated?.title).toBe('Renamed Demo');
    expect(updated?.videoPath).toBe('/tmp/patch.webm');
    expect(updated?.zooms).toHaveLength(1);
    expect(updated?.zooms[0].id).toBe('z-keep');
  });

  it('invalidates prepared media when the base video source changes', () => {
    saveStudioTake({
      id: 'take-media-prep',
      videoPath: '/tmp/original.webm',
    });
    updateStudioTakeMediaPrep('take-media-prep', {
      probeJson: '{}',
      optimizedPath: '/tmp/optimized.mp4',
      filmstripPath: '/tmp/filmstrip.webp',
      waveformPath: '/tmp/peaks.bin',
      mediaReadyAt: 123,
    });

    saveStudioTake({ id: 'take-media-prep', title: 'Edited title' });
    expect(getStudioTake('take-media-prep')?.mediaReadyAt).toBe(123);

    saveStudioTake({
      id: 'take-media-prep',
      videoPath: '/tmp/replacement.webm',
    });

    const updated = getStudioTake('take-media-prep');
    expect(updated?.mediaReadyAt).toBeNull();
    expect(updated?.probeJson).toBeNull();
    expect(updated?.optimizedPath).toBeNull();
    expect(updated?.filmstripPath).toBeNull();
    expect(updated?.waveformPath).toBeNull();
  });

  it('filters takes by project scope', () => {
    // Seed project
    db.prepare(
      `INSERT INTO projects (id, name, description, status)
       VALUES ('proj-alpha', 'Project Alpha', 'Core App', 'active')`,
    ).run();

    saveStudioTake({
      id: 'take-scoped',
      projectId: 'proj-alpha',
      title: 'Alpha Showcase',
      videoPath: '/tmp/alpha.webm',
    });

    saveStudioTake({
      id: 'take-inbox',
      projectId: null,
      title: 'Inbox Showcase',
      videoPath: '/tmp/inbox.webm',
    });

    const all = listStudioTakes();
    expect(all.length).toBe(2);

    const scoped = listStudioTakes('proj-alpha');
    expect(scoped.length).toBe(1);
    expect(scoped[0].id).toBe('take-scoped');
    expect(scoped[0].projectName).toBe('Project Alpha');
  });

  it('returns narrow paginated take summaries', () => {
    for (let i = 0; i < 3; i++) {
      saveStudioTake({
        id: `take-page-${i}`,
        title: `Page ${i}`,
        videoPath: `/tmp/page-${i}.webm`,
      });
    }

    expect(listStudioTakes(null, 2, 0)).toHaveLength(2);
    expect(listStudioTakes(null, 2, 2)).toHaveLength(1);
  });

  it('deletes a showcase take cleanly', () => {
    saveStudioTake({
      id: 'take-del',
      title: 'To Delete',
      videoPath: '/tmp/del.webm',
    });

    expect(getStudioTake('take-del')).not.toBeNull();
    const deleted = deleteStudioTake('take-del');
    expect(deleted).toBe(true);
    expect(getStudioTake('take-del')).toBeNull();
  });
});
