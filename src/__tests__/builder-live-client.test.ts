import net from 'node:net';
import { BlenderLiveClient } from '@/main/blender/live/client';

type FakeServer = {
  server: net.Server;
  port: number;
  requests: Array<{ type: string; params: Record<string, unknown> }>;
  close: () => Promise<void>;
};

async function startServer(
  handler: (request: { type: string; params: Record<string, unknown> }, socket: net.Socket) => void,
): Promise<FakeServer> {
  const requests: FakeServer['requests'] = [];
  const server = net.createServer((socket) => {
    let buffer = '';
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      try {
        const request = JSON.parse(buffer) as {
          type: string;
          params: Record<string, unknown>;
        };
        buffer = '';
        requests.push(request);
        handler(request, socket);
      } catch {
        // wait for more data
      }
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Fake server has no port.');
  }
  return {
    server,
    port: address.port,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

describe('BlenderLiveClient', () => {
  it('sends a command and returns its success result', async () => {
    const fake = await startServer((request, socket) => {
      if (request.type === 'ping') {
        socket.write(JSON.stringify({ status: 'success', result: { pong: true } }));
      }
    });
    const client = new BlenderLiveClient({ host: '127.0.0.1', port: fake.port });
    try {
      await expect(client.request('ping')).resolves.toEqual({ pong: true });
      expect(fake.requests).toEqual([{ type: 'ping', params: {} }]);
    } finally {
      client.close();
      await fake.close();
    }
  });

  it('rejects an addon error response with its message', async () => {
    const fake = await startServer((_request, socket) => {
      socket.write(JSON.stringify({ status: 'error', message: 'Blender said no' }));
    });
    const client = new BlenderLiveClient({ host: '127.0.0.1', port: fake.port });
    try {
      await expect(client.request('get_scene_info')).rejects.toThrow(
        'Blender said no',
      );
    } finally {
      client.close();
      await fake.close();
    }
  });

  it('serializes overlapping requests', async () => {
    const fake = await startServer((request, socket) => {
      const delay = request.type === 'first' ? 40 : 0;
      setTimeout(() => {
        socket.write(
          JSON.stringify({ status: 'success', result: { type: request.type } }),
        );
      }, delay);
    });
    const client = new BlenderLiveClient({ host: '127.0.0.1', port: fake.port });
    try {
      const first = client.request('first');
      const second = client.request('second');
      await expect(Promise.all([first, second])).resolves.toEqual([
        { type: 'first' },
        { type: 'second' },
      ]);
      // The second command must not reach the socket before the first reply.
      expect(fake.requests.map((request) => request.type)).toEqual([
        'first',
        'second',
      ]);
    } finally {
      client.close();
      await fake.close();
    }
  });

  it('reports a helpful error when Blender is not running', async () => {
    // Allocate a port, then close the listener so nothing is there.
    const fake = await startServer(() => undefined);
    const port = fake.port;
    await fake.close();
    const client = new BlenderLiveClient({ host: '127.0.0.1', port });
    await expect(client.connect()).rejects.toThrow(/Cannot reach Blender/);
  });
});