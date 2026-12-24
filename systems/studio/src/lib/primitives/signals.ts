/**
 * lib/studio/primitives/signals.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure capture-signal extraction for a `StudioTake`.
 *
 * Turns raw capture telemetry (mouse events, transcript captions, probe dims,
 * tracks, media assets) into structured `RecordingSignals` that the primitive
 * composer uses to recommend and parameterise content from the recording.
 *
 * Pure & deterministic — no filesystem, no clocks, no network.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { MouseTrackerEvent, StudioCaption, StudioTake } from '../types';
import type { PrimitiveRect } from './manifest';

export interface ClickSignal {
  id: string;
  startMs: number;
  endMs: number;
  targetX: number;
  targetY: number;
  clickCount: number;
  /** Suggested focus/anchor bounding box in normalized [0..1] coordinates. */
  region: PrimitiveRect;
}

export interface ScrollSignal {
  id: string;
  startMs: number;
  endMs: number;
  eventCount: number;
  anchorX: number;
  anchorY: number;
}

export interface IdleGapSignal {
  id: string;
  startMs: number;
  endMs: number;
  durationMs: number;
  reason: 'idle' | 'silence';
}

export interface ChapterBeatSignal {
  id: string;
  startMs: number;
  title: string;
  kicker: string;
  source: 'pause' | 'cue' | 'opener';
}

export interface RecordingSignals {
  takeId: string;
  durationMs: number;
  aspectRatio: string;
  screenSize: { width: number; height: number };
  hasRecording: boolean;
  hasAudio: boolean;
  hasMouseTelemetry: boolean;
  hasTranscript: boolean;
  transcript: string;
  clicks: ClickSignal[];
  scrolls: ScrollSignal[];
  idleGaps: IdleGapSignal[];
  chapters: ChapterBeatSignal[];
  stepLines: string[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function resolveScreenSize(take: StudioTake): { width: number; height: number } {
  let probe = take.probe ?? null;
  if (!probe && take.probeJson) {
    try {
      probe = JSON.parse(take.probeJson);
    } catch {
      probe = null;
    }
  }
  const width = probe?.width;
  const height = probe?.height;
  if (
    typeof width === 'number' &&
    width > 0 &&
    typeof height === 'number' &&
    height > 0
  ) {
    return { width, height };
  }
  return { width: 1920, height: 1080 };
}

function regionAroundPoint(nx: number, ny: number): PrimitiveRect {
  const width = 0.28;
  const height = 0.22;
  return {
    x: Number(clamp(nx - width / 2, 0.04, 0.96 - width).toFixed(3)),
    y: Number(clamp(ny - height / 2, 0.04, 0.96 - height).toFixed(3)),
    width,
    height,
  };
}

function extractClickSignals(
  events: readonly MouseTrackerEvent[],
  screen: { width: number; height: number },
  durationMs: number,
): ClickSignal[] {
  const clickEvents = events
    .filter(
      (e) =>
        (e.type === 'click' || e.type === 'mousedown' || e.type === 'dblclick') &&
        e.t >= 0 &&
        (durationMs <= 0 || e.t <= durationMs),
    )
    .sort((a, b) => a.t - b.t);

  const clusters: ClickSignal[] = [];
  for (const ev of clickEvents) {
    const nx = clamp(ev.x / screen.width, 0.08, 0.92);
    const ny = clamp(ev.y / screen.height, 0.08, 0.92);
    const prev = clusters[clusters.length - 1];
    if (
      prev &&
      ev.t - prev.endMs <= 450 &&
      Math.hypot(nx - prev.targetX, ny - prev.targetY) <= 0.06
    ) {
      const total = prev.clickCount + 1;
      prev.targetX = Number(
        ((prev.targetX * prev.clickCount + nx) / total).toFixed(3),
      );
      prev.targetY = Number(
        ((prev.targetY * prev.clickCount + ny) / total).toFixed(3),
      );
      prev.endMs = ev.t;
      prev.clickCount = total;
      prev.region = regionAroundPoint(prev.targetX, prev.targetY);
      continue;
    }

    const roundedX = Number(nx.toFixed(3));
    const roundedY = Number(ny.toFixed(3));
    clusters.push({
      id: `click-${clusters.length + 1}`,
      startMs: Math.round(ev.t),
      endMs: Math.round(ev.t),
      targetX: roundedX,
      targetY: roundedY,
      clickCount: 1,
      region: regionAroundPoint(roundedX, roundedY),
    });
  }
  return clusters;
}

function extractScrollSignals(
  events: readonly MouseTrackerEvent[],
  screen: { width: number; height: number },
): ScrollSignal[] {
  const wheels = events
    .filter((e) => e.type === 'wheel' && e.t >= 0)
    .sort((a, b) => a.t - b.t);
  const bursts: ScrollSignal[] = [];
  for (const ev of wheels) {
    const nx = Number(clamp(ev.x / screen.width, 0.1, 0.9).toFixed(3));
    const ny = Number(clamp(ev.y / screen.height, 0.1, 0.9).toFixed(3));
    const prev = bursts[bursts.length - 1];
    if (prev && ev.t - prev.endMs <= 800) {
      prev.endMs = Math.round(ev.t);
      prev.eventCount += 1;
    } else {
      bursts.push({
        id: `scroll-${bursts.length + 1}`,
        startMs: Math.round(ev.t),
        endMs: Math.round(ev.t),
        eventCount: 1,
        anchorX: nx,
        anchorY: ny,
      });
    }
  }
  return bursts.filter((burst) => burst.eventCount >= 3);
}

function extractIdleGaps(
  events: readonly MouseTrackerEvent[],
  captions: readonly StudioCaption[],
  durationMs: number,
  minGapMs = 1800,
): IdleGapSignal[] {
  if (durationMs < minGapMs) return [];

  const intervals: Array<[number, number]> = [];
  for (const caption of captions) {
    if (caption.endMs > caption.startMs) {
      intervals.push([Math.max(0, caption.startMs), Math.min(durationMs, caption.endMs)]);
    }
  }
  for (const ev of events) {
    if (ev.t >= 0 && ev.t <= durationMs) {
      intervals.push([Math.max(0, ev.t - 250), Math.min(durationMs, ev.t + 250)]);
    }
  }

  if (intervals.length === 0) return [];
  intervals.sort((a, b) => a[0] - b[0]);

  const merged: Array<[number, number]> = [intervals[0]];
  for (let i = 1; i < intervals.length; i += 1) {
    const [s, e] = intervals[i];
    const last = merged[merged.length - 1];
    if (s <= last[1]) {
      last[1] = Math.max(last[1], e);
    } else {
      merged.push([s, e]);
    }
  }

  const gaps: IdleGapSignal[] = [];
  const hasSpeech = captions.length > 0;
  for (let i = 0; i < merged.length - 1; i += 1) {
    const gapStart = Math.round(merged[i][1]);
    const gapEnd = Math.round(merged[i + 1][0]);
    const span = gapEnd - gapStart;
    if (span >= minGapMs) {
      gaps.push({
        id: `idle-${gaps.length + 1}`,
        startMs: gapStart,
        endMs: gapEnd,
        durationMs: span,
        reason: hasSpeech ? 'silence' : 'idle',
      });
    }
  }

  return gaps;
}

const CHAPTER_CUE_RE = /\b(first|second|third|next|now|then|finally|step\s*\d+|before|after|result)\b/i;

function summarizeHeadline(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const words = cleaned.split(' ').slice(0, 6);
  const joined = words.join(' ');
  return joined.length > 44 ? `${joined.slice(0, 41)}...` : joined;
}

function extractChaptersAndSteps(
  captions: readonly StudioCaption[],
): { chapters: ChapterBeatSignal[]; stepLines: string[] } {
  if (captions.length === 0) return { chapters: [], stepLines: [] };

  const sorted = [...captions].sort((a, b) => a.startMs - b.startMs);
  const chapters: ChapterBeatSignal[] = [];
  const stepLines: string[] = [];

  for (let i = 0; i < sorted.length; i += 1) {
    const cap = sorted[i];
    const prev = sorted[i - 1];
    const text = cap.text.trim();
    if (!text) continue;

    const pauseBefore = prev ? cap.startMs - prev.endMs : 0;
    const hasCue = CHAPTER_CUE_RE.test(text);

    if (hasCue && stepLines.length < 5) {
      stepLines.push(summarizeHeadline(text));
    }

    if (i === 0) {
      chapters.push({
        id: `chapter-1`,
        startMs: Math.max(0, Math.round(cap.startMs)),
        kicker: 'Part 01',
        title: summarizeHeadline(text),
        source: 'opener',
      });
    } else if (pauseBefore >= 1200 || (hasCue && cap.startMs - chapters[chapters.length - 1].startMs >= 3500)) {
      chapters.push({
        id: `chapter-${chapters.length + 1}`,
        startMs: Math.round(cap.startMs),
        kicker: `Part ${String(chapters.length + 1).padStart(2, '0')}`,
        title: summarizeHeadline(text),
        source: pauseBefore >= 1200 ? 'pause' : 'cue',
      });
    }
  }

  return { chapters, stepLines };
}

export function extractRecordingSignals(
  take: StudioTake,
  mouseEvents: readonly MouseTrackerEvent[] = [],
): RecordingSignals {
  const clips = (take.tracks ?? []).flatMap((track) => track.clips);
  const assets = take.mediaAssets ?? [];
  const durationMs = Math.max(
    take.durationMs || 0,
    ...clips.map((c) => c.startMs + c.durationMs),
    0,
  );
  const screenSize = resolveScreenSize(take);
  const captions = take.captions ?? [];
  const transcript = captions
    .map((c) => c.text)
    .join(' ')
    .trim()
    .slice(0, 4000);

  const clicks = extractClickSignals(mouseEvents, screenSize, durationMs);
  const scrolls = extractScrollSignals(mouseEvents, screenSize);
  const idleGaps = extractIdleGaps(mouseEvents, captions, durationMs);
  const { chapters, stepLines } = extractChaptersAndSteps(captions);

  return {
    takeId: take.id,
    durationMs,
    aspectRatio: take.styling.aspectRatio,
    screenSize,
    hasRecording:
      assets.some((a) => a.kind === 'video') ||
      Boolean(take.videoPath) ||
      clips.some((c) => c.itemType === 'video'),
    hasAudio:
      assets.some((a) => a.kind === 'audio') ||
      Boolean(take.audioPath) ||
      clips.some((c) => c.itemType === 'audio'),
    hasMouseTelemetry: mouseEvents.length > 0,
    hasTranscript: transcript.length > 0,
    transcript,
    clicks,
    scrolls,
    idleGaps,
    chapters,
    stepLines,
  };
}
