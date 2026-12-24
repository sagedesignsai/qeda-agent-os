/**
 * __tests__/studio-primitives-render.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Phase 4 render tests for native primitives:
 *   - Display-list auto-enable when a project contains primitive clips
 *   - Layer paint order: background → media → overlay → chrome → text → foreground
 *   - Double-render determinism (identical call trace for identical inputs)
 *   - `space: 'screen'` zoom compensation under `canvasCamera`
 *   - Every built-in native primitive lays out and paints cleanly
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { CORE_PACK } from '@/lib/studio/primitives/builtin-pack';
import { resolvePrimitiveVars } from '@/lib/studio/primitives/manifest';
import { DEFAULT_STUDIO_STYLING, type TimelineTrack } from '@/lib/studio-types';
import { IDLE_CAMERA } from '@/lib/studio/render/camera';
import type { PrimitiveDrawOp } from '@/lib/studio/render/display-list';
import { setDisplayListRendererOverride } from '@/lib/studio/render/display-list-flag';
import { renderStudioFrame } from '@/lib/studio/render/frame-renderer';
import { buildFrameProgram } from '@/lib/studio/render/program';
import { evaluateEditorTimeline } from '@/lib/studio/timeline/evaluate';

class RecordingCanvas2D {
  canvas = { width: 1280, height: 720 };
  calls: Array<{ method: string; args: unknown[] }> = [];
  fillStyle: string | CanvasGradient | CanvasPattern = '#000';
  strokeStyle: string | CanvasGradient | CanvasPattern = '#000';
  globalAlpha = 1;
  globalCompositeOperation: GlobalCompositeOperation = 'source-over';
  filter = 'none';
  lineWidth = 1;
  lineJoin: CanvasLineJoin = 'miter';
  lineCap: CanvasLineCap = 'butt';
  font = '12px sans-serif';
  textAlign: CanvasTextAlign = 'left';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  shadowColor = 'transparent';
  shadowBlur = 0;
  shadowOffsetX = 0;
  shadowOffsetY = 0;

  private push(method: string, ...args: unknown[]) {
    this.calls.push({ method, args });
  }

  save() {
    this.push('save');
  }
  restore() {
    this.push('restore');
  }
  beginPath() {
    this.push('beginPath');
  }
  closePath() {
    this.push('closePath');
  }
  moveTo(x: number, y: number) {
    this.push('moveTo', Math.round(x * 100) / 100, Math.round(y * 100) / 100);
  }
  lineTo(x: number, y: number) {
    this.push('lineTo', Math.round(x * 100) / 100, Math.round(y * 100) / 100);
  }
  rect(x: number, y: number, w: number, h: number) {
    this.push('rect', x, y, w, h);
  }
  roundRect(x: number, y: number, w: number, h: number, r?: number) {
    this.push('roundRect', x, y, w, h, r);
  }
  arc(x: number, y: number, r: number, start: number, end: number) {
    this.push('arc', Math.round(x * 100) / 100, Math.round(y * 100) / 100, r, start, end);
  }
  fill(rule?: CanvasFillRule) {
    this.push('fill', rule ?? 'nonzero', this.fillStyle, this.globalAlpha);
  }
  stroke() {
    this.push('stroke', this.strokeStyle, this.lineWidth, this.globalAlpha);
  }
  fillRect(x: number, y: number, w: number, h: number) {
    this.push('fillRect', x, y, w, h, this.fillStyle);
  }
  strokeRect(x: number, y: number, w: number, h: number) {
    this.push('strokeRect', x, y, w, h, this.strokeStyle);
  }
  fillText(text: string, x: number, y: number) {
    this.push('fillText', text, Math.round(x * 100) / 100, Math.round(y * 100) / 100);
  }
  measureText(text: string) {
    return { width: text.length * 8 } as TextMetrics;
  }
  setLineDash(segments: number[]) {
    this.push('setLineDash', segments);
  }
  clip() {
    this.push('clip');
  }
  transform(a: number, b: number, c: number, d: number, e: number, f: number) {
    this.push('transform', a, b, c, d, e, f);
  }
  translate(x: number, y: number) {
    this.push('translate', x, y);
  }
  scale(x: number, y: number) {
    this.push('scale', x, y);
  }
  rotate(angle: number) {
    this.push('rotate', angle);
  }
  quadraticCurveTo() {
    this.push('quadraticCurveTo');
  }
  createLinearGradient() {
    return { addColorStop: () => {} } as unknown as CanvasGradient;
  }
  createRadialGradient() {
    return { addColorStop: () => {} } as unknown as CanvasGradient;
  }
  drawImage() {
    this.push('drawImage');
  }
}

function tracksForPrimitive(
  primitiveId: string,
  vars: Record<string, unknown> = {},
): TimelineTrack[] {
  const manifest = CORE_PACK.primitives.find((m) => m.id === primitiveId)!;
  return [
    {
      id: 'layer-overlays-1',
      type: 'overlays',
      name: 'Overlays',
      locked: false,
      visible: true,
      clips: [
        {
          id: `clip-${manifest.id}`,
          trackId: 'layer-overlays-1',
          itemType: 'primitive',
          name: manifest.title,
          startMs: 0,
          durationMs: manifest.durationMs,
          sourceStartMs: 0,
          sourceDurationMs: manifest.durationMs,
          payload: {
            primitive: {
              primitiveId: manifest.id,
              primitiveVersion: manifest.version,
              vars: resolvePrimitiveVars(manifest, vars).vars,
            },
          },
        },
      ],
    },
  ];
}

function renderTracks(
  tracks: TimelineTrack[],
  compTimeMs: number,
  canvasCamera = IDLE_CAMERA,
) {
  const ctx = new RecordingCanvas2D();
  renderStudioFrame(ctx as unknown as CanvasRenderingContext2D, {
    width: 1280,
    height: 720,
    styling: { ...DEFAULT_STUDIO_STYLING, background: '#111827' },
    timeMs: compTimeMs,
    compTimeMs,
    video: null,
    videoReady: false,
    camera: IDLE_CAMERA,
    canvasCamera,
    effects: [],
    captions: [],
    overlays: [],
    overlayAssets: new Map(),
    tracks,
  });
  return ctx.calls;
}

describe('native primitive rendering', () => {
  beforeEach(() => {
    // Auto-enable must work even when the explicit display-list flag is OFF.
    setDisplayListRendererOverride(false);
  });

  afterEach(() => {
    setDisplayListRendererOverride(undefined);
  });

  it('auto-enables display-list and renders every built-in native primitive deterministically', () => {
    const natives = CORE_PACK.primitives.filter((m) => m.kind === 'native');
    expect(natives.length).toBeGreaterThanOrEqual(10);

    for (const manifest of natives) {
      const tracks = tracksForPrimitive(manifest.id);
      const t = Math.round(manifest.durationMs * 0.45);
      const first = renderTracks(tracks, t);
      const second = renderTracks(tracks, t);

      expect(first.length).toBeGreaterThan(2);
      expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    }
  });

  it('places primitive ops in background, overlay, and foreground layer order', () => {
    const bgManifest = CORE_PACK.primitives.find(
      (m) => m.id === 'qeda.core/native-browser-stage',
    )!;
    const overlayManifest = CORE_PACK.primitives.find(
      (m) => m.id === 'qeda.core/native-click-ripple',
    )!;
    const fgManifest = CORE_PACK.primitives.find(
      (m) => m.id === 'qeda.core/native-progress-rail',
    )!;

    const tracks: TimelineTrack[] = [
      {
        id: 'layer-overlays',
        type: 'overlays',
        name: 'Overlays',
        locked: false,
        visible: true,
        clips: [bgManifest, overlayManifest, fgManifest].map((manifest, i) => ({
          id: `clip-${i}`,
          trackId: 'layer-overlays',
          itemType: 'primitive',
          name: manifest.title,
          startMs: 0,
          durationMs: 5000,
          sourceStartMs: 0,
          sourceDurationMs: 5000,
          payload: {
            primitive: {
              primitiveId: manifest.id,
              primitiveVersion: manifest.version,
              vars: resolvePrimitiveVars(manifest).vars,
            },
          },
        })),
      },
      {
        id: 'layer-captions',
        type: 'captions',
        name: 'Text',
        locked: false,
        visible: true,
        clips: [
          {
            id: 'clip-text',
            trackId: 'layer-captions',
            itemType: 'text',
            name: 'Hello',
            startMs: 0,
            durationMs: 5000,
            sourceStartMs: 0,
            sourceDurationMs: 5000,
            payload: { text: 'Hello', textStyle: { fontSize: 32, color: '#fff' } },
          },
        ],
      },
    ];

    const evaluatedFrame = evaluateEditorTimeline(tracks, 1000);
    const program = buildFrameProgram({
      width: 1280,
      height: 720,
      compTimeMs: 1000,
      styling: { ...DEFAULT_STUDIO_STYLING, canvasMode: 'showcase' },
      evaluatedFrame,
      camera: IDLE_CAMERA,
      assets: { byAssetId: new Map() },
      includeMotionCards: false,
    });

    const ids = program.ops.map((op) => op.id);
    const bgIdx = ids.indexOf('primitive:clip-0');
    const overlayIdx = ids.indexOf('primitive:clip-1');
    const chromeIdx = ids.indexOf('chrome');
    const textIdx = ids.indexOf('text:clip-text');
    const fgIdx = ids.indexOf('primitive:clip-2');

    expect(bgIdx).toBeGreaterThanOrEqual(0);
    expect(bgIdx).toBeLessThan(overlayIdx);
    expect(overlayIdx).toBeLessThan(chromeIdx);
    expect(chromeIdx).toBeLessThan(textIdx);
    expect(textIdx).toBeLessThan(fgIdx);
  });

  it('compensates screen-space primitives for canvas camera zoom while scaling content-space ones', () => {
    const screenTracks = tracksForPrimitive('qeda.core/native-click-ripple', {
      targetX: 60,
      targetY: 40,
    });
    const contentTracks = tracksForPrimitive('qeda.core/native-focus-dim');

    const zoomedCamera = { scale: 2, panX: 0.5, panY: 0.5 };
    const screenProgram = buildFrameProgram({
      width: 1280,
      height: 720,
      compTimeMs: 400,
      styling: DEFAULT_STUDIO_STYLING,
      evaluatedFrame: evaluateEditorTimeline(screenTracks, 400),
      camera: IDLE_CAMERA,
      canvasCamera: zoomedCamera,
      assets: { byAssetId: new Map() },
    });
    const contentProgram = buildFrameProgram({
      width: 1280,
      height: 720,
      compTimeMs: 400,
      styling: DEFAULT_STUDIO_STYLING,
      evaluatedFrame: evaluateEditorTimeline(contentTracks, 400),
      camera: IDLE_CAMERA,
      canvasCamera: zoomedCamera,
      assets: { byAssetId: new Map() },
    });

    const screenOp = screenProgram.ops.find(
      (op): op is PrimitiveDrawOp => op.kind === 'primitive',
    )!;
    const contentOp = contentProgram.ops.find(
      (op): op is PrimitiveDrawOp => op.kind === 'primitive',
    )!;

    // Screen-space op carries the exact 1/scale inverse camera matrix.
    expect(screenOp.space).toBe('screen');
    expect(screenOp.transform[0]).toBeCloseTo(0.5);
    expect(screenOp.transform[3]).toBeCloseTo(0.5);

    // Content-space op stays in identity space so it scales with the camera.
    expect(contentOp.space).toBe('content');
    expect(contentOp.transform).toEqual([1, 0, 0, 1, 0, 0]);
  });
});
