import { shouldPauseSharedVideo } from '@/lib/studio/timeline/media-lifecycle';

describe('shared video asset lifecycle', () => {
  it('keeps a shared video running while an active clip uses it', () => {
    expect(shouldPauseSharedVideo('asset-1', new Set(['asset-1']))).toBe(false);
  });

  it('pauses shared videos that are not used by the active timeline frame', () => {
    expect(shouldPauseSharedVideo('asset-1', new Set(['asset-2']))).toBe(true);
  });
});
