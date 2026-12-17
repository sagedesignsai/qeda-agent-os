import { createBlankTraceProject } from '@/lib/trace/defaults';
import { traceProgramFrameSvg } from '@/lib/trace/program-frame';

describe('traceProgramFrameSvg', () => {
  const project = createBlankTraceProject('Portable infographic', {
    width: 1920,
    height: 1080,
    durationMs: 5000,
  });

  it('produces an SVG frame with host dimensions and the source viewBox', () => {
    const svg = traceProgramFrameSvg({
      project,
      localTimeMs: 1200,
      width: 1280,
      height: 720,
    });

    expect(svg).toContain('width="1280" height="720"');
    expect(svg).toContain('viewBox="0 0 1920 1080"');
    expect(svg).toContain('preserveAspectRatio="xMidYMid meet"');
  });

  it('omits Trace subtitles by default so Showcase can own caption timing', () => {
    const withNarration = {
      ...project,
      narration: {
        lines: [{ id: 'line-1', text: 'Narration', startMs: 0 }],
      },
    };
    const svg = traceProgramFrameSvg({
      project: withNarration,
      localTimeMs: 500,
      width: 640,
      height: 360,
    });

    expect(svg).not.toContain('trace-subtitle');
  });

  it('rejects invalid raster dimensions and non-finite time', () => {
    expect(() =>
      traceProgramFrameSvg({
        project,
        localTimeMs: 0,
        width: 0,
        height: 360,
      }),
    ).toThrow('width must be a positive number');
    expect(() =>
      traceProgramFrameSvg({
        project,
        localTimeMs: Number.NaN,
        width: 640,
        height: 360,
      }),
    ).toThrow('time must be finite');
  });
});
