/**
 * lib/studio/programs.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure helpers for the show's pinned Trace/Motion program library. Placements
 * reference `{ programId, programVersion }`; these helpers inspect usage and
 * explicitly retarget placements without silently following source edits.
 */

import { getStudioScenes } from './scenes';
import type {
  MotionProgramSnapshot,
  StudioTake,
  StudioTrack,
  TraceProgramSnapshot,
} from './types';
import { traceProgramExternalMediaReferences } from './primitives/trace/render';
import { motionProgramSnapshotDurationMs } from './primitives/motion/render';

export type StudioProgramKind = 'trace' | 'motion';

export interface StudioProgramPinRef {
  programId: string;
  programVersion: string;
}

export type StudioProgramSnapshot =
  | TraceProgramSnapshot
  | MotionProgramSnapshot;

function clipProgramRef(
  clip: StudioTrack['clips'][number],
  kind: StudioProgramKind,
): StudioProgramPinRef | null {
  const primitive = clip.payload?.primitive;
  if (!primitive) return null;
  const reference =
    kind === 'trace' ? primitive.traceProgram : primitive.motionProgram;
  if (!reference || !('programId' in reference)) return null;
  return {
    programId: reference.programId,
    programVersion: reference.programVersion,
  };
}

function replaceClipProgramRef(
  clip: StudioTrack['clips'][number],
  kind: StudioProgramKind,
  previous: StudioProgramPinRef,
  next: StudioProgramPinRef,
): StudioTrack['clips'][number] {
  const current = clipProgramRef(clip, kind);
  if (
    !current ||
    current.programId !== previous.programId ||
    current.programVersion !== previous.programVersion
  ) {
    return clip;
  }
  const primitive = clip.payload?.primitive;
  if (!primitive) return clip;
  return {
    ...clip,
    payload: {
      ...clip.payload,
      primitive: {
        ...primitive,
        ...(kind === 'trace'
          ? { traceProgram: { ...next } }
          : { motionProgram: { ...next } }),
      },
    },
  };
}

function mapTracksProgramRef(
  tracks: StudioTrack[] | undefined,
  kind: StudioProgramKind,
  previous: StudioProgramPinRef,
  next: StudioProgramPinRef,
): StudioTrack[] | undefined {
  if (!tracks) return tracks;
  return tracks.map((track) => ({
    ...track,
    clips: track.clips.map((clip) =>
      replaceClipProgramRef(clip, kind, previous, next),
    ),
  }));
}

function usageTracks(take: StudioTake): StudioTrack[][] {
  if (take.scenes?.length) {
    return take.scenes.map((scene) => scene.tracks ?? []);
  }
  return [take.tracks ?? []];
}

/** Count clips pinned to one exact program version across all scenes. */
export function countPinnedProgramUsage(
  take: StudioTake,
  kind: StudioProgramKind,
  programId: string,
  programVersion: string,
): number {
  let count = 0;
  for (const tracks of usageTracks(take)) {
    for (const track of tracks) {
      for (const clip of track.clips) {
        const ref = clipProgramRef(clip, kind);
        if (
          ref &&
          ref.programId === programId &&
          ref.programVersion === programVersion
        ) {
          count += 1;
        }
      }
    }
  }
  return count;
}

/** Return whether a scene contains a placement of the pinned program version. */
export function sceneUsesPinnedProgram(
  scene: { tracks?: StudioTrack[] },
  kind: StudioProgramKind,
  programId: string,
  programVersion: string,
): boolean {
  for (const track of scene.tracks ?? []) {
    for (const clip of track.clips) {
      const ref = clipProgramRef(clip, kind);
      if (
        ref &&
        ref.programId === programId &&
        ref.programVersion === programVersion
      ) {
        return true;
      }
    }
  }
  return false;
}

/** Explicit batch retarget of every clip pinned to `previous` -> `next`. */
export function replaceProgramPinInTake(
  take: StudioTake,
  kind: StudioProgramKind,
  previous: StudioProgramPinRef,
  next: StudioProgramSnapshot,
): StudioTake {
  const nextRef = {
    programId: next.id,
    programVersion: next.version,
  };
  let updated: StudioTake;

  if (take.scenes?.length) {
    const scenes = take.scenes.map((scene) => ({
      ...scene,
      tracks: mapTracksProgramRef(scene.tracks, kind, previous, nextRef),
    }));
    const activeId = take.activeSceneId ?? scenes[0].id;
    const activeScene =
      scenes.find((scene) => scene.id === activeId) ?? scenes[0];
    updated = {
      ...take,
      scenes,
      tracks: activeScene.tracks,
    };
  } else {
    updated = {
      ...take,
      tracks: mapTracksProgramRef(take.tracks, kind, previous, nextRef),
    };
  }

  const libraryKey =
    kind === 'trace' ? ('tracePrograms' as const) : ('motionPrograms' as const);
  const currentLibrary = (take[libraryKey] ?? []) as StudioProgramSnapshot[];
  const nextLibrary = [
    ...currentLibrary.filter(
      (entry: StudioProgramSnapshot) =>
        !(entry.id === previous.programId && entry.version === previous.programVersion),
    ),
    next,
  ].filter(
    (entry, index, list) =>
      list.findIndex(
        (candidate) =>
          candidate.id === entry.id && candidate.version === entry.version,
      ) === index,
  );
  return {
    ...updated,
    [libraryKey]: nextLibrary,
  } as StudioTake;
}

/** Remove a pinned snapshot from the take library (used for unused pins only). */
export function removeProgramSnapshotFromLibrary(
  take: StudioTake,
  kind: StudioProgramKind,
  programId: string,
  programVersion: string,
): StudioTake {
  const libraryKey =
    kind === 'trace' ? 'tracePrograms' : 'motionPrograms';
  const current = (take[libraryKey] ?? []) as StudioProgramSnapshot[];
  return {
    ...take,
    [libraryKey]: current.filter(
      (entry) =>
        !(entry.id === programId && entry.version === programVersion),
    ),
  } as StudioTake;
}

export function programSnapshotName(
  kind: StudioProgramKind,
  snapshot: StudioProgramSnapshot,
): string {
  if (kind === 'trace') {
    return (snapshot as TraceProgramSnapshot).project.name;
  }
  return (snapshot as MotionProgramSnapshot).document.meta.name;
}

/** Persistent unresolved dependency names for a pinned snapshot. */
export function programUnresolvedReferences(
  kind: StudioProgramKind,
  snapshot: StudioProgramSnapshot,
): string[] {
  if (kind === 'trace') {
    return traceProgramExternalMediaReferences(
      (snapshot as TraceProgramSnapshot).project,
    );
  }
  return [...((snapshot as MotionProgramSnapshot).unresolvedAssets ?? [])];
}

export function programSnapshotDurationMs(
  kind: StudioProgramKind,
  snapshot: StudioProgramSnapshot,
): number {
  if (kind === 'trace') {
    return Math.max(
      100,
      Math.round((snapshot as TraceProgramSnapshot).project.durationMs) || 100,
    );
  }
  return Math.max(
    100,
    motionProgramSnapshotDurationMs(snapshot as MotionProgramSnapshot),
  );
}

/** Whether a pinned snapshot matches another snapshot revision. */
export function isSamePinnedProgram(
  reference: StudioProgramPinRef | null,
  snapshot: StudioProgramSnapshot,
): boolean {
  return Boolean(
    reference &&
      reference.programId === snapshot.id &&
      reference.programVersion === snapshot.version,
  );
}
