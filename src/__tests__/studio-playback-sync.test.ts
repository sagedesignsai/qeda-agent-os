import {
  MULTITRACK_VIDEO_DRIFT_TOLERANCE_MS,
  shouldSeekForPlaybackDrift,
} from '@/lib/studio/timeline/playback-sync';

describe('multi-track video drift correction', () => {
  it('seeks after drift exceeds the playback tolerance', () => {
    expect(
      shouldSeekForPlaybackDrift(
        MULTITRACK_VIDEO_DRIFT_TOLERANCE_MS + 1,
        false,
      ),
    ).toBe(true);
  });

  it('does not seek for small drift or while a seek is in progress', () => {
    expect(
      shouldSeekForPlaybackDrift(MULTITRACK_VIDEO_DRIFT_TOLERANCE_MS, false),
    ).toBe(false);
    expect(shouldSeekForPlaybackDrift(500, true)).toBe(false);
  });

  it('ignores invalid drift measurements', () => {
    expect(shouldSeekForPlaybackDrift(Number.NaN, false)).toBe(false);
    expect(shouldSeekForPlaybackDrift(Number.POSITIVE_INFINITY, false)).toBe(
      false,
    );
  });
});
