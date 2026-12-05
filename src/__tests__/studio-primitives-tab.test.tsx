/**
 * __tests__/studio-primitives-tab.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * UI tests for the primitive shelf.
 *
 * The domain tests cover materialisation; these pin the parts only the UI can
 * get wrong: the playhead anchor, a recipe's relative timing, one undo entry per
 * inserted primitive, rollback when insertion is refused, and that a recipe card
 * is not draggable (which would bypass the variable editor).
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
import { getPrimitiveRegistry } from '../lib/studio/primitives/registry';
import { timelineStore } from '../hooks/use-timeline-store';
import type { AddClipHandler } from '../components/studio/content/items/ContentCardItem';
import type { PrimitiveSelectionContext } from '../lib/studio/primitives/registry';
import type { StudioTake } from '../lib/studio/types';
import type { RecordingSuggestion } from '../lib/studio/primitives/suggest';

jest.setTimeout(30000);

const registry = getPrimitiveRegistry();

function renderTab(
  onAddClip: AddClipHandler = jest.fn(async () => true),
  selectionContext?: PrimitiveSelectionContext,
  activeTake?: StudioTake | null,
  onApplySuggestion?: (suggestion: RecordingSuggestion) => Promise<boolean>,
  onAutoCompose?: (intent?: string) => Promise<{
    count: number;
    suggestionIds: string[];
  }>,
) {
  render(
    <TooltipProvider>
      <StudioPrimitivesTab
        onAddClip={onAddClip}
        registry={registry}
        selectionContext={selectionContext}
        activeTake={activeTake}
        onApplySuggestion={onApplySuggestion}
        onAutoCompose={onAutoCompose}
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

const openCard = (title: string) =>
  fireEvent.click(
    within(cardFor(title)).getByRole('button', {
      name: /add to timeline at playhead/i,
    }),
  );

const submitDialog = async () =>
  fireEvent.click(await screen.findByRole('button', { name: /^Insert$/ }));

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
});

describe('StudioPrimitivesTab', () => {
  it('shows recording suggestions and accepts or auto-composes them', async () => {
    const take = {
      id: 'take-composer',
      durationMs: 12000,
      styling: { aspectRatio: '16:9' },
      captions: [],
      zooms: [],
      cuts: [],
      effects: [],
      overlays: [],
      tracks: [],
      mediaAssets: [],
      mouseEventsPath: null,
    } as unknown as StudioTake;
    const applySuggestion = jest.fn(async () => true);
    const autoCompose = jest.fn(async () => ({ count: 3, suggestionIds: [] }));
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: {
        ipc: {
          invoke: jest.fn(async (channel: string) =>
            channel === 'studio:get-mouse-events'
              ? [
                  {
                    type: 'click',
                    t: 2500,
                    x: 320,
                    y: 180,
                  },
                ]
              : [],
          ),
        },
      },
    });

    renderTab(jest.fn(async () => true), undefined, take, applySuggestion, autoCompose);

    expect(await screen.findByText('Compose this take')).toBeInTheDocument();
    expect((await screen.findAllByRole('button', { name: 'Accept' })).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Composer intent'), {
      target: { value: 'highlight clicks' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Auto compose/i }));
    await waitFor(() => expect(autoCompose).toHaveBeenCalledWith('highlight clicks'));

    fireEvent.click(screen.getAllByRole('button', { name: 'Accept' })[0]);
    await waitFor(() => expect(applySuggestion).toHaveBeenCalledTimes(1));
  }, 30000);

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

    expect(card).toHaveAttribute('draggable', 'false');

    const setData = jest.fn();
    fireEvent.dragStart(card, { dataTransfer: { setData, effectAllowed: '' } });
    expect(setData).not.toHaveBeenCalled();
  });

  it('shows a recommended strip when recording selection context is provided', () => {
    renderTab(undefined, {
      aspectRatio: '16:9',
      durationMs: 12000,
      hasRecording: true,
      hasAudio: true,
      intent: 'click highlight',
    });

    expect(
      screen.getByLabelText('Recommended for this recording'),
    ).toBeInTheDocument();
  });
});
