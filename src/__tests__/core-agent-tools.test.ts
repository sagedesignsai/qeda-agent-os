/**
 * __tests__/core-agent-tools.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Tests for the shared core toolkit (`tools/core.ts`) and `qeda-media://illustration`.
 */

import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

jest.mock('electron', () => {
  let userData = '';
  return {
    app: {
      getPath: (name: string) => (name === 'userData' ? userData : os.tmpdir()),
      __setUserData: (dir: string) => {
        userData = dir;
      },
    },
  };
});

import { app } from 'electron';
import {
  buildChartSvg,
  coreAgentTools,
  generateGraphicTool,
  illustrateTool,
  sanitizeSvg,
} from '../main/tools/core';
import { proposeGraphicConceptsTool } from '../main/tools/graphic-concepts';
import { coreToolPolicies } from '../main/tools/policies/core';
import { policyDrift } from '../main/tools/capability';
import { serveIllustration } from '../main/media/illustration';

describe('coreToolPolicies', () => {
  it('classifies every coreAgentTools entry with zero drift', () => {
    const drift = policyDrift(coreToolPolicies, Object.keys(coreAgentTools));
    expect(drift.unclassified).toEqual([]);
    expect(drift.stale).toEqual([]);
  });
});

describe('sanitizeSvg', () => {
  it('strips scripts, event handlers, foreignObject, and external hrefs', () => {
    const dirty = `<svg width="100" height="100" onload="alert(1)">
      <script>evil()</script>
      <foreignObject><div>hi</div></foreignObject>
      <a href="javascript:alert(2)"><rect width="10" height="10" onclick="steal()" /></a>
      <image href="https://evil.example/x.png" />
      <circle cx="50" cy="50" r="20" fill="#6366f1" />
    </svg>`;
    const clean = sanitizeSvg(dirty);
    expect(clean).not.toMatch(/<script/i);
    expect(clean).not.toMatch(/<foreignObject/i);
    expect(clean).not.toMatch(/onload=/i);
    expect(clean).not.toMatch(/onclick=/i);
    expect(clean).not.toMatch(/javascript:/i);
    expect(clean).not.toMatch(/https:\/\/evil\.example/i);
    expect(clean).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(clean).toContain('<circle');
  });

  it('rejects non-SVG markup', () => {
    expect(() => sanitizeSvg('<div>not svg</div>')).toThrow(/<svg>/i);
  });

  it('rejects doctypes and strips CSS-based references', () => {
    expect(() =>
      sanitizeSvg('<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg></svg>'),
    ).toThrow(/doctype|entity/i);

    const clean = sanitizeSvg(
      '<svg><style>@import url(https://evil.example/a.css);</style>' +
        '<rect style="fill:url(https://evil.example/x.svg#shape)" fill="red" /></svg>',
    );
    expect(clean).not.toMatch(/<style/i);
    expect(clean).not.toMatch(/style=/i);
    expect(clean).not.toMatch(/evil\.example/i);
    expect(clean).toContain('fill="red"');
  });
});

describe('illustrateTool', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'core-illustrate-test-'));
    (app as unknown as { __setUserData: (d: string) => void }).__setUserData(tmpDir);
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('generates and rasterizes a deterministic bar chart to PNG via sharp', async () => {
    const result = (await illustrateTool.execute!(
      {
        title: 'Q1 Revenue',
        chart: {
          kind: 'bar',
          labels: ['Jan', 'Feb', 'Mar'],
          values: [12, 19, 25],
          unit: 'k',
        },
        width: 400,
        height: 240,
      },
      { toolCallId: 'ill-1', messages: [], context: undefined as never },
    )) as { success: boolean; url: string; svgUrl: string };

    expect(result.success).toBe(true);
    expect(result.url).toMatch(/^qeda-media:\/\/illustration\/ill_[a-f0-9]+\.png$/);
    expect(result.svgUrl).toMatch(/^qeda-media:\/\/illustration\/ill_[a-f0-9]+\.svg$/);

    const pngName = result.url.split('/').pop()!;
    expect(existsSync(path.join(tmpDir, 'illustrations', pngName))).toBe(true);
  });

  it('builds line chart SVG cleanly', () => {
    const svg = buildChartSvg(
      { kind: 'line', labels: ['A', 'B'], values: [10, 30] },
      320,
      200,
      'Growth',
    );
    expect(svg).toContain('<polyline');
    expect(svg).toContain('Growth');
  });
});

describe('generateGraphic project scope', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'core-graphic-scope-test-'));
    (app as unknown as { __setUserData: (d: string) => void }).__setUserData(tmpDir);
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('rejects malformed project ids instead of writing to a sanitized project', async () => {
    const result = (await generateGraphicTool.execute!(
      {
        projectId: 'project/other',
        title: 'Scoped graphic',
        kind: 'diagram',
        svg: '<svg><circle cx="10" cy="10" r="5"/></svg>',
        width: 128,
      },
      { toolCallId: 'graphic-scope', messages: [], context: undefined as never },
    )) as { success: boolean; error?: string };

    expect(result).toEqual({ success: false, error: 'Invalid projectId.' });
    expect(existsSync(path.join(tmpDir, 'projects', 'projectother'))).toBe(false);
  });
});

describe('proposeGraphicConceptsTool', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'graphic-concepts-test-'));
    (app as unknown as { __setUserData: (d: string) => void }).__setUserData(tmpDir);
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('renders exactly three distinct concepts as temporary previews, not project assets', async () => {
    const result = (await proposeGraphicConceptsTool.execute!(
      {
        projectId: 'sonic-genius',
        title: 'Sonic Genius archive mark',
        concepts: [
          { id: 'concept-a', name: 'Signal cut', direction: 'A sharp signal motif.', svg: '<svg width="200" height="200" viewBox="0 0 200 200"><path fill="#be3144" d="M20 100h45l20-60 35 120 20-60h40v16h-50l-10 30-35-110-20 80H20z"/></svg>' },
          { id: 'concept-b', name: 'Sleeve relic', direction: 'A worn archival seal.', svg: '<svg width="200" height="200" viewBox="0 0 200 200"><circle cx="100" cy="100" r="76" fill="#111"/><circle cx="100" cy="100" r="64" fill="none" stroke="#be3144" stroke-width="5"/><path fill="#f4f0e8" d="M60 95h80v10H60z"/></svg>' },
          { id: 'concept-c', name: 'Night index', direction: 'An asymmetric catalog glyph.', svg: '<svg width="200" height="200" viewBox="0 0 200 200"><path fill="#be3144" d="M30 30h140v28H58v84h112v28H30z"/><path fill="#f4f0e8" d="M78 78h92v28H78z"/></svg>' },
        ],
      },
      { toolCallId: 'concepts-1', messages: [], context: undefined as never },
    )) as { success: boolean; concepts: Array<{ previewId: string; previewUrl: string; svg: string }> };

    expect(result.success).toBe(true);
    expect(result.concepts).toHaveLength(3);
    expect(new Set(result.concepts.map((concept) => concept.svg)).size).toBe(3);
    for (const concept of result.concepts) {
      expect(existsSync(path.join(tmpDir, 'graphic-previews', 'sonic-genius', `${concept.previewId}.png`))).toBe(true);
      expect(concept.previewUrl).toContain(`/preview/sonic-genius/${concept.previewId}.png`);
    }
    expect(existsSync(path.join(tmpDir, 'projects', 'sonic-genius', 'graphics'))).toBe(false);
  });
});

describe('serveIllustration media host allow-list', () => {
  let tmpDir: string;
  const origResponse = globalThis.Response;
  const origHeaders = globalThis.Headers;

  beforeAll(() => {
    class TestHeaders {
      private values = new Map<string, string>();
      set(k: string, v: string) { this.values.set(k.toLowerCase(), v); }
      get(k: string) { return this.values.get(k.toLowerCase()) ?? null; }
    }
    class TestResponse {
      status: number;
      headers: TestHeaders;
      body: unknown;
      constructor(body?: unknown, init?: { status?: number; headers?: Record<string, string> }) {
        this.status = init?.status ?? 200;
        this.headers = new TestHeaders();
        if (init?.headers) {
          for (const [k, v] of Object.entries(init.headers)) this.headers.set(k, v);
        }
        this.body = body;
      }
    }
    (globalThis as Record<string, unknown>).Headers = TestHeaders;
    (globalThis as Record<string, unknown>).Response = TestResponse;
  });

  afterAll(() => {
    (globalThis as Record<string, unknown>).Response = origResponse;
    (globalThis as Record<string, unknown>).Headers = origHeaders;
  });

  const makeReq = (url: string) =>
    ({ url, method: 'GET', headers: new (globalThis.Headers as unknown as { new (): Headers })() }) as unknown as Request;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'ill-media-test-'));
    (app as unknown as { __setUserData: (d: string) => void }).__setUserData(tmpDir);
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves allow-listed .png/.svg and rejects traversal or other extensions', async () => {
    const dir = path.join(tmpDir, 'illustrations');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'ill_1234.png'), Buffer.from([137, 80, 78, 71]));

    expect((await serveIllustration(makeReq('qeda-media://illustration/ill_1234.png'))).status).toBe(200);
    expect((await serveIllustration(makeReq('qeda-media://illustration/ill_1234.txt'))).status).toBe(404);
    expect((await serveIllustration(makeReq('qeda-media://illustration/..%2Fsecret.png'))).status).toBe(404);
  });

  it('serves only allow-listed staged graphic previews', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const dir = path.join(tmpDir, 'graphic-previews', 'sonic-genius');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${id}.png`), Buffer.from([137, 80, 78, 71]));

    expect(
      (await serveIllustration(makeReq(`qeda-media://illustration/preview/sonic-genius/${id}.png`))).status,
    ).toBe(200);
    expect(
      (await serveIllustration(makeReq('qeda-media://illustration/preview/sonic-genius/../../secret.png'))).status,
    ).toBe(404);
  });
});
