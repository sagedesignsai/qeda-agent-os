import { Readable, Writable, PassThrough } from 'node:stream';
import * as acp from '@agentclientprotocol/sdk';
import { AcpClient } from '../lib/acp/client';
import type { AcpEvent } from '../lib/acp/types';
import type {
  AcpTransport,
  AcpTransportConnection,
} from '../lib/acp/transport';

jest.mock('@agentclientprotocol/sdk', () => ({
  PROTOCOL_VERSION: 1,
  methods: {
    agent: {
      initialize: 'initialize',
      session: { cancel: 'session/cancel' },
    },
    client: {
      session: {
        update: 'session/update',
        requestPermission: 'session/request_permission',
      },
    },
  },
  ndJsonStream: jest.fn(),
  client: jest.fn(),
}));

type PermissionHandler = (request: {
  params: {
    options: Array<{ optionId: string; name: string; kind: 'allow_once' }>;
    toolCall: {
      toolCallId: string;
      title: string;
      kind: 'edit';
      locations: Array<{ path: string }>;
    };
  };
  requestId: string;
}) => Promise<unknown>;

function fakeTransport() {
  const close = jest.fn();
  const open = jest.fn(async (): Promise<AcpTransportConnection> => ({
    input: Writable.toWeb(new PassThrough()) as WritableStream<Uint8Array>,
    output: Readable.toWeb(new PassThrough()) as ReadableStream<Uint8Array>,
    exited: new Promise(() => {}),
    close,
  }));
  const transport: AcpTransport = { label: 'fake-agent acp', open };
  return { transport, close };
}

describe('AcpClient', () => {
  let events: AcpEvent[];
  let permissionHandler: PermissionHandler | undefined;
  let activeSession: {
    sessionId: string;
    prompt: jest.Mock;
    nextUpdate: jest.Mock;
    dispose: jest.Mock;
  };
  let connection: {
    agent: {
      request: jest.Mock;
      buildSession: jest.Mock;
      notify: jest.Mock;
    };
    closed: Promise<void>;
    close: jest.Mock;
  };

  beforeEach(() => {
    events = [];
    permissionHandler = undefined;

    activeSession = {
      sessionId: 'acp-session-1',
      prompt: jest.fn(async () => ({ stopReason: 'end_turn' })),
      nextUpdate: jest.fn(() => new Promise(() => {})),
      dispose: jest.fn(),
    };

    connection = {
      agent: {
        request: jest.fn().mockResolvedValue({}),
        buildSession: jest.fn(() => ({
          start: jest.fn().mockResolvedValue(activeSession),
        })),
        notify: jest.fn().mockResolvedValue(undefined),
      },
      closed: new Promise(() => {}),
      close: jest.fn(),
    };

    const builder: {
      onNotification: jest.Mock;
      onRequest: jest.Mock;
      connect: jest.Mock;
    } = {
      onNotification: jest.fn(),
      onRequest: jest.fn(),
      connect: jest.fn(() => connection),
    };
    builder.onNotification.mockReturnValue(builder);
    builder.onRequest.mockImplementation(
      (_method: unknown, handler: PermissionHandler) => {
        permissionHandler = handler;
        return builder;
      },
    );
    jest.mocked(acp.client).mockReturnValue(builder as never);
    jest.mocked(acp.ndJsonStream).mockReturnValue({} as never);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  function createClient(): AcpClient {
    return new AcpClient({
      transport: fakeTransport().transport,
      onEvent: (event) => events.push(event),
    });
  }

  it('initializes ACP and opens a session in the given cwd', async () => {
    const client = createClient();
    await client.start('/repo/worktree');

    expect(acp.client).toHaveBeenCalledWith({ name: 'Qeda' });
    expect(connection.agent.request).toHaveBeenCalledWith(
      'initialize',
      expect.objectContaining({
        protocolVersion: 1,
        clientInfo: expect.objectContaining({ name: 'Qeda' }),
      }),
    );
    expect(connection.agent.buildSession).toHaveBeenCalledWith(
      '/repo/worktree',
    );
    expect(client.sessionId).toBe('acp-session-1');
    expect(client.status).toBe('ready');
    expect(events).toEqual([
      { type: 'status', status: 'starting' },
      { type: 'status', status: 'ready' },
    ]);
  });

  it('holds a permission request until an allowed option is selected', async () => {
    const client = createClient();
    await client.start('/repo');

    const response = permissionHandler!({
      requestId: 'permission-1',
      params: {
        toolCall: {
          toolCallId: 'tool-1',
          title: 'Read package.json',
          kind: 'edit',
          locations: [{ path: '/repo/package.json' }],
        },
        options: [
          { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        ],
      },
    });

    expect(events.at(-1)).toEqual({
      type: 'permission',
      request: {
        id: 'permission-1',
        title: 'Read package.json',
        toolCallId: 'tool-1',
        kind: 'edit',
        locations: ['/repo/package.json'],
        options: [
          { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        ],
      },
    });

    expect(() =>
      client.respondToPermission('permission-1', 'not-an-option'),
    ).toThrow('The selected permission option is invalid.');

    client.respondToPermission('permission-1', 'allow-once');
    await expect(response).resolves.toEqual({
      outcome: { outcome: 'selected', optionId: 'allow-once' },
    });
    expect(events.at(-1)).toEqual({
      type: 'permission-resolved',
      requestId: 'permission-1',
      decision: 'selected',
    });
  });

  it('resolves a rejected permission as a cancellation', async () => {
    const client = createClient();
    await client.start('/repo');

    const response = permissionHandler!({
      requestId: 'permission-2',
      params: {
        toolCall: {
          toolCallId: 'tool-2',
          title: 'Run tests',
          kind: 'edit',
          locations: [],
        },
        options: [
          { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
        ],
      },
    });
    client.respondToPermission('permission-2');

    await expect(response).resolves.toEqual({
      outcome: { outcome: 'cancelled' },
    });
  });

  it('runs one prompt turn and reports its stop reason', async () => {
    const client = createClient();
    await client.start('/repo');
    events.length = 0;

    const response = await client.prompt('Fix the build');

    expect(activeSession.prompt).toHaveBeenCalledWith('Fix the build');
    expect(response).toEqual({ stopReason: 'end_turn' });
    expect(events).toEqual([
      { type: 'status', status: 'running' },
      {
        type: 'status',
        status: 'ready',
        message: 'Turn finished: end_turn.',
      },
    ]);
  });

  it('forwards a cancel notification with the session id', async () => {
    const client = createClient();
    await client.start('/repo');
    await client.cancel();

    expect(connection.agent.notify).toHaveBeenCalledWith('session/cancel', {
      sessionId: 'acp-session-1',
    });
  });

  it('stops the session, disposes routing, and closes the transport', async () => {
    const { transport, close } = fakeTransport();
    const client = new AcpClient({
      transport,
      onEvent: (event) => events.push(event),
    });
    await client.start('/repo');
    await client.stop();

    expect(activeSession.dispose).toHaveBeenCalled();
    expect(connection.close).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
    expect(client.status).toBe('stopped');
  });
});
