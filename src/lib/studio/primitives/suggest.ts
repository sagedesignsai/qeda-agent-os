/**
 * lib/studio/primitives/suggest.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Recording-aware composer: turns `RecordingSignals` + `PrimitiveRegistry`
 * into ranked, parameterised `RecordingSuggestion[]` and applies them cleanly.
 *
 * Unlike generic preset browsing, every suggestion here carries capture-derived
 * coordinates, regions, copy and timing so accepting a suggestion inserts an
 * editable primitive at the exact moment it belongs.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { nanoid } from 'nanoid';
import { insertPrimitive } from '../editing/primitives';
import { materializePrimitive } from './materialize';
import type { StudioTake } from '../types';
import { getPrimitiveRegistry, type PrimitiveRegistry } from './registry';
import type { RecordingSignals } from './signals';

export type RecordingSignalType =
  | 'click'
  | 'scroll'
  | 'chapter'
  | 'idle'
  | 'overview';

export interface RecordingSuggestion {
  id: string;
  primitiveId: string;
  title: string;
  category: string;
  kind: 'recipe' | 'native' | 'code' | 'template' | 'cut';
  startMs: number;
  durationMs: number;
  vars: Record<string, unknown>;
  score: number;
  reason: string;
  signalType: RecordingSignalType;
  /** Present when the suggestion proposes trimming a dead-air / idle gap. */
  proposedCut?: {
    startMs: number;
    endMs: number;
    reason: 'silence' | 'idle';
  };
}

export interface SuggestOptions {
  intent?: string;
  limit?: number;
}

export interface ApplySuggestionResult {
  take: StudioTake;
  clipIds: string[];
  cutAdded?: boolean;
  error?: string;
}

function intentScoreBoost(
  intent: string | undefined,
  haystack: string,
): number {
  if (!intent) return 0;
  const words = intent
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);
  if (words.length === 0) return 0;
  const lower = haystack.toLowerCase();
  let hits = 0;
  for (const word of words) {
    if (lower.includes(word)) hits += 1;
  }
  return hits * 2;
}

function pct(norm: number): number {
  return Math.max(0, Math.min(100, Math.round(norm * 100)));
}

function suggestionLanes(
  suggestion: RecordingSuggestion,
  registry: PrimitiveRegistry,
): Set<string> {
  if (suggestion.kind === 'cut') return new Set(['cut']);
  const manifest = registry.get(suggestion.primitiveId);
  if (!manifest) return new Set([`primitive:${suggestion.primitiveId}`]);
  if (manifest.kind === 'native' || manifest.kind === 'code') {
    return new Set([manifest.layer ?? 'overlay']);
  }
  const result = materializePrimitive(manifest, suggestion.vars);
  if (!result.success) return new Set([`primitive:${suggestion.primitiveId}`]);
  return new Set(result.primitive.items.map((item) => item.trackType));
}

export function suggestForTake(
  signals: RecordingSignals,
  options: SuggestOptions = {},
  registry: PrimitiveRegistry = getPrimitiveRegistry(),
): RecordingSuggestion[] {
  const limit = options.limit ?? 10;
  const suggestions: RecordingSuggestion[] = [];

  const pushIfRegistered = (
    item: Omit<RecordingSuggestion, 'title' | 'category' | 'kind'> & {
      fallbackTitle?: string;
    },
  ) => {
    const manifest = registry.get(item.primitiveId);
    if (!manifest) return;
    const boost = intentScoreBoost(
      options.intent,
      `${manifest.title} ${manifest.description} ${manifest.tags.join(' ')} ${manifest.useWhen}`,
    );
    suggestions.push({
      id: item.id,
      primitiveId: manifest.id,
      title: manifest.title,
      category: manifest.category,
      kind: manifest.kind,
      startMs: Math.max(0, Math.round(item.startMs)),
      durationMs: Math.max(100, Math.round(item.durationMs)),
      vars: item.vars,
      score: item.score + boost,
      reason: item.reason,
      signalType: item.signalType,
    });
  };

  // 1. Click-driven suggestions (ripple, zoom-to-click, focus dim, anchored callout)
  let lastZoomMs = -5000;
  let lastRippleMs = -2000;
  const sortedClicks = [...signals.clicks].sort(
    (a, b) => b.clickCount - a.clickCount || a.startMs - b.startMs,
  );

  for (const click of sortedClicks.slice(0, 4)) {
    const tx = pct(click.targetX);
    const ty = pct(click.targetY);

    if (Math.abs(click.startMs - lastRippleMs) >= 1200) {
      lastRippleMs = click.startMs;
      pushIfRegistered({
        id: `sug-ripple-${click.id}`,
        primitiveId: 'qeda.core/native-click-ripple',
        startMs: Math.max(0, click.startMs - 80),
        durationMs: 1200,
        vars: { targetX: tx, targetY: ty },
        score: 8 + Math.min(3, click.clickCount),
        reason: `Click cluster at ${(click.startMs / 1000).toFixed(1)}s (${tx}%, ${ty}%)`,
        signalType: 'click',
      });
    }

    if (Math.abs(click.startMs - lastZoomMs) >= 2400) {
      lastZoomMs = click.startMs;
      pushIfRegistered({
        id: `sug-zoom-${click.id}`,
        primitiveId: 'qeda.core/zoom-focus-15',
        startMs: Math.max(0, click.startMs - 250),
        durationMs: 2200,
        vars: { targetX: tx, targetY: ty, durationMs: 2200 },
        score: 9 + Math.min(3, click.clickCount),
        reason: `Zoom to interaction at ${(click.startMs / 1000).toFixed(1)}s`,
        signalType: 'click',
      });
    }
  }

  const heroClick = sortedClicks[0];
  if (heroClick) {
    pushIfRegistered({
      id: `sug-focus-${heroClick.id}`,
      primitiveId: 'qeda.core/native-focus-dim',
      startMs: Math.max(0, heroClick.startMs - 200),
      durationMs: 2800,
      vars: { region: heroClick.region, durationMs: 2800 },
      score: 7,
      reason: `Isolate active UI area around ${(heroClick.startMs / 1000).toFixed(1)}s`,
      signalType: 'click',
    });

    pushIfRegistered({
      id: `sug-callout-${heroClick.id}`,
      primitiveId: 'qeda.core/native-anchored-callout',
      startMs: Math.max(0, heroClick.startMs),
      durationMs: 3200,
      vars: {
        anchorRect: heroClick.region,
        side: heroClick.targetX > 0.55 ? 'left' : 'right',
        title: 'Key action',
        body: 'Triggered during recording.',
        durationMs: 3200,
      },
      score: 7,
      reason: `Anchor callout to primary interaction at ${(heroClick.startMs / 1000).toFixed(1)}s`,
      signalType: 'click',
    });
  }

  // 2. Transcript chapters & step counter
  for (const chapter of signals.chapters.slice(0, 3)) {
    if (chapter.source === 'opener') {
      pushIfRegistered({
        id: `sug-lower-third-${chapter.id}`,
        primitiveId: 'qeda.core/lower-third',
        startMs: chapter.startMs,
        durationMs: 3500,
        vars: {
          headline: chapter.title,
          subline: 'Product walkthrough',
          durationMs: 3500,
        },
        score: 6,
        reason: 'Opening narration beat identified from transcript',
        signalType: 'chapter',
      });
    } else {
      pushIfRegistered({
        id: `sug-chapter-${chapter.id}`,
        primitiveId: 'qeda.core/chapter-card',
        startMs: chapter.startMs,
        durationMs: 2400,
        vars: {
          kicker: chapter.kicker,
          title: chapter.title,
          durationMs: 2400,
        },
        score: 7,
        reason: `Topic transition (${chapter.source}) at ${(chapter.startMs / 1000).toFixed(1)}s`,
        signalType: 'chapter',
      });
    }
  }

  if (signals.stepLines.length >= 2) {
    pushIfRegistered({
      id: 'sug-steps-sequence',
      primitiveId: 'qeda.core/native-step-counter',
      startMs: 500,
      durationMs: Math.min(8000, Math.max(3000, signals.durationMs - 500)),
      vars: {
        steps: signals.stepLines,
        durationMs: Math.min(8000, Math.max(3000, signals.durationMs - 500)),
      },
      score: 8,
      reason: `Detected ${signals.stepLines.length} sequential step cues in transcript`,
      signalType: 'chapter',
    });
  }

  // 3. Scroll / long-demo HUD & CTA close
  if (signals.scrolls.length > 0 || signals.durationMs >= 8000) {
    const railDuration = Math.min(600_000, Math.max(2000, signals.durationMs));
    pushIfRegistered({
      id: 'sug-progress-rail',
      primitiveId: 'qeda.core/native-progress-rail',
      startMs: 0,
      durationMs: railDuration,
      vars: { label: 'Walkthrough', durationMs: railDuration },
      score: signals.scrolls.length > 0 ? 6 : 4,
      reason:
        signals.scrolls.length > 0
          ? 'Scroll flow benefits from a persistent progress rail'
          : 'Longer demo benefits from a timeline progress indicator',
      signalType: signals.scrolls.length > 0 ? 'scroll' : 'overview',
    });
  }

  if (signals.durationMs >= 6000) {
    const ctaDuration = 3000;
    pushIfRegistered({
      id: 'sug-cta-close',
      primitiveId: 'qeda.core/cta-close',
      startMs: Math.max(0, signals.durationMs - ctaDuration),
      durationMs: ctaDuration,
      vars: { durationMs: ctaDuration },
      score: 5,
      reason: 'Closing call-to-action beat for the end of the demo',
      signalType: 'overview',
    });
  }

  // 4. Dead-air / idle gap trim proposals
  for (const gap of signals.idleGaps.slice(0, 2)) {
    suggestions.push({
      id: `sug-cut-${gap.id}`,
      primitiveId: 'qeda.core/dead-air-trim',
      title: 'Trim Idle Gap',
      category: 'motion',
      kind: 'cut',
      startMs: gap.startMs,
      durationMs: gap.durationMs,
      vars: { startMs: gap.startMs, endMs: gap.endMs, reason: gap.reason },
      score: 7 + intentScoreBoost(options.intent, 'trim cut silence idle gap dead air'),
      reason: `${(gap.durationMs / 1000).toFixed(1)}s ${gap.reason} gap from ${(gap.startMs / 1000).toFixed(1)}s to ${(gap.endMs / 1000).toFixed(1)}s`,
      signalType: 'idle',
      proposedCut: {
        startMs: gap.startMs,
        endMs: gap.endMs,
        reason: gap.reason,
      },
    });
  }

  // 5. Registry fallback ranking when few capture signals exist
  if (suggestions.length < limit) {
    const existingIds = new Set(suggestions.map((s) => s.primitiveId));
    const fallbackRecs = registry.suggest(
      {
        aspectRatio: signals.aspectRatio,
        durationMs: signals.durationMs,
        hasRecording: signals.hasRecording,
        hasAudio: signals.hasAudio,
        transcript: signals.transcript,
        intent: options.intent,
      },
      limit,
    );

    for (const rec of fallbackRecs) {
      const m = rec.entry.manifest;
      if (existingIds.has(m.id)) continue;
      suggestions.push({
        id: `sug-reg-${m.id}`,
        primitiveId: m.id,
        title: m.title,
        category: m.category,
        kind: m.kind,
        startMs: 0,
        durationMs: m.durationMs,
        vars: {},
        score: rec.score,
        reason: rec.reasons.join(', ') || m.useWhen,
        signalType: 'overview',
      });
    }
  }

  return suggestions
    .sort((a, b) => b.score - a.score || a.startMs - b.startMs)
    .slice(0, limit);
}

export function applyRecordingSuggestion(
  take: StudioTake,
  suggestion: Pick<
    RecordingSuggestion,
    'primitiveId' | 'startMs' | 'vars' | 'proposedCut'
  >,
  registry: PrimitiveRegistry = getPrimitiveRegistry(),
): ApplySuggestionResult {
  if (suggestion.proposedCut) {
    const { startMs, endMs, reason } = suggestion.proposedCut;
    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      !(endMs > startMs) ||
      startMs < 0
    ) {
      return { take, clipIds: [], error: 'Invalid cut range' };
    }
    const takeDurationMs = Math.max(
      take.durationMs || 0,
      ...(take.tracks ?? []).flatMap((track) =>
        track.clips.map((clip) => clip.startMs + clip.durationMs),
      ),
      0,
    );
    if (takeDurationMs > 0 && endMs > takeDurationMs) {
      return { take, clipIds: [], error: 'Cut range extends beyond the take duration' };
    }
    if (
      (take.cuts ?? []).some(
        (cut) => startMs < cut.endMs && endMs > cut.startMs,
      )
    ) {
      return { take, clipIds: [], error: 'Cut range overlaps an existing cut' };
    }
    const nextTake: StudioTake = {
      ...take,
      cuts: [
        ...(take.cuts ?? []),
        {
          id: `cut-${nanoid(8)}`,
          startMs,
          endMs,
          reason,
        },
      ],
    };
    return { take: nextTake, clipIds: [], cutAdded: true };
  }

  const inserted = insertPrimitive(
    take,
    {
      primitiveId: suggestion.primitiveId,
      startMs: suggestion.startMs,
      vars: suggestion.vars,
    },
    registry,
  );

  if (!inserted.primitive || !inserted.clipIds) {
    return {
      take,
      clipIds: [],
      error: inserted.error ?? 'Failed to apply suggestion',
    };
  }

  return { take: inserted.take, clipIds: inserted.clipIds };
}

export function autoComposeTake(
  take: StudioTake,
  signals: RecordingSignals,
  options: { maxItems?: number; intent?: string; includeCuts?: boolean } = {},
  registry: PrimitiveRegistry = getPrimitiveRegistry(),
): {
  take: StudioTake;
  applied: RecordingSuggestion[];
  clipIds: string[];
} {
  const maxItems = options.maxItems ?? 5;
  const ranked = suggestForTake(
    signals,
    { intent: options.intent, limit: 16 },
    registry,
  );

  let current = take;
  const applied: RecordingSuggestion[] = [];
  const clipIds: string[] = [];
  const occupied: Array<{
    startMs: number;
    endMs: number;
    lanes: Set<string>;
  }> = [];

  for (const suggestion of ranked) {
    if (applied.length >= maxItems) break;
    if (suggestion.kind === 'cut' && !options.includeCuts) continue;
    const startMs = suggestion.proposedCut?.startMs ?? suggestion.startMs;
    const endMs = suggestion.proposedCut?.endMs ?? startMs + suggestion.durationMs;
    const lanes = suggestionLanes(suggestion, registry);
    if (
      occupied.some(
        (span) =>
          startMs < span.endMs &&
          endMs > span.startMs &&
          [...lanes].some((lane) => span.lanes.has(lane)),
      )
    ) {
      continue;
    }
    const res = applyRecordingSuggestion(current, suggestion, registry);
    if (res.error) continue;
    current = res.take;
    applied.push(suggestion);
    clipIds.push(...res.clipIds);
    occupied.push({ startMs, endMs, lanes });
  }

  return { take: current, applied, clipIds };
}
