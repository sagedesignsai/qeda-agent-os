import fs from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';

import { BlenderLiveService } from '@/main/blender/live/service';

type CaptureRequest = {
  type: string;
  params: Record<string, unknown>;
};

class FakeClient {
  requests: CaptureRequest[] = [];
  captureDelay = 0;
  private captures = 0;

  get captureCount(): number {
    return this.captures;
  }

  get captureParams(): Array<Record<string, unknown>> {
    return this.requests
      .filter((request) => request.type === 'get_viewport_screenshot')
      .map((request) => request.params);
  }

  isConnected(): boolean {
    return true;
  }

  close(): void {
    // no-op
  }

  async request<T>(
    type: string,
    params: Record<string, unknown> = {},
  ): Promise<T> {
    this.requests.push({ type, params });
    if (type === 'get_viewport_screenshot') {
      this.captures += 1;
      if (this.captureDelay > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.captureDelay));
      }
      const filepath = String(params.filepath);
      await fs.mkdir(path.dirname(filepath), { recursive: true });
      await fs.writeFile(filepath, Buffer.from('fake-png'));
      return {
        success: true,
        width: 640,
        height: 360,
        filepath,
        scene: 'Scene',
        method: 'viewport',
      } as T;
    }
    if (type === 'get_world_state_snapshot') {
      return {
        name: 'Scene',
        object_count: 1,
        frame_current: 1,
        frame_start: 1,
        frame_end: 250,
        fps: 24,
        objects: [{ name: 'Cube', type: 'MESH' }],
        camera: null,
      } as T;
    }
    return {} as T;
  }
}

function connectedService(fake: FakeClient): BlenderLiveService {
  const service = new BlenderLiveService();
  // These are runtime-assigned so the test does not need a TCP addon; the
  // service only checks `status` and `client.isConnected()` before a request.
  (service as unknown as { status: unknown }).status = {
    state: 'connected',
    host: '127.0.0.1',
    port: 9876,
  };
  (service as unknown as { client: unknown }).client = fake;
  return service;
}

const SESSION = 'live-service-test';
const SESSION_DIRECTORY = path.join(
  app.getPath('userData'),
  'builder-live',
  SESSION,
);

describe('BlenderLiveService polling cost', () => {
  afterEach(async () => {
    await fs.rm(SESSION_DIRECTORY, { recursive: true, force: true });
  });

  it('coalesces concurrent background viewport polls into one capture', async () => {
    const fake = new FakeClient();
    fake.captureDelay = 25;
    const service = connectedService(fake);

    const first = service.viewport({ sessionId: SESSION, fresh: false });
    const second = service.viewport({ sessionId: SESSION, fresh: false });
    const [a, b] = await Promise.all([first, second]);

    expect(fake.captureCount).toBe(1);
    expect(a).toBe(b);
  });

  it('reuses a recent capture for background polls but not for fresh ones', async () => {
    const fake = new FakeClient();
    const service = connectedService(fake);

    const first = await service.viewport({
      sessionId: SESSION,
      fresh: false,
    });
    const cached = await service.viewport({
      sessionId: SESSION,
      fresh: false,
    });
    expect(cached).toBe(first);
    expect(fake.captureCount).toBe(1);

    const fresh = await service.viewport({
      sessionId: SESSION,
      fresh: true,
    });
    expect(fresh.url).not.toBe(first.url);
    expect(fake.captureCount).toBe(2);
  });

  it('rotates between two frame files instead of writing a new one per poll', async () => {
    const fake = new FakeClient();
    const service = connectedService(fake);

    const first = await service.viewport({ sessionId: SESSION });
    const second = await service.viewport({ sessionId: SESSION });
    const third = await service.viewport({ sessionId: SESSION });

    expect(first.url).toContain('frame-0.png');
    expect(second.url).toContain('frame-1.png');
    expect(third.url).toContain('frame-0.png');

    const files = await fs.readdir(SESSION_DIRECTORY);
    expect(files.sort()).toEqual(['frame-0.png', 'frame-1.png']);
  });

  it('serves a cached snapshot within its max age and refreshes after it', async () => {
    const fake = new FakeClient();
    const service = connectedService(fake);

    const first = await service.snapshot({ maxAgeMs: 5_000 });
    const cached = await service.snapshot({ maxAgeMs: 5_000 });
    expect(cached).toBe(first);
    expect(
      fake.requests.filter(
        (request) => request.type === 'get_world_state_snapshot',
      ),
    ).toHaveLength(1);

    await service.snapshot();
    expect(
      fake.requests.filter(
        (request) => request.type === 'get_world_state_snapshot',
      ),
    ).toHaveLength(2);
  });

  it('joins concurrent snapshot requests', async () => {
    const fake = new FakeClient();
    const service = connectedService(fake);

    const [a, b] = await Promise.all([service.snapshot(), service.snapshot()]);
    expect(a).toBe(b);
    expect(
      fake.requests.filter(
        (request) => request.type === 'get_world_state_snapshot',
      ),
    ).toHaveLength(1);
  });
});
