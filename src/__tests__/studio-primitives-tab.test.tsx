/**
 * __tests__/studio-primitives-tab.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * UI tests for the primitive shelf.
 *
 * The domain tests cover materialisation; these pin the parts only the UI can
 * get wrong: the playhead anchor, a recipe's relative timing, one undo entry per
 * inserted primitive, rollback when insertion is refused, that a recipe card is
 * not draggable, and that recording panels stay out of the primitive shelf.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { TooltipProvider } from '../components/ui/tooltip';
import { StudioPrimitivesTab } from '../components/studio/content/tabs/StudioPrimitivesTab';
import { StudioProgramsTab } from '../components/studio/content/tabs/StudioProgramsTab';
import { getPrimitiveRegistry } from '../lib/studio/primitives/registry';
import { timelineStore } from '../hooks/use-timeline-store';
import type { AddClipHandler } from '../components/studio/content/items/ContentCardItem';
import { createBlankTraceProject } from '../lib/trace/defaults';
import { createTraceProgramSnapshot } from '../lib/studio/primitives/trace/render';
import { createBlankMotionDocument } from '../lib/motion/defaults';
import { motionProgramStorageId } from '../lib/motion/showcase-program';
import type { StudioTake } from '../lib/studio/types';

jest.setTimeout(30000);

const registry = getPrimitiveRegistry();
const originalElectronDescriptor = Object.getOwnPropertyDescriptor(
  window,
  'electron',
);

function renderTab(
  onAddClip: AddClipHandler = jest.fn(async () => true),
  options: {
    activeTake?: StudioTake | null;
    onUpdateTracePrograms?: jest.Mock;
    onUpdateMotionPrograms?: jest.Mock;
  } = {},
) {
  render(
    <TooltipProvider>
      <StudioPrimitivesTab
        onAddClip={onAddClip}
        registry={registry}
        activeTake={options.activeTake}
        onUpdateTracePrograms={
          options.onUpdateTracePrograms ?? jest.fn(async () => undefined)
        }
        onUpdateMotionPrograms={
          options.onUpdateMotionPrograms ?? jest.fn(async () => undefined)
        }
      />
    </TooltipProvider>,
  );
  return onAddClip as jest.Mock;
}

function renderProgramsTab(
  onAddClip: AddClipHandler = jest.fn(async () => true),
  options: {
    activeTake?: StudioTake | null;
    onUpdateTracePrograms?: jest.Mock;
    onUpdateMotionPrograms?: jest.Mock;
    onReplaceProgramPin?: jest.Mock;
  } = {},
) {
  render(
    <TooltipProvider>
      <StudioProgramsTab
        onAddClip={onAddClip}
        activeTake={options.activeTake}
        onUpdateTracePrograms={
          options.onUpdateTracePrograms ?? jest.fn(async () => undefined)
        }
        onUpdateMotionPrograms={
          options.onUpdateMotionPrograms ?? jest.fn(async () => undefined)
        }
        onReplaceProgramPin={options.onReplaceProgramPin}
      />
    </TooltipProvider>,
  );
  return onAddClip as jest.Mock;
}

function cardFor(title: string): HTMLElement {
  const label = screen.getByText(title);
  const card = label.closest('.group');
  if (!(card instanceof HTMLElement)) {
    throw new Error(`no primitive card titled "${title}"`);
  }
  return card;
}

const openCard = (title: string) => fireEvent.click(cardFor(title));

const submitDialog = async () =>
  fireEvent.click(
    await screen.findByRole('button', { name: /^Add to timeline$/ }),
  );

beforeAll(() => {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  }) as MediaQueryList);

  window.PointerEvent = window.MouseEvent as unknown as typeof PointerEvent;
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
  window.HTMLElement.prototype.hasPointerCapture = jest.fn(() => false);
  window.HTMLElement.prototype.releasePointerCapture = jest.fn();
  window.HTMLElement.prototype.setPointerCapture = jest.fn();
});

beforeEach(() => {
  timelineStore.setTracksAndDuration([], 10000);
  jest.clearAllMocks();
});

afterEach(() => {
  jest.restoreAllMocks();
  if (originalElectronDescriptor) {
    Object.defineProperty(window, 'electron', originalElectronDescriptor);
  } else {
    Reflect.deleteProperty(window, 'electron');
  }
});

describe('StudioPrimitivesTab', () => {
  it('omits recording composition and recommendation panels', () => {
    renderTab();

    expect(screen.queryByText('Compose this take')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Recommended for recording'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Reusable content with settings/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Recipes expand into editable clips/),
    ).not.toBeInTheDocument();
  });

  it('filters primitives by type from the inline filter popover', () => {
    renderTab();

    fireEvent.click(screen.getByRole('button', { name: 'Filter primitives' }));
    fireEvent.click(screen.getByRole('radio', { name: /Native/ }));

    expect(screen.getByText('Click Ripple')).toBeInTheDocument();
    expect(screen.queryByText('Step Counter')).not.toBeInTheDocument();
  });

  it('renders the shelf from the registry and filters it by search', () => {
    renderTab();

    expect(screen.getByText('Lower Third')).toBeInTheDocument();
    expect(screen.getByText('Step Counter')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search primitives'), {
      target: { value: 'lower' },
    });

    expect(screen.getByText('Lower Third')).toBeInTheDocument();
    expect(screen.queryByText('Step Counter')).not.toBeInTheDocument();
  });

  it('imports a Trace project as a pinned document snapshot at the playhead', async () => {
    const invoke = jest.fn(async (channel: string) =>
      channel === 'trace:list-projects'
        ? {
            projects: [
              {
                id: 'trace-project-1',
                name: 'Market infographic',
                durationMs: 4200,
                revision: 9,
                missing: false,
              },
            ],
          }
        : channel === 'motion:list-projects'
          ? { projects: [] }
          : {
              project: createBlankTraceProject('Market infographic', {
                id: 'trace-project-1',
                durationMs: 4200,
              }),
              revision: 9,
              bundledMediaCount: 0,
              unresolvedMedia: [],
            },
    );
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: { ipc: { invoke } },
    });
    timelineStore.seek(1500);
    const onUpdateTracePrograms = jest.fn(async () => undefined);
    const onAddClip = renderProgramsTab(
      jest.fn(async () => true),
      {
        activeTake: {
          id: 'showcase-take',
          tracePrograms: [],
        } as unknown as StudioTake,
        onUpdateTracePrograms,
      },
    );
    await waitFor(() => expect(invoke).toHaveBeenCalledWith(
      'trace:list-projects',
      { includeMissing: true },
    ));

    fireEvent.click(
      await screen.findByRole('button', { name: /Place in scene/i }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /Pin & place/i }),
    );

    await waitFor(() => expect(onAddClip).toHaveBeenCalledTimes(1));
    const [clip, startMs] = onAddClip.mock.calls[0];
    expect(startMs).toBe(1500);
    expect(clip.trackType).toBe('overlays');
    expect(clip.itemType).toBe('primitive');
    expect(invoke).toHaveBeenCalledWith('trace:package-for-showcase', {
      projectId: 'trace-project-1',
    });
    expect(onUpdateTracePrograms).toHaveBeenCalledWith([
      expect.objectContaining({
        id: 'trace:trace-project-1',
        version: 'r9',
        sourceProjectId: 'trace-project-1',
        sourceRevision: 9,
        project: expect.objectContaining({ name: 'Market infographic' }),
      }),
    ]);
    expect(clip.payload?.primitive?.traceProgram).toEqual({
      programId: 'trace:trace-project-1',
      programVersion: 'r9',
    });
  });

  it('shows source drift and retargets all placements through the library', async () => {
    const project = createBlankTraceProject('Market infographic', {
      id: 'trace-project-1',
      durationMs: 4200,
    });
    const pinned = createTraceProgramSnapshot(project, 1);
    const invoke = jest.fn(async (channel: string) =>
      channel === 'trace:list-projects'
        ? {
            projects: [
              {
                id: 'trace-project-1',
                name: 'Market infographic',
                durationMs: 4200,
                revision: 2,
                missing: false,
              },
            ],
          }
        : channel === 'motion:list-projects'
          ? { projects: [] }
          : {
              project,
              revision: 2,
              bundledMediaCount: 0,
              unresolvedMedia: [],
            },
    );
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: { ipc: { invoke } },
    });
    const onReplaceProgramPin = jest.fn(async () => null);
    renderProgramsTab(jest.fn(async () => true), {
      activeTake: {
        id: 'showcase-take',
        tracePrograms: [pinned],
        scenes: [
          {
            id: 'scene-a',
            name: 'Scene 1',
            durationMs: 4200,
            tracks: [
              {
                id: 'layer-overlays',
                name: 'Overlays',
                type: 'overlays',
                locked: false,
                visible: true,
                clips: [
                  {
                    id: 'clip-a',
                    trackId: 'layer-overlays',
                    itemType: 'primitive',
                    name: 'Pinned',
                    startMs: 0,
                    durationMs: 4200,
                    sourceInMs: 0,
                    payload: {
                      primitive: {
                        primitiveId: 'qeda.trace/project',
                        primitiveVersion: '1.0.0',
                        vars: {},
                        traceProgram: {
                          programId: pinned.id,
                          programVersion: pinned.version,
                        },
                      },
                    },
                  },
                ],
              },
            ],
          },
        ],
      } as unknown as StudioTake,
      onReplaceProgramPin,
    });

    expect(await screen.findByText('Update available')).toBeInTheDocument();
    expect(screen.getByText(/latest rev 2/i)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Update all placements/i }),
    );

    await waitFor(() =>
      expect(onReplaceProgramPin).toHaveBeenCalledWith(
        'trace',
        { programId: pinned.id, programVersion: pinned.version },
        expect.objectContaining({
          id: pinned.id,
          version: 'r2',
          sourceRevision: 2,
        }),
      ),
    );
  });

  it('removes an unused pinned snapshot from the library', async () => {
    const project = createBlankTraceProject('Unused program', {
      id: 'trace-project-unused',
      durationMs: 3000,
    });
    const pinned = createTraceProgramSnapshot(project, 1);
    const invoke = jest.fn(async (channel: string) =>
      channel === 'trace:list-projects'
        ? { projects: [] }
        : channel === 'motion:list-projects'
          ? { projects: [] }
          : {},
    );
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: { ipc: { invoke } },
    });
    const onUpdateTracePrograms = jest.fn(async () => undefined);
    renderProgramsTab(jest.fn(async () => true), {
      activeTake: {
        id: 'showcase-take',
        tracePrograms: [pinned],
        scenes: [{ id: 'scene-a', name: 'Scene 1', durationMs: 3000, tracks: [] }],
      } as unknown as StudioTake,
      onUpdateTracePrograms,
    });

    fireEvent.click(
      await screen.findByRole('button', { name: /Remove unused/i }),
    );

    await waitFor(() =>
      expect(onUpdateTracePrograms).toHaveBeenCalledWith([]),
    );
  });

  it('imports a Motion project as a pinned document snapshot at the playhead', async () => {
    const invoke = jest.fn(async (channel: string) => {
      if (channel === 'motion:list-projects') {
        return {
          projects: [
            {
              id: 'motion-project-1',
              name: 'Animated infographic',
              duration: 4.2,
              width: 1280,
              height: 720,
              fps: 30,
              revision: 5,
              missing: false,
            },
          ],
        };
      }
      if (channel === 'trace:list-projects') return { projects: [] };
      return {
        document: createBlankMotionDocument({
          id: 'motion-project-1',
          name: 'Animated infographic',
          duration: 4.2,
          fps: 30,
        }),
        revision: 5,
        storageId: motionProgramStorageId('motion-project-1', 5),
        bundledAssetCount: 0,
        unresolvedAssets: [],
      };
    });
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: { ipc: { invoke } },
    });
    timelineStore.seek(1500);
    const onUpdateMotionPrograms = jest.fn(async () => undefined);
    const onAddClip = renderProgramsTab(jest.fn(async () => true), {
      activeTake: {
        id: 'showcase-take',
        motionPrograms: [],
      } as unknown as StudioTake,
      onUpdateMotionPrograms,
    });
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('motion:list-projects', {
        includeMissing: true,
      }),
    );

    fireEvent.click(
      await screen.findByRole('button', { name: /Place in scene/i }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /Pin & place/i }),
    );

    await waitFor(() => expect(onAddClip).toHaveBeenCalledTimes(1));
    const [clip, startMs] = onAddClip.mock.calls[0];
    expect(startMs).toBe(1500);
    expect(clip.trackType).toBe('overlays');
    expect(clip.itemType).toBe('primitive');
    expect(clip.durationMs).toBe(4200);
    expect(invoke).toHaveBeenCalledWith('motion:package-for-showcase', {
      projectId: 'motion-project-1',
    });
    expect(onUpdateMotionPrograms).toHaveBeenCalledWith([
      expect.objectContaining({
        id: 'motion:motion-project-1',
        version: 'r5',
        sourceProjectId: 'motion-project-1',
        sourceRevision: 5,
        document: expect.objectContaining({
          meta: expect.objectContaining({
            id: motionProgramStorageId('motion-project-1', 5),
            name: 'Animated infographic',
          }),
        }),
      }),
    ]);
    expect(clip.payload?.primitive?.motionProgram).toEqual({
      programId: 'motion:motion-project-1',
      programVersion: 'r5',
    });
  });

  it('inserts at the playhead and keeps the recipe stagger', async () => {
    timelineStore.seek(2000);
    const begin = jest.spyOn(timelineStore, 'beginUndoTransaction');
    const end = jest.spyOn(timelineStore, 'endUndoTransaction');
    const onAddClip = renderTab();

    openCard('Step Counter');
    await submitDialog();

    await waitFor(() => expect(onAddClip).toHaveBeenCalledTimes(3));
    expect(onAddClip.mock.calls.map(([, startMs]) => startMs)).toEqual([
      2000, 2350, 2700,
    ]);
    // One primitive is one undo step.
    expect(begin).toHaveBeenCalledTimes(1);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('sends edited dialog variables through to insertion', async () => {
    const onAddClip = renderTab();

    openCard('Lower Third');
    fireEvent.change(await screen.findByLabelText('Headline'), {
      target: { value: 'Grace Hopper' },
    });
    await submitDialog();

    await waitFor(() => expect(onAddClip).toHaveBeenCalledTimes(3));
    const texts = onAddClip.mock.calls.map(
      ([clip]) => clip.payload?.text,
    );
    expect(texts).toContain('Grace Hopper');
  });

  it('rolls the partial recipe back when the timeline refuses a clip', async () => {
    const undo = jest.spyOn(timelineStore, 'undo');
    const onAddClip = renderTab(jest.fn().mockResolvedValueOnce(false));

    openCard('Step Counter');
    await submitDialog();

    await waitFor(() => expect(onAddClip).toHaveBeenCalledTimes(1));
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('inserts a native primitive as a single primitive clip with edited vars', async () => {
    timelineStore.seek(1500);
    const onAddClip = renderTab();

    openCard('Click Ripple');
    fireEvent.change(await screen.findByLabelText('Max radius (px)'), {
      target: { value: '72' },
    });
    await submitDialog();

    await waitFor(() => expect(onAddClip).toHaveBeenCalledTimes(1));
    const [clipPayload, startMs] = onAddClip.mock.calls[0];
    expect(startMs).toBe(1500);
    expect(clipPayload.itemType).toBe('primitive');
    expect(clipPayload.payload?.primitive?.primitiveId).toBe(
      'qeda.core/native-click-ripple',
    );
    expect(clipPayload.payload?.primitive?.vars.radius).toBe(72);
  });

  it('does not expose a drag payload for recipe cards', () => {
    renderTab();
    const card = cardFor('Lower Third');

    expect(card).not.toHaveAttribute('draggable', 'true');

    const setData = jest.fn();
    fireEvent.dragStart(card, { dataTransfer: { setData, effectAllowed: '' } });
    expect(setData).not.toHaveBeenCalled();
  });

});
