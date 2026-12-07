/**
 * __tests__/core-agent-tools.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The shared core toolkit and the deterministic illustration pipeline.
 *
 * These tests pin the two properties that are easy to break silently:
 *   1. every agent gets the same four capability groups, and every one of those
 *      tools has a policy row (so it is not denied by the fail-closed gate);
 *   2. model-authored SVG cannot smuggle script/event/egress into the renderer
 *      or into `sharp`, and chart geometry is computed from the data rather
 *      than trusted from the model.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs/promises';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  coreAgentTools,
  coreToolPolicies,
  illustrateTool,
  CORE_AGENT_GUIDE,
} from '../main/tools/index';
import { policyDrift } from '../main/tools/capability';
import { chatToolPolicies } from '../main/tools/policies/chat';
import { sanitizeSvg, svgDimensions } from '../main/tools/illustration/svg';
import { renderChartSvg } from '../main/tools/illustration/chart';
import { renderSpecializedTool } from '../components/chat/tool-renderers';
import { serveIllustration } from '../main/media/illustrations';

describe('shared core toolkit', () => {
  const REQUIRED = [
    'getProjectContext',
    'listProjects',
    'listProjectFiles',
    'readProjectFile',
    'gitStatus',
    'gitLog',
    'gitDiffStat',
    'grepSearch',
    'webSearch',
    'fetchUrl',
    'libraryDocs',
    'analyzeViewport',
    'scorePreview',
    'validateComposition',
    'checkConsistency',
    'illustrate',
  ];

  it('exposes every capability every agent is supposed to have', () => {
    for (const name of REQUIRED) {
      expect(coreAgentTools).toHaveProperty(name);
    }
  });

  it('classifies every exposed core tool, with no stale policy rows', () => {
    const drift = policyDrift(coreToolPolicies, Object.keys(coreAgentTools));
    expect(drift.unclassified).toEqual([]);
    expect(drift.stale).toEqual([]);
  });

  it('keeps illustration metered for copilots and present for chat', () => {
    expect(coreToolPolicies.illustrate?.capability).toBe('cost');
    expect(chatToolPolicies.illustrate?.capability).toBe('cost');
    expect(chatToolPolicies.illustrate?.approval).toBe('not-applicable');
  });

  it('tells agents the tools exist, not just that they are wired', () => {
    for (const name of [
      'getProjectContext',
      'webSearch',
      'analyzeViewport',
      'illustrate',
    ]) {
      expect(CORE_AGENT_GUIDE).toContain(name);
    }
  });
});

describe('SVG sanitization', () => {
  it('removes scripts, event handlers and external references', () => {
    const result = sanitizeSvg(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
        '<script>alert(1)</script>' +
        '<rect width="10" height="10" onload="steal()" fill="red"/>' +
        '<image href="https://example.com/pixel.png"/>' +
        '<use xlink:href="#ok"/>' +
        '</svg>',
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.svg).not.toContain('<script');
    expect(result.svg).not.toContain('onload');
    expect(result.svg).not.toContain('example.com');
    // Same-document references are legitimate and must survive.
    expect(result.svg).toContain('xlink:href="#ok"');
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('adds the namespace when the model omitted it', () => {
    const result = sanitizeSvg('<svg viewBox="0 0 20 10"></svg>');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(result.width).toBe(20);
    expect(result.height).toBe(10);
  });

  it('rejects non-SVG input', () => {
    const result = sanitizeSvg('<html><body>not art</body></html>');
    expect(result.ok).toBe(false);
  });

  it('strips doctypes and entity declarations before parsing', () => {
    const result = sanitizeSvg(
      '<?xml version="1.0"?>' +
        '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>' +
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
        '<text>&xxe;</text></svg>',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.svg).not.toMatch(/DOCTYPE|ENTITY/i);
    expect(result.svg.startsWith('<svg')).toBe(true);
  });

  it('reads dimensions from width/height and falls back to viewBox', () => {
    expect(svgDimensions('<svg width="640px" height="480px"></svg>')).toEqual({
      width: 640,
      height: 480,
    });
    expect(svgDimensions('<svg viewBox="0 0 320 200"></svg>')).toEqual({
      width: 320,
      height: 200,
    });
  });
});

describe('chart geometry', () => {
  const spec = {
    type: 'bar' as const,
    title: 'Revenue',
    labels: ['Q1', 'Q2', 'Q3'],
    series: [
      { name: 'Product', values: [10, 20, 30] },
      { name: 'Services', values: [5, 10, 15] },
    ],
    xLabel: 'Quarter',
    yLabel: 'USD',
  };

  it('renders a self-contained SVG with labels and legend', () => {
    const svg = renderChartSvg(spec, { width: 800, height: 500 });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('Revenue');
    expect(svg).toContain('Q1');
    expect(svg).toContain('Product');
    expect(svg).toContain('Services');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('Infinity');
  });

  it('renders a pie chart as filled slices with a total', () => {
    const svg = renderChartSvg(
      {
        type: 'pie',
        labels: ['A', 'B', 'C'],
        series: [{ name: 'Share', values: [50, 30, 20] }],
      },
      { width: 600, height: 400, theme: 'dark' },
    );
    expect(svg).toContain('<path');
    expect(svg).toContain('Total');
    expect(svg).toContain('#0b1120');
  });

  it('rejects data that does not line up with its labels', () => {
    expect(() =>
      renderChartSvg(
        {
          type: 'line',
          labels: ['a', 'b'],
          series: [{ name: 'S', values: [1] }],
        },
        { width: 600, height: 400 },
      ),
    ).toThrow(/one value per label/i);
  });

  it('rejects negative values rather than drawing misleading bars', () => {
    expect(() =>
      renderChartSvg(
        {
          type: 'bar',
          labels: ['a'],
          series: [{ name: 'S', values: [-1] }],
        },
        { width: 600, height: 400 },
      ),
    ).toThrow(/non-negative/i);
  });
});

describe('illustrate end-to-end (real sharp rasterization)', () => {
  // The vision review needs a configured model, so these run with
  // `review: false`; the point is that the SVG actually becomes a PNG on disk
  // through the same path the tool uses at runtime.
  it('rasterizes a chart to a real PNG and serves it by URL', async () => {
    const result: any = await (illustrateTool as any).execute({
      brief: 'Quarterly revenue by product and services',
      chart: {
        type: 'bar',
        title: 'Revenue',
        labels: ['Q1', 'Q2'],
        series: [
          { name: 'Product', values: [10, 20] },
          { name: 'Services', values: [5, 9] },
        ],
      },
      width: 800,
      height: 500,
      theme: 'light',
      review: false,
    });

    expect(result.success).toBe(true);
    expect(result.url).toMatch(/^qeda-media:\/\/illustration\/.+\.png$/);
    expect(result.svgUrl).toMatch(/^qeda-media:\/\/illustration\/.+\.svg$/);

    const png = await fs.readFile(result.pngPath);
    // PNG signature.
    expect([...png.subarray(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(png.byteLength).toBeGreaterThan(1000);
    expect(result.width).toBe(800);
    expect(result.height).toBe(500);

    const svg = await fs.readFile(result.svgPath, 'utf8');
    expect(svg).toContain('Revenue');
    expect(result.reviewed).toBe(false);
  });

  it('refuses both-or-neither input modes without writing a file', async () => {
    const neither: any = await (illustrateTool as any).execute({
      brief: 'Nothing at all',
      width: 400,
      height: 300,
      theme: 'light',
      review: false,
    });
    expect(neither.success).toBe(false);
    expect(neither.error).toMatch(/Pass `svg`.*or `chart`/);

    const both: any = await (illustrateTool as any).execute({
      brief: 'Both modes',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
      chart: {
        type: 'pie',
        labels: ['a'],
        series: [{ name: 'S', values: [1] }],
      },
      width: 400,
      height: 300,
      theme: 'light',
      review: false,
    });
    expect(both.success).toBe(false);
    expect(both.error).toMatch(/not both/i);
  });
});

describe('illustration media host', () => {
  // jsdom has no fetch Request; the allow-list checks happen before any header
  // or body handling, so a minimal stand-in is enough to prove them.
  const request = (url: string) =>
    ({
      url,
      method: 'GET',
      headers: { get: () => null },
    }) as unknown as Request;

  it('refuses path traversal and non-illustration filenames', async () => {
    const globals = globalThis as unknown as { Response?: unknown };
    const saved = globals.Response;
    // The allow-list rejects before any body/header work, so a status-only
    // stand-in is enough (jsdom provides neither Response nor Headers).
    globals.Response = class {
      status: number;
      constructor(_body: unknown, init?: { status?: number }) {
        this.status = init?.status ?? 200;
      }
    };
    try {
      expect(
        (
          await serveIllustration(
            request('qeda-media://illustration/..%2Fsecret.png'),
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await serveIllustration(
            request('qeda-media://illustration/ill-1.html'),
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await serveIllustration(
            request('qeda-media://illustration/..%2F..%2Fsettings.json'),
          )
        ).status,
      ).toBe(404);
    } finally {
      globals.Response = saved;
    }
  });
});

describe('illustration tool card', () => {
  it('shows the rendered image, editable source and the vision review', () => {
    const node = renderSpecializedTool('illustrate', {
      success: true,
      mode: 'chart',
      width: 800,
      height: 500,
      brief: 'Quarterly revenue by product and services',
      url: 'qeda-media://illustration/ill-1.png',
      svgUrl: 'qeda-media://illustration/ill-1.svg',
      reviewed: true,
      review: {
        score: 0.82,
        model: 'vision-test',
        issues: ['Legend overlaps the last bar'],
        strengths: ['Bars match their labels'],
        suggestions: ['Move the legend above the plot'],
      },
    });

    expect(node).not.toBeNull();
    const html = renderToStaticMarkup(<>{node}</>);
    expect(html).toContain('qeda-media://illustration/ill-1.png');
    expect(html).toContain('qeda-media://illustration/ill-1.svg');
    expect(html).toContain('82% match');
    expect(html).toContain('Legend overlaps the last bar');
    expect(html).toContain('Quarterly revenue by product and services');
  });

  it('falls back to the generic card for a failed call', () => {
    expect(
      renderSpecializedTool('illustrate', {
        success: false,
        error: 'svg must be a complete SVG document',
      }),
    ).toBeNull();
  });
});
