/**
 * __tests__/motion-preview.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Tests for Motion still-frame preview protocol, tool, and media host.
 */

import { existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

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
  MotionExportProtocolError,
  parseMotionPreviewFrame,
} from '../lib/motion/export/protocol';
import { createMotionVerifyTool } from '../main/tools/motion-verify-tool';
import { createBlankMotionDocument } from '../lib/motion/defaults';
import { serveMotionPreview } from '../main/media/motion-preview';
import { MotionRenderHost } from '../main/motion/render-host';

const makePreviewPng = () =>
  sharp({
    create: {
      width: 960,
      height: 540,
      channels: 4,
      background: { r: 8, g: 12, b: 20, alpha: 1 },
    },
  })
    .png()
    .toBuffer();

describe('parseMotionPreviewFrame', () => {
  it('accepts a valid preview frame payload', () => {
    const parsed = parseMotionPreviewFrame({
      jobId: 'rnd_abc123',
      data: new Uint8Array([137, 80, 78, 71]),
      width: 960,
      height: 540,
    });
    expect(parsed.jobId).toBe('rnd_abc123');
    expect(parsed.width).toBe(960);
    expect(parsed.height).toBe(540);
  });

  it('rejects invalid job ids, empty buffers, and out-of-range dimensions', () => {
    expect(() =>
      parseMotionPreviewFrame({
        jobId: 'bad-id',
        data: new Uint8Array([1]),
        width: 100,
        height: 100,
      }),
    ).toThrow(MotionExportProtocolError);

    expect(() =>
      parseMotionPreviewFrame({
        jobId: 'rnd_abc123',
        data: new Uint8Array([]),
        width: 100,
        height: 100,
      }),
    ).toThrow(MotionExportProtocolError);

    expect(() =>
      parseMotionPreviewFrame({
        jobId: 'rnd_abc123',
        data: new Uint8Array([1]),
        width: 0,
        height: 100,
      }),
    ).toThrow(MotionExportProtocolError);
  });
});

describe('renderMotionPreview tool', () => {
  const baseContext = {
    getDocument: () => createBlankMotionDocument(),
    apply: () => ({ applied: 0, warnings: [] }) as never,
  };

  it('returns an unavailable error when no render host is wired', async () => {
    const { renderMotionPreview } = createMotionVerifyTool(baseContext);
    const result = await renderMotionPreview.execute!(
      {},
      { toolCallId: 'p-1', messages: [], context: undefined as never },
    );
    expect(result).toEqual(
      expect.objectContaining({
        success: false,
        available: false,
      }),
    );
  });

  it('returns preview metadata from host stub and enforces a per-turn cap of 6', async () => {
    const renderPreview = jest.fn(async (req) => ({
      url: 'qeda-media://motion-preview/proj-1/rnd_1.png',
      width: req.width ?? 960,
      height: 540,
      sceneId: req.sceneId ?? 'scene-1',
      time: req.time ?? 0,
    }));

    const { renderMotionPreview } = createMotionVerifyTool({
      ...baseContext,
      renderPreview,
    });

    for (let i = 0; i < 6; i++) {
      const res = await renderMotionPreview.execute!(
        { time: i * 0.5 },
        { toolCallId: `p-${i}`, messages: [], context: undefined as never },
      );
      expect(res).toEqual(
        expect.objectContaining({
          success: true,
          available: true,
          url: 'qeda-media://motion-preview/proj-1/rnd_1.png',
        }),
      );
    }

    const seventh = await renderMotionPreview.execute!(
      { time: 3 },
      { toolCallId: 'p-7', messages: [], context: undefined as never },
    );
    expect(seventh).toEqual(
      expect.objectContaining({
        success: false,
        available: true,
      }),
    );
    expect(renderPreview).toHaveBeenCalledTimes(6);
  });
});

describe('MotionRenderHost still-frame lifecycle', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'motion-render-host-test-'));
    (app as unknown as { __setUserData: (d: string) => void }).__setUserData(tmpDir);
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeHost() {
    let senderId = 77;
    let loadedUrl = '';
    const window = {
      webContents: {
        id: senderId,
        on: jest.fn(),
      },
      on: jest.fn(),
      isDestroyed: () => false,
      destroy: jest.fn(),
      loadURL: jest.fn(async (url: string) => {
        loadedUrl = url;
      }),
    };
    const host = new MotionRenderHost({
      jobs: {} as never,
      mainWindow: () => null,
      loadUrl: (jobId) => `file:///motion-render.html?job=${jobId}`,
      createWindow: () => window as never,
    });
    return {
      host,
      window,
      getJobId: () => new URL(loadedUrl).searchParams.get('job')!,
      senderId,
    };
  }

  it('writes a valid PNG atomically and resolves with a local media URL', async () => {
    const { host, getJobId, senderId } = makeHost();
    const pending = host.startStill({
      projectId: 'proj-1',
      document: createBlankMotionDocument(),
    });
    await Promise.resolve();
    const jobId = getJobId();
    await host.completeStill(
      {
        jobId,
        data: new Uint8Array(await makePreviewPng()),
        width: 960,
        height: 540,
      },
      senderId,
    );

    const result = await pending;
    expect(result.url).toBe(`qeda-media://motion-preview/proj-1/${jobId}.png`);
    expect(existsSync(result.filePath)).toBe(true);
    expect(existsSync(`${result.filePath}.tmp`)).toBe(false);
  });

  it('rejects the pending preview when the output directory cannot be created', async () => {
    mkdirSync(path.join(tmpDir, 'motion-previews'), { recursive: true });
    writeFileSync(path.join(tmpDir, 'motion-previews', 'proj-1'), 'not a directory');
    const { host, getJobId, senderId } = makeHost();
    const pending = host.startStill({
      projectId: 'proj-1',
      document: createBlankMotionDocument(),
    });
    const pendingRejection = pending.catch((error: unknown) => error);
    await Promise.resolve();

    await expect(
      host.completeStill(
        {
          jobId: getJobId(),
          data: new Uint8Array(await makePreviewPng()),
          width: 960,
          height: 540,
        },
        senderId,
      ),
    ).rejects.toMatchObject({ code: 'MOTION_PREVIEW_WRITE_FAILED' });
    await expect(pendingRejection).resolves.toMatchObject({
      code: 'MOTION_PREVIEW_WRITE_FAILED',
    });
  });

  it('rejects malformed PNG data instead of leaving the preview pending', async () => {
    const { host, getJobId, senderId } = makeHost();
    const pending = host.startStill({
      projectId: 'proj-1',
      document: createBlankMotionDocument(),
    });
    const pendingRejection = pending.catch((error: unknown) => error);
    await Promise.resolve();

    await expect(
      host.completeStill(
        {
          jobId: getJobId(),
          data: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
          width: 960,
          height: 540,
        },
        senderId,
      ),
    ).rejects.toMatchObject({ code: 'MOTION_PREVIEW_FRAME_INVALID' });
    await expect(pendingRejection).resolves.toMatchObject({
      code: 'MOTION_PREVIEW_FRAME_INVALID',
    });
  });
});

describe('serveMotionPreview media host allow-list', () => {
  let tmpDir: string;
  const origResponse = globalThis.Response;
  const origHeaders = globalThis.Headers;

  beforeAll(() => {
    class TestHeaders {
      private values = new Map<string, string>();
      constructor(init?: Record<string, string>) {
        if (init) {
          for (const [k, v] of Object.entries(init)) this.values.set(k.toLowerCase(), String(v));
        }
      }
      set(k: string, v: string) { this.values.set(k.toLowerCase(), v); }
      get(k: string) { return this.values.get(k.toLowerCase()) ?? null; }
    }
    class TestResponse {
      status: number;
      headers: TestHeaders;
      body: unknown;
      constructor(body?: unknown, init?: { status?: number; headers?: Record<string, string> }) {
        this.status = init?.status ?? 200;
        this.headers = new TestHeaders(init?.headers);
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
    tmpDir = mkdtempSync(path.join(os.tmpdir(), 'motion-preview-test-'));
    (app as unknown as { __setUserData: (d: string) => void }).__setUserData(tmpDir);
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('serves allow-listed PNG files and rejects traversal or non-PNG paths', async () => {
    const previewDir = path.join(tmpDir, 'motion-previews', 'proj-1');
    mkdirSync(previewDir, { recursive: true });
    writeFileSync(path.join(previewDir, 'rnd_abc.png'), Buffer.from([137, 80, 78, 71]));

    const okRes = await serveMotionPreview(
      makeReq('qeda-media://motion-preview/proj-1/rnd_abc.png'),
    );
    expect(okRes.status).toBe(200);

    const badExt = await serveMotionPreview(
      makeReq('qeda-media://motion-preview/proj-1/rnd_abc.txt'),
    );
    expect(badExt.status).toBe(404);

    const traversal = await serveMotionPreview(
      makeReq('qeda-media://motion-preview/proj-1/..%2Fsecret.png'),
    );
    expect(traversal.status).toBe(404);

    const extraSegment = await serveMotionPreview(
      makeReq('qeda-media://motion-preview/proj-1/sub/rnd_abc.png'),
    );
    expect(extraSegment.status).toBe(404);
  });
});
