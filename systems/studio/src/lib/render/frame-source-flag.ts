/**
 * lib/studio/render/frame-source-flag.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Feature switch for the WebCodecs preview frame source.
 *
 * The HTML `<video>` path stays in the component as the permanent fallback:
 * a clip only switches to decoder frames once the decoder has produced one, so
 * turning this off (or a codec this build cannot decode) degrades to exactly
 * the previous behaviour.
 *
 *   - `STUDIO_WEBCODECS=0` turns it off,
 *   - `window.__STUDIO_WEBCODECS__ = false` overrides for devtools/smoke runs.
 *
 * Unlike `display-list-flag.ts` this defaults to enabled: the fallback is
 * per-asset and automatic, so there is no parity sign-off gate to sit behind.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const ENV_FLAG = 'STUDIO_WEBCODECS';

type FlagWindow = Window & { __STUDIO_WEBCODECS__?: boolean };

export function isWebCodecsPreviewEnabled(): boolean {
  if (typeof window !== 'undefined') {
    const override = (window as FlagWindow).__STUDIO_WEBCODECS__;
    if (override !== undefined) return override;
  }
  if (
    typeof process !== 'undefined' &&
    process.env &&
    process.env[ENV_FLAG] !== undefined
  ) {
    return process.env[ENV_FLAG] !== '0' && process.env[ENV_FLAG] !== 'false';
  }
  return true;
}

/** Test/dev hook. Pass `undefined` to fall back to the environment flag. */
export function setWebCodecsPreviewOverride(value: boolean | undefined): void {
  if (typeof window === 'undefined') return;
  if (value === undefined) {
    delete (window as FlagWindow).__STUDIO_WEBCODECS__;
    return;
  }
  (window as FlagWindow).__STUDIO_WEBCODECS__ = value;
}
