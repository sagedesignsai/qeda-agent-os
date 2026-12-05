/**
 * Editor timeline evaluation.
 *
 * This is the time-domain boundary between editable track data and renderers:
 * given a playhead position it resolves active items, their track, and their
 * clip-local/source times. Canvas preview and export can consume this same
 * result without reimplementing timeline visibility or timing rules.
 */

import type {
  TimelineClip,
  TimelineItemType,
  TimelineTrack,
  TrackType,
  StudioCompositionTransitionType,
} from '../types';
import { resolveTimelineItemType } from './item-type';
import { integratedSpeedAtMs } from '../keyframes';
import { trackPaintOrder } from './layers';

export interface EvaluatedTimelineClip {
  track: TimelineTrack;
  clip: TimelineClip;
  itemType: TimelineItemType;
  /** Time since the clip's timeline start. */
  localTimeMs: number;
  /** Source-media time after applying the clip playback speed (or speed keyframes). */
  sourceTimeMs: number;
  /** Visual state for a clip participating in a cut-centered transition. */
  transition?: {
    id: string;
    type: StudioCompositionTransitionType;
    role: 'outgoing' | 'incoming';
    progress: number;
  };
}

export interface EditorTimelineFrame {
  /** Video clips in paint order: bottom track first, top track last. */
  video: EvaluatedTimelineClip[];
  audio: EvaluatedTimelineClip[];
  effects: EvaluatedTimelineClip[];
  transitions: EvaluatedTimelineClip[];
  captions: EvaluatedTimelineClip[];
  overlays: EvaluatedTimelineClip[];
}

const TRACK_TYPES: TrackType[] = [
  'video',
  'audio',
  'effects',
  'transitions',
  'captions',
  'overlays',
];

function evaluateClip(
  track: TimelineTrack,
  clip: TimelineClip,
  timeMs: number,
): EvaluatedTimelineClip | null {
  const durationMs = Math.max(0, clip.durationMs);
  const startMs = clip.startMs;
  const endMs = startMs + durationMs;

  // Timeline ranges are half-open. At a cut point the outgoing clip has ended
  // and the incoming clip is active, avoiding a one-frame overlap at the edge.
  if (durationMs <= 0 || timeMs < startMs || timeMs >= endMs) return null;

  const localTimeMs = timeMs - startMs;
  // Speed keyframes (time remap) supersede the static speed; with none,
  // this is identical to the legacy `localTimeMs * sourceRate`.
  const sourceTimeMs = clip.sourceStartMs + integratedSpeedAtMs(clip, localTimeMs);

  return {
    track,
    clip,
    itemType: resolveTimelineItemType(track.type, clip.itemType, clip.payload),
    localTimeMs,
    sourceTimeMs,
  };
}

export function sourceRateForClip(clip: TimelineClip): number {
  if (clip.durationMs > 0 && clip.sourceDurationMs > 0) {
    return clip.sourceDurationMs / clip.durationMs;
  }
  const speed = clip.payload?.speed ?? 1;
  return Number.isFinite(speed) && speed > 0 ? speed : 1;
}

function evaluateTransitionParticipant(
  track: TimelineTrack,
  clip: TimelineClip,
  transitionClip: TimelineClip,
  role: 'outgoing' | 'incoming',
  timeMs: number,
): EvaluatedTimelineClip {
  const transitionDurationMs = Math.max(1, transitionClip.durationMs);
  // FIX: Clamp transitionLocalMs to transition duration to prevent overshoot
  const transitionLocalMs = Math.max(0, Math.min(transitionDurationMs, timeMs - transitionClip.startMs));
  const halfSpeedLocalMs = transitionLocalMs / 2;
  const sourceRate = sourceRateForClip(clip);
  const localTimeMs = role === 'outgoing'
    ? Math.min(clip.durationMs, clip.durationMs - transitionDurationMs / 2 + halfSpeedLocalMs)
    : Math.min(clip.durationMs, halfSpeedLocalMs);
  const sourceStartMs = role === 'outgoing'
    ? clip.sourceStartMs + Math.max(0, clip.sourceDurationMs - transitionDurationMs * sourceRate / 2)
    : clip.sourceStartMs;

  return {
    track,
    clip,
    itemType: resolveTimelineItemType(track.type, clip.itemType, clip.payload),
    localTimeMs,
    sourceTimeMs: sourceStartMs + halfSpeedLocalMs * sourceRate,
    transition: {
      id: transitionClip.id,
      type: transitionClip.payload?.transitionType ?? 'fade',
      role,
      progress: Math.max(0, Math.min(1, transitionLocalMs / transitionDurationMs)),
    },
  };
}

/** Resolve all visible track items at one composition-time position. */
export function evaluateEditorTimeline(
  tracks: readonly TimelineTrack[],
  timeMs: number,
): EditorTimelineFrame {
  const evaluated = new Map<TrackType, EvaluatedTimelineClip[]>();
  const videoClipsById = new Map<string, { track: TimelineTrack; clip: TimelineClip }>();
  for (const type of TRACK_TYPES) evaluated.set(type, []);

  for (const track of tracks) {
    if (!track.visible) continue;
    const activeItems = evaluated.get(track.type);
    if (!activeItems) continue;

    for (const clip of track.clips) {
      if (track.type === 'video') videoClipsById.set(clip.id, { track, clip });
      const item = evaluateClip(track, clip, timeMs);
      if (item) activeItems.push(item);
    }
  }

  // Track rows are ordered top-to-bottom in the timeline UI. Composite video
  // from the bottom row upward so the visually highest track paints last.
  const video = evaluated.get('video') ?? [];
  const transitions = evaluated.get('transitions') ?? [];
  const transitionParticipants = new Map<string, EvaluatedTimelineClip>();

  for (const transition of transitions) {
    if (transition.itemType !== 'transition') continue;
    const fromClipId = transition.clip.payload?.fromClipId;
    const toClipId = transition.clip.payload?.toClipId;
    if (!fromClipId || !toClipId) continue;

    const from = videoClipsById.get(fromClipId);
    const to = videoClipsById.get(toClipId);
    if (!from?.clip || !to?.clip) continue;
    const cutMs = from.clip.startMs + from.clip.durationMs;
    // FIX: Tolerance was 1ms (too tight for floating-point from drag operations)
    // Now 5ms to allow for rounding from transform edits
    const alignmentToleranceMs = 5;
    if (
      from.track.id !== to.track.id ||
      Math.abs(to.clip.startMs - cutMs) > alignmentToleranceMs ||
      Math.abs(transition.clip.startMs + transition.clip.durationMs / 2 - cutMs) > alignmentToleranceMs
    ) continue;

    const type = transition.clip.payload?.transitionType ?? 'fade';
    transitionParticipants.set(
      fromClipId,
      evaluateTransitionParticipant(from.track, from.clip, transition.clip, 'outgoing', timeMs),
    );
    transitionParticipants.set(
      toClipId,
      evaluateTransitionParticipant(to.track, to.clip, transition.clip, 'incoming', timeMs),
    );
    // Preserve the normalized type when older stored payloads omit it.
    transitionParticipants.get(fromClipId)!.transition!.type = type;
    transitionParticipants.get(toClipId)!.transition!.type = type;
  }

  const videoWithTransitions = [
    ...video.filter((item) => !transitionParticipants.has(item.clip.id)),
    ...transitionParticipants.values(),
  ];
  // Paint order comes from the shared layer helper, so the evaluator cannot
  // disagree with the store or the converter about row order. Within one track,
  // clips still paint in start-time order.
  const paintIndex = new Map(
    trackPaintOrder(tracks).map((track, index) => [track.id, index]),
  );
  const videoInPaintOrder = videoWithTransitions.sort((a, b) => {
    const layerDelta =
      (paintIndex.get(a.track.id) ?? 0) - (paintIndex.get(b.track.id) ?? 0);
    return layerDelta || a.clip.startMs - b.clip.startMs;
  });

  return {
    video: videoInPaintOrder,
    audio: evaluated.get('audio') ?? [],
    effects: evaluated.get('effects') ?? [],
    transitions,
    captions: evaluated.get('captions') ?? [],
    overlays: evaluated.get('overlays') ?? [],
  };
}
