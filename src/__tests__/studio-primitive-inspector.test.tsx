/**
 * __tests__/studio-primitive-inspector.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Generic inspector tests for native `itemType: 'primitive'` clips.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ClipPropertiesSection } from '@/components/studio/inspector/sections/ClipPropertiesSection';
import { CORE_PACK } from '@/lib/studio/primitives/builtin-pack';
import { resolvePrimitiveVars } from '@/lib/studio/primitives/manifest';
import type { TimelineClip, TimelineTrack } from '@/lib/studio-types';
import { createBlankTraceProject } from '@/lib/trace/defaults';
import { createTraceProgramSnapshot } from '@/lib/studio/primitives/trace/render';
import { createBlankMotionDocument } from '@/lib/motion/defaults';
import {
  createMotionProgramSnapshot,
  MOTION_PROGRAM_PRIMITIVE_ID,
  MOTION_PROGRAM_PRIMITIVE_VERSION,
} from '@/lib/studio/primitives/motion/render';

const originalElectronDescriptor = Object.getOwnPropertyDescriptor(
  window,
  'electron',
);

afterEach(() => {
  if (originalElectronDescriptor) {
    Object.defineProperty(window, 'electron', originalElectronDescriptor);
  } else {
    Reflect.deleteProperty(window, 'electron');
  }
});

describe('PrimitiveInspectorSection', () => {
  const manifest = CORE_PACK.primitives.find(
    (m) => m.id === 'qeda.core/native-anchored-callout',
  )!;

  function makeClip(overrides: Record<string, unknown> = {}): {
    track: TimelineTrack;
    clip: TimelineClip;
  } {
    const clip: TimelineClip = {
      id: 'clip-prim-1',
      trackId: 'layer-overlays-1',
      itemType: 'primitive',
      name: manifest.title,
      startMs: 500,
      durationMs: manifest.durationMs,
      sourceStartMs: 0,
      sourceDurationMs: manifest.durationMs,
      payload: {
        primitive: {
          primitiveId: manifest.id,
          primitiveVersion: manifest.version,
          vars: resolvePrimitiveVars(manifest, overrides).vars,
        },
      },
    };
    const track: TimelineTrack = {
      id: 'layer-overlays-1',
      type: 'overlays',
      name: 'Overlays',
      locked: false,
      visible: true,
      clips: [clip],
    };
    return { track, clip };
  }

  it('keeps the rest of the clip payload when a variable changes', () => {
    const { track, clip } = makeClip({ title: 'Initial title' });
    const withTransform: TimelineClip = {
      ...clip,
      payload: {
        ...clip.payload,
        transform: { position: { x: 12, y: 4 } },
      },
    };
    const onUpdateClip = jest.fn();

    render(
      <ClipPropertiesSection
        track={{ ...track, clips: [withTransform] }}
        clip={withTransform}
        onUpdateClip={onUpdateClip}
        onDeleteClip={jest.fn()}
        onDeselectClip={jest.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Deploy now' },
    });

    expect(onUpdateClip).toHaveBeenCalledWith(
      'clip-prim-1',
      expect.objectContaining({
        payload: expect.objectContaining({
          transform: { position: { x: 12, y: 4 } },
        }),
      }),
    );
  });

  it('renders manifest variable controls, edits vars, and resets defaults', () => {
    const { track, clip } = makeClip({ title: 'Initial title' });
    const onUpdateClip = jest.fn();

    render(
      <ClipPropertiesSection
        track={track}
        clip={clip}
        onUpdateClip={onUpdateClip}
        onDeleteClip={jest.fn()}
        onDeselectClip={jest.fn()}
      />,
    );

    expect(screen.getByText('PRIMITIVE')).toBeInTheDocument();
    const titleField = screen.getByLabelText('Title') as HTMLTextAreaElement;
    expect(titleField.value).toBe('Initial title');

    fireEvent.change(titleField, { target: { value: 'Deploy now' } });

    expect(onUpdateClip).toHaveBeenCalledWith(
      'clip-prim-1',
      expect.objectContaining({
        payload: expect.objectContaining({
          primitive: expect.objectContaining({
            vars: expect.objectContaining({ title: 'Deploy now' }),
          }),
        }),
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Reset/i }));
    expect(onUpdateClip).toHaveBeenLastCalledWith(
      'clip-prim-1',
      expect.objectContaining({
        payload: expect.objectContaining({
          primitive: expect.objectContaining({
            vars: expect.objectContaining({ title: 'Key action' }),
          }),
        }),
      }),
    );
  });

  it('updates a selected Trace placement only after pinning the new source revision', async () => {
    const snapshot = createTraceProgramSnapshot(
      createBlankTraceProject('Source diagram', { id: 'trace-source' }),
      3,
    );
    const clip: TimelineClip = {
      id: 'trace-clip',
      trackId: 'trace-track',
      itemType: 'primitive',
      name: 'Source diagram · Trace',
      startMs: 0,
      durationMs: snapshot.project.durationMs,
      sourceStartMs: 0,
      sourceDurationMs: snapshot.project.durationMs,
      payload: {
        primitive: {
          primitiveId: 'qeda.trace/project',
          primitiveVersion: '1.0.0',
          vars: {},
          traceProgram: {
            programId: snapshot.id,
            programVersion: snapshot.version,
          },
        },
      },
    };
    const track: TimelineTrack = {
      id: 'trace-track',
      type: 'overlays',
      name: 'Trace programs',
      locked: false,
      visible: true,
      clips: [clip],
    };
    const updatedProject = createBlankTraceProject('Source diagram updated', {
      id: 'trace-source',
    });
    const invoke = jest.fn(async () => ({
      project: updatedProject,
      path: '/trace/trace-source',
      revision: 4,
      bundledMediaCount: 0,
      unresolvedMedia: [],
    }));
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: { ipc: { invoke } },
    });
    const onUpdateClip = jest.fn();
    const onUpdateTracePrograms = jest.fn(async () => undefined);

    render(
      <ClipPropertiesSection
        track={track}
        clip={clip}
        onUpdateClip={onUpdateClip}
        onDeleteClip={jest.fn()}
        onDeselectClip={jest.fn()}
        tracePrograms={[snapshot]}
        onUpdateTracePrograms={onUpdateTracePrograms}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Update from source' }));

    await waitFor(() => expect(onUpdateClip).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith('trace:package-for-showcase', {
      projectId: 'trace-source',
    });
    expect(onUpdateTracePrograms).toHaveBeenCalledWith([
      snapshot,
      expect.objectContaining({
        id: 'trace:trace-source',
        version: 'r4',
        sourceRevision: 4,
        project: expect.objectContaining({ name: 'Source diagram updated' }),
      }),
    ]);
    expect(onUpdateClip).toHaveBeenCalledWith(
      'trace-clip',
      expect.objectContaining({
        payload: expect.objectContaining({
          primitive: expect.objectContaining({
            traceProgram: {
              programId: 'trace:trace-source',
              programVersion: 'r4',
            },
          }),
        }),
      }),
    );
  });

  it('forks a pinned Trace package into a new editable Trace project', async () => {
    const snapshot = createTraceProgramSnapshot(
      createBlankTraceProject('Source diagram', { id: 'trace-source' }),
      3,
    );
    const clip: TimelineClip = {
      id: 'trace-clip',
      trackId: 'trace-track',
      itemType: 'primitive',
      name: 'Source diagram · Trace',
      startMs: 0,
      durationMs: snapshot.project.durationMs,
      sourceStartMs: 0,
      sourceDurationMs: snapshot.project.durationMs,
      payload: {
        primitive: {
          primitiveId: 'qeda.trace/project',
          primitiveVersion: '1.0.0',
          vars: {},
          traceProgram: {
            programId: snapshot.id,
            programVersion: snapshot.version,
          },
        },
      },
    };
    const track: TimelineTrack = {
      id: 'trace-track',
      type: 'overlays',
      name: 'Trace programs',
      locked: false,
      visible: true,
      clips: [clip],
    };
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'trace:create-project') {
        return { projectId: 'trace-fork', path: '/trace/trace-fork' };
      }
      return { revision: 1, savedAt: '2026-12-12T00:00:00.000Z' };
    });
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: { ipc: { invoke } },
    });
    const onUpdateClip = jest.fn();
    const onUpdateTracePrograms = jest.fn(async () => undefined);

    render(
      <ClipPropertiesSection
        track={track}
        clip={clip}
        onUpdateClip={onUpdateClip}
        onDeleteClip={jest.fn()}
        onDeselectClip={jest.fn()}
        tracePrograms={[snapshot]}
        onUpdateTracePrograms={onUpdateTracePrograms}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Fork' }));

    await waitFor(() => expect(onUpdateClip).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenNthCalledWith(
      1,
      'trace:create-project',
      expect.objectContaining({
        name: 'Source diagram (Showcase fork)',
        width: snapshot.project.width,
        height: snapshot.project.height,
      }),
    );
    expect(invoke).toHaveBeenNthCalledWith(
      2,
      'trace:save-project',
      expect.objectContaining({
        projectId: 'trace-fork',
        expectedRevision: 0,
        project: expect.objectContaining({
          id: 'trace-fork',
          name: 'Source diagram (Showcase fork)',
        }),
      }),
    );
    expect(onUpdateTracePrograms).toHaveBeenCalledWith([
      snapshot,
      expect.objectContaining({
        id: 'trace:trace-fork',
        sourceProjectId: 'trace-fork',
        version: 'r1',
      }),
    ]);
    expect(onUpdateClip).toHaveBeenCalledWith(
      'trace-clip',
      expect.objectContaining({
        payload: expect.objectContaining({
          primitive: expect.objectContaining({
            traceProgram: {
              programId: 'trace:trace-fork',
              programVersion: 'r1',
            },
          }),
        }),
      }),
    );
  });

  it('updates a pinned Motion program from its latest source revision', async () => {
    const snapshot = createMotionProgramSnapshot(
      createBlankMotionDocument({
        id: 'motion-source',
        name: 'Source motion',
        duration: 3,
        fps: 30,
      }),
      3,
    );
    const clip: TimelineClip = {
      id: 'motion-clip',
      trackId: 'motion-track',
      itemType: 'primitive',
      name: 'Source motion · Motion',
      startMs: 0,
      durationMs: 3000,
      sourceStartMs: 0,
      sourceDurationMs: 3000,
      payload: {
        primitive: {
          primitiveId: MOTION_PROGRAM_PRIMITIVE_ID,
          primitiveVersion: MOTION_PROGRAM_PRIMITIVE_VERSION,
          vars: {},
          motionProgram: {
            programId: snapshot.id,
            programVersion: snapshot.version,
          },
        },
      },
    };
    const track: TimelineTrack = {
      id: 'motion-track',
      type: 'overlays',
      name: 'Motion programs',
      locked: false,
      visible: true,
      clips: [clip],
    };
    const updatedDocument = createBlankMotionDocument({
      id: 'motion-source',
      name: 'Source motion updated',
      duration: 3,
      fps: 30,
    });
    const invoke = jest.fn(async () => ({
      document: updatedDocument,
      revision: 4,
      storageId: 'scm_new',
      bundledAssetCount: 0,
      unresolvedAssets: [],
    }));
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: { ipc: { invoke } },
    });
    const onUpdateClip = jest.fn();
    const onUpdateMotionPrograms = jest.fn(async () => undefined);

    render(
      <ClipPropertiesSection
        track={track}
        clip={clip}
        onUpdateClip={onUpdateClip}
        onDeleteClip={jest.fn()}
        onDeselectClip={jest.fn()}
        motionPrograms={[snapshot]}
        onUpdateMotionPrograms={onUpdateMotionPrograms}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Update from source' }));

    await waitFor(() => expect(onUpdateClip).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith('motion:package-for-showcase', {
      projectId: 'motion-source',
    });
    expect(onUpdateMotionPrograms).toHaveBeenCalledWith([
      snapshot,
      expect.objectContaining({
        id: 'motion:motion-source',
        version: 'r4',
        sourceProjectId: 'motion-source',
        sourceRevision: 4,
        document: expect.objectContaining({
          meta: expect.objectContaining({ name: 'Source motion updated' }),
        }),
      }),
    ]);
    expect(onUpdateClip).toHaveBeenCalledWith(
      'motion-clip',
      expect.objectContaining({
        payload: expect.objectContaining({
          primitive: expect.objectContaining({
            motionProgram: {
              programId: 'motion:motion-source',
              programVersion: 'r4',
            },
          }),
        }),
      }),
    );
  });

  it('forks a pinned Motion program into a new editable Motion project', async () => {
    const snapshot = createMotionProgramSnapshot(
      createBlankMotionDocument({
        id: 'motion-source',
        name: 'Source motion',
        duration: 3,
        fps: 30,
      }),
      3,
    );
    const clip: TimelineClip = {
      id: 'motion-clip',
      trackId: 'motion-track',
      itemType: 'primitive',
      name: 'Source motion · Motion',
      startMs: 0,
      durationMs: 3000,
      sourceStartMs: 0,
      sourceDurationMs: 3000,
      payload: {
        primitive: {
          primitiveId: MOTION_PROGRAM_PRIMITIVE_ID,
          primitiveVersion: MOTION_PROGRAM_PRIMITIVE_VERSION,
          vars: {},
          motionProgram: {
            programId: snapshot.id,
            programVersion: snapshot.version,
          },
        },
      },
    };
    const track: TimelineTrack = {
      id: 'motion-track',
      type: 'overlays',
      name: 'Motion programs',
      locked: false,
      visible: true,
      clips: [clip],
    };
    const forkedDocument = createBlankMotionDocument({
      id: 'prj_fork',
      name: 'Source motion (Showcase fork)',
      duration: 3,
      fps: 30,
    });
    const invoke = jest.fn(async (channel: string) => {
      expect(channel).toBe('motion:fork-showcase-program');
      return {
        projectId: 'prj_fork',
        path: '/motion/projects/prj_fork',
        document: forkedDocument,
        revision: 1,
      };
    });
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: { ipc: { invoke } },
    });
    const onUpdateClip = jest.fn();
    const onUpdateMotionPrograms = jest.fn(async () => undefined);

    render(
      <ClipPropertiesSection
        track={track}
        clip={clip}
        onUpdateClip={onUpdateClip}
        onDeleteClip={jest.fn()}
        onDeselectClip={jest.fn()}
        motionPrograms={[snapshot]}
        onUpdateMotionPrograms={onUpdateMotionPrograms}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Fork' }));

    await waitFor(() => expect(onUpdateClip).toHaveBeenCalledTimes(1));
    expect(invoke).toHaveBeenCalledWith('motion:fork-showcase-program', {
      document: snapshot.document,
      name: 'Source motion (Showcase fork)',
    });
    expect(onUpdateMotionPrograms).toHaveBeenCalledWith([
      snapshot,
      expect.objectContaining({
        id: 'motion:prj_fork',
        sourceProjectId: 'prj_fork',
        version: 'r1',
      }),
    ]);
    expect(onUpdateClip).toHaveBeenCalledWith(
      'motion-clip',
      expect.objectContaining({
        payload: expect.objectContaining({
          primitive: expect.objectContaining({
            motionProgram: {
              programId: 'motion:prj_fork',
              programVersion: 'r1',
            },
          }),
        }),
      }),
    );
  });
});
