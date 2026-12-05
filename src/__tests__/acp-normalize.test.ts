import type { SessionUpdate } from '@agentclientprotocol/sdk';
import {
  AGENT_MESSAGE_ID,
  normalizeSessionUpdate,
  toolPaths,
} from '../lib/acp/normalize';

const call = {
  toolCallId: 'tool-1',
  title: 'Edit src/app.ts',
  name: 'edit_file',
  kind: 'edit' as const,
  status: 'pending' as const,
  locations: [{ path: '/repo/src/app.ts', line: 1 }],
  rawInput: { path: 'src/app.ts', content: 'x' },
};

describe('normalizeSessionUpdate', () => {
  it('streams agent text with the protocol message id', () => {
    const update: SessionUpdate = {
      sessionUpdate: 'agent_message_chunk',
      messageId: 'msg-7',
      content: { type: 'text', text: 'Done' },
    };

    expect(normalizeSessionUpdate(update)).toEqual([
      { type: 'text-delta', messageId: 'msg-7', delta: 'Done' },
    ]);
  });

  it('falls back to a stable message id and drops empty chunks', () => {
    expect(
      normalizeSessionUpdate({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'hi' },
      }),
    ).toEqual([
      { type: 'text-delta', messageId: AGENT_MESSAGE_ID, delta: 'hi' },
    ]);
    expect(
      normalizeSessionUpdate({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: '' },
      }),
    ).toEqual([]);
  });

  it('drops the agent echo of the user prompt', () => {
    expect(
      normalizeSessionUpdate({
        sessionUpdate: 'user_message_chunk',
        content: { type: 'text', text: 'Fix it' },
      }),
    ).toEqual([]);
  });

  it('turns a tool call into start, input, and touched-file events', () => {
    expect(
      normalizeSessionUpdate({ sessionUpdate: 'tool_call', ...call }),
    ).toEqual([
      {
        type: 'tool-started',
        callId: 'tool-1',
        name: 'edit_file',
        title: 'Edit src/app.ts',
        kind: 'edit',
        input: { path: 'src/app.ts', content: 'x' },
      },
      {
        type: 'tool-input',
        callId: 'tool-1',
        input: { path: 'src/app.ts', content: 'x' },
      },
      { type: 'file-changed', path: '/repo/src/app.ts' },
    ]);
  });

  it('reports completed and failed tool updates at the right severity', () => {
    expect(
      normalizeSessionUpdate({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tool-1',
        status: 'completed',
        content: [
          {
            type: 'content',
            content: { type: 'text', text: 'Applied 2 edits' },
          },
        ],
      }),
    ).toEqual([
      { type: 'tool-completed', callId: 'tool-1', output: 'Applied 2 edits' },
    ]);

    expect(
      normalizeSessionUpdate({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tool-2',
        status: 'failed',
        rawOutput: 'Permission denied',
      }),
    ).toEqual([
      { type: 'tool-failed', callId: 'tool-2', error: 'Permission denied' },
    ]);
  });

  it('reports in-progress tool updates as progress, not completion', () => {
    expect(
      normalizeSessionUpdate({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'tool-1',
        status: 'in_progress',
        title: 'Running tests',
      }),
    ).toEqual([
      { type: 'tool-progress', callId: 'tool-1', title: 'Running tests' },
    ]);
  });

  it('maps ACP plan statuses onto the builder plan vocabulary', () => {
    const events = normalizeSessionUpdate({
      sessionUpdate: 'plan',
      entries: [
        { content: 'Read code', priority: 'high', status: 'completed' },
        { content: 'Write fix', priority: 'medium', status: 'in_progress' },
        { content: 'Test', priority: 'low', status: 'pending' },
      ],
    });

    expect(events).toEqual([
      {
        type: 'plan',
        entries: [
          {
            id: 'acp-plan-1',
            title: 'Read code',
            status: 'done',
            priority: 'high',
          },
          {
            id: 'acp-plan-2',
            title: 'Write fix',
            status: 'in-progress',
            priority: 'medium',
          },
          {
            id: 'acp-plan-3',
            title: 'Test',
            status: 'pending',
            priority: 'low',
          },
        ],
      },
    ]);
  });

  it('collects diff paths alongside location hints', () => {
    expect(
      toolPaths({
        locations: [{ path: '/repo/a.ts' }],
        content: [
          {
            type: 'diff',
            path: '/repo/b.ts',
            oldText: null,
            newText: 'new',
          },
        ],
      }),
    ).toEqual(['/repo/a.ts', '/repo/b.ts']);
  });
});
