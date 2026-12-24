/**
 * lib/studio/primitives/native/registry.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Dispatch table mapping native `execution.entry` ids to their pure `layout`
 * and Canvas 2D `paint` implementation.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { NativePrimitiveHandler } from './types';
import {
  anchoredCalloutHandler,
  clickRippleHandler,
  cursorEmphasisHandler,
  focusDimHandler,
} from './demo-overlay';
import {
  chartStoryHandler,
  countUpHandler,
  progressRailHandler,
  stepCounterNativeHandler,
} from './data-ui';
import { browserStageHandler, safeAreaHandler } from './stage-guides';
import {
  kineticWordSwapHandler,
  markerHighlightHandler,
  perWordRiseHandler,
  scrambleRevealHandler,
  titlecardLockupHandler,
} from './typography';
import {
  headlineSlamHandler,
  orbitTypeHandler,
  prismEchoHandler,
  spectrumSweepHandler,
} from './typography-expressive';
import {
  comparisonWipeHandler,
  cursorJourneyHandler,
  guidedSequenceHandler,
  privacyRedactionHandler,
  shortcutKeyCardHandler,
  targetSpotlightHandler,
} from './showcase-overlays';
import { motionProgramHandler } from './motion-program';
import { traceProgramHandler } from './trace-program';

const HANDLERS = new Map<string, NativePrimitiveHandler<any>>();

export function registerNativePrimitiveHandlers(
  handlers: readonly NativePrimitiveHandler<any>[],
): void {
  for (const handler of handlers) {
    HANDLERS.set(handler.entry, handler);
  }
}

registerNativePrimitiveHandlers([
  clickRippleHandler,
  cursorEmphasisHandler,
  anchoredCalloutHandler,
  focusDimHandler,
  countUpHandler,
  chartStoryHandler,
  stepCounterNativeHandler,
  progressRailHandler,
  browserStageHandler,
  safeAreaHandler,
  titlecardLockupHandler,
  perWordRiseHandler,
  kineticWordSwapHandler,
  scrambleRevealHandler,
  markerHighlightHandler,
  headlineSlamHandler,
  prismEchoHandler,
  spectrumSweepHandler,
  orbitTypeHandler,
  targetSpotlightHandler,
  cursorJourneyHandler,
  guidedSequenceHandler,
  shortcutKeyCardHandler,
  privacyRedactionHandler,
  comparisonWipeHandler,
  traceProgramHandler,
  motionProgramHandler,
]);

export function getNativePrimitiveHandler(
  entry: string,
): NativePrimitiveHandler<any> | undefined {
  return HANDLERS.get(entry);
}

export function listNativePrimitiveEntries(): string[] {
  return [...HANDLERS.keys()];
}
