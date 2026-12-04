/**
 * __tests__/studio-primitives-suggest.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Phase 5 tests for the recording-aware composer:
 *   - Signal extraction (clicks, scrolls, idle gaps, chapters, step cues)
 *   - Ranked suggestions with capture-derived coordinates & copy
 *   - Applying suggestions & auto-composing a recorded take
 *   - Agent tools: analyzeTakeSignals, suggestPrimitivesForTake, applyPrimitiveSuggestion
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { extractRecordingSignals } from '@/lib/studio/primitives/signals';
import {
  applyRecordingSuggestion,
  autoComposeTake,
  suggestForTake,
} from '@/lib/studio/primitives/suggest';
import { createStudioPrimitiveTools } from '@/main/tools/studio-primitives';
import {
  DEFAULT_STUDIO_STYLING,
  type MouseTrackerEvent,
  type StudioTake,
} from '@/lib/studio-types';

function fixtureTake(): StudioTake {
  return {
    id: 'take-demo',
    projectId: 'proj-1',
    title: 'Workspace Walkthrough',
    description: null,
    sourceType: 'screen',
    sourceName: 'Main Display',
    durationMs: 14_000,
    videoPath: '/tmp/recording.webm',
    audioPath: '/tmp/audio.wav',
    mouseEventsPath: null,
    cuts: [],
    zooms: [],
    captions: [
      {
        id: 'cap-1',
        startMs: 400,
        endMs: 2_600,
        text: 'First connect your workspace to start recording',
      },
      {
        id: 'cap-2',
        startMs: 5_200,
        endMs: 8_000,
        text: 'Next import your project settings and preview live',
      },
      {
        id: 'cap-3',
        startMs: 9_600,
        endMs: 12_200,
        text: 'Finally share the result with one click',
      },
    ],
    effects: [],
    overlays: [],
    styling: DEFAULT_STUDIO_STYLING,
    socialKit: null,
    probe: {
      durationMs: 14_000,
      width: 1440,
      height: 900,
      fps: 30,
      rotation: 0,
      hasAudio: true,
    },
    createdAt: 0,
    updatedAt: 0,
  };
}

function fixtureMouseEvents(): MouseTrackerEvent[] {
  return [
    { t: 1100, x: 720, y: 450, type: 'move' },
    // Click cluster 1 around (0.25, 0.4) -> (360, 360)
    { t: 1400, x: 360, y: 360, type: 'mousedown' },
    { t: 1440, x: 362, y: 361, type: 'click' },
    // Scroll burst around 6200..6600
    { t: 6200, x: 720, y: 500, type: 'wheel' },
    { t: 6350, x: 720, y: 500, type: 'wheel' },
    { t: 6500, x: 720, y: 500, type: 'wheel' },
    // Click cluster 2 around (0.8, 0.7) -> (1152, 630)
    { t: 9900, x: 1152, y: 630, type: 'click' },
  ];
}

describe('extractRecordingSignals', () => {
  it('normalizes clicks against probe dimensions, coalesces pairs, and finds gaps & chapters', () => {
    const signals = extractRecordingSignals(fixtureTake(), fixtureMouseEvents());

    expect(signals.screenSize).toEqual({ width: 1440, height: 900 });
    expect(signals.hasRecording).toBe(true);
    expect(signals.hasAudio).toBe(true);
    expect(signals.hasMouseTelemetry).toBe(true);
    expect(signals.hasTranscript).toBe(true);

    expect(signals.clicks).toHaveLength(2);
    expect(signals.clicks[0].targetX).toBeCloseTo(0.25, 1);
    expect(signals.clicks[0].targetY).toBeCloseTo(0.4, 1);
    expect(signals.clicks[0].clickCount).toBe(2);

    expect(signals.scrolls).toHaveLength(1);
    expect(signals.idleGaps).toHaveLength(1);
    expect(signals.idleGaps[0].startMs).toBe(2600);
    expect(signals.idleGaps[0].endMs).toBe(5200);
    expect(signals.idleGaps[0].reason).toBe('silence');

    expect(signals.chapters.length).toBeGreaterThanOrEqual(2);
    expect(signals.stepLines).toHaveLength(3);
  });
});

describe('suggestForTake & applyRecordingSuggestion', () => {
  it('produces ranked, parameterized suggestions from capture signals', () => {
    const take = fixtureTake();
    const signals = extractRecordingSignals(take, fixtureMouseEvents());
    const suggestions = suggestForTake(signals, { limit: 12 });

    expect(suggestions.length).toBeGreaterThanOrEqual(5);
    expect(suggestions.some((s) => s.primitiveId === 'qeda.core/native-click-ripple')).toBe(
      true,
    );
    expect(suggestions.some((s) => s.primitiveId === 'qeda.core/zoom-focus-15')).toBe(true);
    expect(suggestions.some((s) => s.primitiveId === 'qeda.core/native-step-counter')).toBe(
      true,
    );
    expect(suggestions.some((s) => s.kind === 'cut' && Boolean(s.proposedCut))).toBe(true);

    const ripple = suggestions.find(
      (s) => s.primitiveId === 'qeda.core/native-click-ripple',
    )!;
    expect(ripple.vars.targetX).toBe(25);
    expect(ripple.vars.targetY).toBe(40);
    expect(ripple.reason.length).toBeGreaterThan(0);
  });

  it('applies primitive and cut suggestions cleanly onto a take', () => {
    const take = fixtureTake();
    const signals = extractRecordingSignals(take, fixtureMouseEvents());
    const suggestions = suggestForTake(signals, { limit: 12 });

    const callout = suggestions.find(
      (s) => s.primitiveId === 'qeda.core/native-anchored-callout',
    )!;
    const applied = applyRecordingSuggestion(take, callout);
    expect(applied.error).toBeUndefined();
    expect(applied.clipIds).toHaveLength(1);

    const cut = suggestions.find((s) => s.kind === 'cut')!;
    const trimmed = applyRecordingSuggestion(applied.take, cut);
    expect(trimmed.cutAdded).toBe(true);
    expect(trimmed.take.cuts).toHaveLength(1);
    expect(trimmed.take.cuts[0].startMs).toBe(2600);
    expect(trimmed.take.cuts[0].endMs).toBe(5200);
  });

  it('autoComposeTake builds an editable multi-clip timeline from signals', () => {
    const take = fixtureTake();
    const signals = extractRecordingSignals(take, fixtureMouseEvents());
    const composed = autoComposeTake(take, signals, {
      maxItems: 4,
      includeCuts: true,
    });

    expect(composed.applied).toHaveLength(4);
    expect(composed.clipIds.length).toBeGreaterThanOrEqual(3);
  });
});

describe('recording-aware agent composer tools', () => {
  it('analyzes take signals, suggests parameterized primitives, and applies a suggestion', async () => {
    let take = fixtureTake();
    const tools = createStudioPrimitiveTools({
      resolveTake: () => take,
      persist: (next) => {
        take = next;
        return next;
      },
      notify: jest.fn(),
      loadMouseEvents: async () => fixtureMouseEvents(),
    });

    const analyzed = (await tools.analyzeTakeSignals.execute!(
      {} as never,
      {} as never,
    )) as { success: boolean; signals: ReturnType<typeof extractRecordingSignals> };
    expect(analyzed.success).toBe(true);
    expect(analyzed.signals.clicks).toHaveLength(2);
    expect(analyzed.signals.idleGaps).toHaveLength(1);

    const suggested = (await tools.suggestPrimitivesForTake.execute!(
      { intent: 'highlight clicks', limit: 6 } as never,
      {} as never,
    )) as {
      success: boolean;
      suggestions: Array<{
        primitiveId: string;
        startMs: number;
        vars: Record<string, unknown>;
      }>;
    };
    expect(suggested.success).toBe(true);
    expect(suggested.suggestions.length).toBeGreaterThan(0);

    const first = suggested.suggestions[0];
    const applied = (await tools.applyPrimitiveSuggestion.execute!(
      {
        primitiveId: first.primitiveId,
        startMs: first.startMs,
        vars: first.vars,
      } as never,
      {} as never,
    )) as { success: boolean; clipIds: string[] };
    expect(applied.success).toBe(true);
    expect(applied.clipIds.length).toBeGreaterThan(0);
  });
});
