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

/**
 * How far a clip edge may drift from a cut and still pair with a transition.
 *
 * Drag, trim and transform edits land on rounded millisecond values, so an
 * exact match is too strict; anything larger risks pairing clips that are not
 * actually adjacent. The store and the evaluator both read this constant, so a
 * transition can never render while the store considers it misaligned.
 */
export const TRANSITION_ALIGNMENT_TOLERANCE_MS = 5;

/** Shortest transition the editor creates or keeps. */
export const MIN_TRANSITION_DURATION_MS = 100;

/** Composition time of the cut at the end of the outgoing clip. */
export function transitionCutMs(from: TimelineClip): number {
  return from.startMs + from.durationMs;
}

/**
 * Transition duration for a cut, clamped to what both participants can spare
 * and to the media available before the cut. Shared by `addTransitionClip`
 * and `alignCutTransitions` so they cannot disagree about geometry.
 */
export function transitionDurationForCut(
  requestedDurationMs: number,
  from: TimelineClip,
  to: TimelineClip,
): number {
  const cutMs = transitionCutMs(from);
  return Math.floor(
    Math.min(
      requestedDurationMs,
      from.durationMs,
      to.durationMs,
      cutMs * 2,
    ),
  );
}

/** A transition is centred on the cut, so it starts half its length early. */
export function transitionStartForCut(
  cutMs: number,
  durationMs: number,
): number {
  return cutMs - durationMs / 2;
}

/** True when `to` begins at `from`'s cut, within alignment tolerance. */
export function clipsAreAdjacent(
  from: TimelineClip,
  to: TimelineClip,
): boolean {
  return (
    Math.abs(to.startMs - transitionCutMs(from)) <=
    TRANSITION_ALIGNMENT_TOLERANCE_MS
  );
}

/** True when the transition window is centred on the clip's cut. */
export function transitionIsCenteredOnCut(
  transition: TimelineClip,
  from: TimelineClip,
): boolean {
  return (
    Math.abs(
      transition.startMs +
        transition.durationMs / 2 -
        transitionCutMs(from),
    ) <= TRANSITION_ALIGNMENT_TOLERANCE_MS
  );
}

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
  // Clamp to the transition window so an overshooting playhead cannot walk the
  // participants past their own cut.
  const transitionLocalMs = Math.max(0, Math.min(transitionDurationMs, timeMs - transitionClip.startMs));
  const halfSpeedLocalMs = transitionLocalMs / 2;
  // Both participants walk their media at half rate through the transition:
  // the outgoing clip covers its last half-window, the incoming its first.
  const localTimeMs = role === 'outgoing'
    ? Math.min(clip.durationMs, clip.durationMs - transitionDurationMs / 2 + halfSpeedLocalMs)
    : Math.min(clip.durationMs, halfSpeedLocalMs);
  // Speed keyframes (time remap) apply exactly as they do outside a
  // transition. With no speed curve this is the static half-rate walk.
  const sourceTimeMs = clip.sourceStartMs + integratedSpeedAtMs(clip, localTimeMs);

  return {
    track,
    clip,
    itemType: resolveTimelineItemType(track.type, clip.itemType, clip.payload),
    localTimeMs,
    sourceTimeMs,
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
    if (
      from.track.id !== to.track.id ||
      !clipsAreAdjacent(from.clip, to.clip) ||
      !transitionIsCenteredOnCut(transition.clip, from.clip)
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
