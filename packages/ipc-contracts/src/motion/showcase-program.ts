/**
 * lib/motion/showcase-program.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Shared identity and packaging helpers for Motion programs embedded in
 * Showcase. The native Motion project remains the authoring source; Showcase
 * stores a pinned document snapshot whose bundle id points at a Showcase-owned
 * copy of the project's assets.
 */

import { resolveMotionSequence } from './sequence.js';
import type { MotionDocument } from './types.js';

function shortHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/** Deterministic, path-safe id for one pinned program revision's asset bundle. */
export function motionProgramStorageId(
  sourceProjectId: string,
  sourceRevision: number,
): string {
  if (!sourceProjectId) {
    throw new Error('Motion program source must have a saved project id.');
  }
  if (!Number.isSafeInteger(sourceRevision) || sourceRevision < 0) {
    throw new RangeError(
      'Motion program source revision must be a non-negative integer.',
    );
  }
  const safe = sourceProjectId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48);
  return `scm_${safe}_${shortHash(sourceProjectId)}_r${sourceRevision}`;
}

export function motionProgramSnapshotId(sourceProjectId: string): string {
  return `motion:${sourceProjectId}`;
}

export function motionProgramVersion(sourceRevision: number): string {
  return `r${sourceRevision}`;
}

/**
 * Clone a Motion document for a pinned Showcase program package, rewriting the
 * bundle id so asset URLs resolve against Showcase's packaged copy rather than
 * the live authoring project.
 */
export function motionProgramDocumentForStorage(
  document: MotionDocument,
  sourceProjectId: string,
  sourceRevision: number,
): MotionDocument {
  const cloned = JSON.parse(JSON.stringify(document)) as MotionDocument;
  return {
    ...cloned,
    meta: {
      ...cloned.meta,
      id: motionProgramStorageId(sourceProjectId, sourceRevision),
    },
  };
}

/** Resolved master-sequence duration of a Motion document, in seconds. */
export function motionProgramDurationSeconds(document: MotionDocument): number {
  const sequence = resolveMotionSequence(document);
  if (sequence.duration > 0) return sequence.duration;
  const sceneDuration = Math.max(
    0,
    ...document.scenes.map((scene) => Math.max(0, scene.timeline.duration)),
  );
  if (sceneDuration > 0) return sceneDuration;
  return Math.max(0, document.timeline.duration);
}

/** Timeline clip length for a Motion program, in milliseconds. */
export function motionProgramDurationMs(document: MotionDocument): number {
  return Math.max(
    100,
    Math.round(motionProgramDurationSeconds(document) * 1000),
  );
}
