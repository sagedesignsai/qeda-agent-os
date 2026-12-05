/**
 * __tests__/studio-primitives-code.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Phase 7 tests for sandboxed code primitives:
 *   - deterministic frame addressing and cache keys
 *   - sandbox document hardening (CSP, escaping, clock/random shims)
 *   - QA lint rejects wall-clock, randomness and sandbox escapes
 *   - display-list builds a code frame key and the rasterizer draws it
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { CORE_PACK } from '@/lib/studio/primitives/builtin-pack';
import {
  resolvePrimitiveVars,
  type PrimitiveManifest,
} from '@/lib/studio/primitives/manifest';
import {
  CODE_PRIMITIVE_FPS,
  codePrimitiveFrameCount,
  codePrimitiveFrameIndex,
  codePrimitiveFrameKey,
  codePrimitiveFrameTimeMs,
  codePrimitiveHostKey,
} from '@/lib/studio/primitives/code/frames';
import {
  buildCodePrimitiveDocument,
  codePrimitiveSeed,
} from '@/lib/studio/primitives/code/sandbox';
import {
  getCodePrimitiveSource,
  listCodePrimitiveEntries,
} from '@/lib/studio/primitives/code/sources';
import {
  lintPrimitiveSource,
  validatePrimitiveForPublish,
} from '@/lib/studio/primitives/qa';
import { DEFAULT_STUDIO_STYLING, type TimelineTrack } from '@/lib/studio-types';
import { IDLE_CAMERA } from '@/lib/studio/render/camera';
import { buildFrameProgram } from '@/lib/studio/render/program';
import { rasterize2D } from '@/lib/studio/render/rasterize-2d';
import { evaluateEditorTimeline } from '@/lib/studio/timeline/evaluate';

function codeManifest(id: string): PrimitiveManifest {
  const manifest = CORE_PACK.primitives.find((entry) => entry.id === id);
  if (!manifest) throw new Error(`missing primitive ${id}`);
  return manifest;
}

function codeTracks(manifest: PrimitiveManifest, durationMs = 5000): TimelineTrack[] {
  return [
    {
      id: 'layer-overlays-code',
      type: 'overlays',
      name: 'Overlays',
      locked: false,
      visible: true,
      clips: [
        {
          id: `clip-${manifest.id}`,
          trackId: 'layer-overlays-code',
          itemType: 'primitive',
          name: manifest.title,
          startMs: 0,
          durationMs,
          sourceStartMs: 0,
          sourceDurationMs: durationMs,
          payload: {
            primitive: {
              primitiveId: manifest.id,
              primitiveVersion: manifest.version,
              vars: resolvePrimitiveVars(manifest).vars,
            },
          },
        },
      ],
    },
  ];
}

interface FakeCanvas {
  calls: Array<{ method: string; args: unknown[] }>;
  ctx: CanvasRenderingContext2D;
}

function fakeCanvas(width = 1280, height = 720): FakeCanvas {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const state: Record<string, unknown> = {
    canvas: { width, height },
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
  };

  const ctx = new Proxy(state, {
    get(target, property) {
      if (property in target) {
        return (target as Record<PropertyKey, unknown>)[property];
      }
      if (property === 'createRadialGradient' || property === 'createLinearGradient') {
        return () => ({ addColorStop: () => {} });
      }
      if (property === 'measureText') {
        return () => ({ width: 0 });
      }
      return (...args: unknown[]) => {
        calls.push({ method: String(property), args });
      };
    },
    set(target, property, value) {
      (target as Record<PropertyKey, unknown>)[property] = value;
      return true;
    },
  });

  return { calls, ctx: ctx as unknown as CanvasRenderingContext2D };
}

describe('code primitive frame addressing', () => {
  it('samples on a fixed 30 fps grid', () => {
    expect(CODE_PRIMITIVE_FPS).toBe(30);
    expect(codePrimitiveFrameIndex(0)).toBe(0);
    expect(codePrimitiveFrameIndex(33)).toBe(0);
    expect(codePrimitiveFrameIndex(33.34)).toBe(1);
    expect(codePrimitiveFrameIndex(1000)).toBe(30);
    expect(codePrimitiveFrameIndex(-5)).toBe(0);
    expect(codePrimitiveFrameTimeMs(30)).toBe(1000);
    expect(codePrimitiveFrameCount(1000)).toBe(31);
    expect(codePrimitiveFrameCount(0)).toBe(1);
  });

  it('derives stable, content-addressed keys', () => {
    const base = {
      primitiveId: 'qeda.core/code-aurora',
      primitiveVersion: '1.0.0',
      vars: { accent: '#4f46e5' },
      width: 1280,
      height: 720,
      frameIndex: 12,
    };
    expect(codePrimitiveFrameKey(base)).toBe(codePrimitiveFrameKey({ ...base }));
    expect(codePrimitiveFrameKey(base)).not.toBe(
      codePrimitiveFrameKey({ ...base, frameIndex: 13 }),
    );
    expect(codePrimitiveFrameKey(base)).not.toBe(
      codePrimitiveFrameKey({ ...base, vars: { accent: '#000000' } }),
    );
    expect(codePrimitiveFrameKey(base)).not.toBe(
      codePrimitiveFrameKey({ ...base, primitiveVersion: '1.0.1' }),
    );
    expect(codePrimitiveFrameKey(base)).not.toBe(
      codePrimitiveFrameKey({ ...base, width: 640 }),
    );

    const host = {
      primitiveId: base.primitiveId,
      primitiveVersion: base.primitiveVersion,
      vars: base.vars,
      width: base.width,
      height: base.height,
    };
    expect(codePrimitiveHostKey(host)).toBe(codePrimitiveHostKey(host));
  });

  it('seeds each frame deterministically', () => {
    expect(codePrimitiveSeed('a|f0')).toBe(codePrimitiveSeed('a|f0'));
    expect(codePrimitiveSeed('a|f0')).not.toBe(codePrimitiveSeed('a|f1'));
  });
});

describe('code primitive sandbox document', () => {
  it('hardens the document with a deny-all CSP and no same-origin access', () => {
    const document = buildCodePrimitiveDocument({ source: 'window.seek = () => {};' });
    expect(document).toContain("default-src 'none'");
    expect(document).toContain("connect-src 'none'");
    expect(document).toContain("script-src 'unsafe-inline'");
    expect(document).toContain('Content-Security-Policy');
    expect(document).not.toContain("allow-same-origin");
  });

  it('shims the clock and randomness before author code runs', () => {
    const document = buildCodePrimitiveDocument({ source: 'window.seek = () => {};' });
    expect(document).toContain('FIXED_EPOCH');
    expect(document).toContain('Date.now = function');
    expect(document).toContain('performance.now = function');
    expect(document).toContain('Math.random = function');
    expect(document).toContain("addEventListener('message'");

    // Shims run before the author script so top-level author code is covered.
    expect(document.indexOf('FIXED_EPOCH')).toBeLessThan(
      document.indexOf('window.seek = () => {}'),
    );
  });

  it('blocks network, eval and async scheduling instead of only linting them', () => {
    const document = buildCodePrimitiveDocument({ source: 'window.seek = () => {};' });
    for (const api of [
      'fetch',
      'XMLHttpRequest',
      'WebSocket',
      'setTimeout',
      'setInterval',
      'requestAnimationFrame',
      'Worker',
      'eval',
    ]) {
      expect(document).toContain(`'${api}'`);
    }
    expect(document).toContain('is not available inside a code primitive');
  });

  it('reports a top-level author throw as a boot error', () => {
    const document = buildCodePrimitiveDocument({
      source: 'throw new Error("boom");',
    });
    expect(document).toContain('__codePrimitiveBootError');
    expect(document).toContain('try {');
  });

  it('cannot be terminated by author source', () => {
    const document = buildCodePrimitiveDocument({
      source: 'const broken = "</script><script>alert(1)</script>";',
    });
    expect(document).not.toContain('</script><script>alert(1)</script>');
    expect(document).toContain('<\\/script>');
  });
});

describe('code primitive QA gate', () => {
  it('registers a source for every built-in code primitive and lints clean', () => {
    const codePrimitives = CORE_PACK.primitives.filter((m) => m.kind === 'code');
    expect(codePrimitives.length).toBeGreaterThanOrEqual(3);
    expect(listCodePrimitiveEntries().length).toBeGreaterThanOrEqual(3);

    for (const manifest of codePrimitives) {
      const source = getCodePrimitiveSource(manifest.execution.entry);
      expect(source).toBeTruthy();
      const result = validatePrimitiveForPublish(manifest, source);
      expect(result.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
      expect(result.ok).toBe(true);
    }
  });

  it('rejects non-deterministic and escaping author code', () => {
    const issues = lintPrimitiveSource(
      [
        'const a = Date.now();',
        'const b = performance.now();',
        'const c = Math.random();',
        'fetch("https://example.com/x.png");',
        'eval("1 + 1");',
        'localStorage.setItem("x", "1");',
        'setTimeout(() => {}, 10);',
        'window.parent.postMessage({}, "*");',
      ].join('\n'),
    );
    const codes = issues.map((issue) => issue.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'wall-clock',
        'performance-clock',
        'unseeded-random',
        'network-fetch',
        'dynamic-eval',
        'storage',
        'async-scheduling',
        'parent-access',
      ]),
    );
    expect(issues.every((issue) => issue.line && issue.line > 0)).toBe(true);
  });

  it('allows comments to mention forbidden APIs without failing', () => {
    expect(lintPrimitiveSource('// Math.random() is forbidden here\nconst t = 1;')).toEqual([]);
  });

  it('fails a code primitive with no source and passes a clean one', () => {
    const manifest = codeManifest('qeda.core/code-aurora');
    const missing = validatePrimitiveForPublish(manifest, '');
    expect(missing.ok).toBe(false);
    expect(missing.issues[0].code).toBe('missing-source');

    const clean = validatePrimitiveForPublish(
      manifest,
      'window.seek = function (t) { const x = t * 2; };',
    );
    expect(clean.ok).toBe(true);
  });
});

describe('code primitive render pipeline', () => {
  it('builds a code frame key on the display list', () => {
    const manifest = codeManifest('qeda.core/code-aurora');
    const tracks = codeTracks(manifest);
    const compTimeMs = 1000;
    const evaluatedFrame = evaluateEditorTimeline(tracks, compTimeMs);

    const program = buildFrameProgram({
      width: 1280,
      height: 720,
      compTimeMs,
      styling: { ...DEFAULT_STUDIO_STYLING, background: '#111827' },
      evaluatedFrame,
      camera: IDLE_CAMERA,
      assets: {
        byAssetId: new Map(),
        byClipId: new Map(),
        primitiveAssets: new Map(),
        recordedVideo: null,
      },
      includeMotionCards: false,
    });

    const op = program.ops.find((entry) => entry.kind === 'primitive');
    expect(op).toBeTruthy();
    if (!op || op.kind !== 'primitive') return;

    const vars = resolvePrimitiveVars(manifest).vars;
    expect(op.codeFrameKey).toBe(
      codePrimitiveFrameKey({
        primitiveId: manifest.id,
        primitiveVersion: manifest.version,
        vars,
        width: 1280,
        height: 720,
        frameIndex: codePrimitiveFrameIndex(compTimeMs),
      }),
    );
  });

  it('draws the pre-rendered frame and stays blank without one', () => {
    const manifest = codeManifest('qeda.core/code-kinetic-type');
    const tracks = codeTracks(manifest);
    const compTimeMs = 1000;
    const evaluatedFrame = evaluateEditorTimeline(tracks, compTimeMs);
    const program = buildFrameProgram({
      width: 1280,
      height: 720,
      compTimeMs,
      styling: { ...DEFAULT_STUDIO_STYLING, background: '#111827' },
      evaluatedFrame,
      camera: IDLE_CAMERA,
      assets: {
        byAssetId: new Map(),
        byClipId: new Map(),
        primitiveAssets: new Map(),
        recordedVideo: null,
      },
      includeMotionCards: false,
    });

    const op = program.ops.find((entry) => entry.kind === 'primitive');
    if (!op || op.kind !== 'primitive' || !op.codeFrameKey) {
      throw new Error('missing code primitive op');
    }

    const empty = fakeCanvas();
    rasterize2D(empty.ctx, program, {});
    expect(empty.calls.some((call) => call.method === 'drawImage')).toBe(false);

    const filled = fakeCanvas();
    const bitmap = { width: 1280, height: 720 } as unknown as ImageBitmap;
    rasterize2D(filled.ctx, program, {
      codePrimitiveFrames: new Map([[op.codeFrameKey, bitmap]]),
    });
    const draw = filled.calls.find((call) => call.method === 'drawImage');
    expect(draw).toBeTruthy();
    expect(draw?.args[0]).toBe(bitmap);
  });
});
