/**
 * Deterministic offline tests for the headless agent harness.
 *
 * Run with: bun run test:agent
 * No network, no API keys: the chat agent gets an AI SDK MockLanguageModelV4.
 */

import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MockLanguageModelV4 } from 'ai/test';
import { simulateReadableStream } from 'ai';

const TEST_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'qeda-harness-test-'));
process.env.QEDA_HARNESS_USER_DATA = path.join(TEST_ROOT, 'bootstrap-state');
// Keep provider resolution quiet if anything asks for settings.
delete process.env.OPENAI_API_KEY;

let harness: typeof import('../../../src/main/ai/harness/index');
let dbTasks: typeof import('../../../src/main/db/tasks');
let dbClient: typeof import('../../../src/main/db/client');
let shim: typeof import('../../../src/main/ai/harness/electron-shim');

beforeAll(async () => {
  harness = await import('../../../src/main/ai/harness/index.js');
  dbTasks = await import('../../../src/main/db/tasks.js');
  dbClient = await import('../../../src/main/db/client.js');
  shim = await import('../../../src/main/ai/harness/electron-shim.js');
});

afterAll(() => {
  try {
    dbClient.closeDb();
  } catch {
    // ignore
  }
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
});

let caseCounter = 0;
function freshCase(name: string): { stateDir: string; outDir: string } {
  caseCounter += 1;
  const root = path.join(TEST_ROOT, `${caseCounter}-${name}`);
  const stateDir = path.join(root, 'state');
  const outDir = path.join(root, 'out');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });
  harness.setHarnessStateDir(stateDir);
  return { stateDir, outDir };
}

const usage = {
  inputTokens: { total: 12, noCache: 12, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 6, text: 6, reasoning: undefined },
};

type PromptSnapshot = { role: string; text: string };

function promptText(prompt: unknown): PromptSnapshot[] {
  const out: PromptSnapshot[] = [];
  const items = Array.isArray(prompt) ? prompt : [];
  for (const item of items as Array<{ role?: string; content?: unknown }>) {
    const content = item?.content;
    let text = '';
    if (typeof content === 'string') {
      text = content;
    } else if (Array.isArray(content)) {
      text = content
        .map((part) => {
          const p = part as Record<string, unknown>;
          if (p?.type === 'text') return String(p.text ?? '');
          if (p?.type === 'tool-call') {
            return `tool-call:${String(p.toolName)}:${JSON.stringify(p.input)}`;
          }
          if (p?.type === 'tool-result') {
            return `tool-result:${String(p.toolName)}:${JSON.stringify(p.output)}`;
          }
          if (p?.type === 'tool-approval-response') {
            return `tool-approval-response:${JSON.stringify(p)}`;
          }
          return '';
        })
        .join('\n');
    }
    out.push({ role: String(item?.role ?? ''), text });
  }
  return out;
}

function textChunks(text: string) {
  return [
    { type: 'text-start', id: 't1' },
    { type: 'text-delta', id: 't1', delta: text },
    { type: 'text-end', id: 't1' },
    { type: 'finish', finishReason: { unified: 'stop', raw: undefined }, usage },
  ];
}

function toolCallChunks(toolCallId: string, toolName: string, input: unknown) {
  return [
    {
      type: 'tool-call',
      toolCallId,
      toolName,
      input: JSON.stringify(input),
    },
    { type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage },
  ];
}

function errorChunks(message: string) {
  return [{ type: 'error', error: new Error(message) }];
}

/** Queue-driven mock: each model call consumes one response factory. */
function queueModel(
  responses: Array<() => unknown[]>,
  seen: PromptSnapshot[][] = [],
): MockLanguageModelV4 {
  let index = 0;
  return new MockLanguageModelV4({
    doStream: async (options: { prompt?: unknown }) => {
      seen.push(promptText(options?.prompt));
      const build = responses[Math.min(index, responses.length - 1)];
      index += 1;
      return {
        stream: simulateReadableStream({ chunks: build() as never }),
      };
    },
  });
}

describe('headless agent harness (chat)', () => {
  it('runs a text-only turn and writes artifacts', async () => {
    const { stateDir, outDir } = freshCase('text');
    const model = queueModel([() => textChunks('Hello from the headless harness.')]);

    const result = await harness.runHarness({
      prompts: ['Say hello'],
      model,
      stateDir,
      outDir,
      sessionId: 'test-session-text',
    });

    expect(result.ok).toBe(true);
    expect(result.finalText).toBe('Hello from the headless harness.');
    expect(result.requests).toBe(1);
    expect(result.turns).toBe(1);
    expect(result.messages.map((m) => m.role)).toEqual(['user', 'assistant']);

    expect(fs.existsSync(path.join(outDir, 'trace.jsonl'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'state.json'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'messages.json'))).toBe(true);

    const trace = fs
      .readFileSync(path.join(outDir, 'trace.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { type: string });
    const types = trace.map((e) => e.type);
    expect(types).toContain('run-start');
    expect(types).toContain('turn-start');
    expect(types).toContain('request-start');
    expect(types).toContain('text-delta');
    expect(types).toContain('request-end');
    expect(types).toContain('run-end');
    expect(types[trace.length - 1]).toBe('run-end');

    const state = JSON.parse(fs.readFileSync(path.join(outDir, 'state.json'), 'utf8'));
    expect(state.stateDir).toBe(path.resolve(stateDir));
    expect(Array.isArray(state.database.tasks)).toBe(true);

    // Chat adapter persists the session through the real sessions table.
    const session = dbClient
      .getDb()
      .prepare('SELECT id FROM sessions WHERE id = ?')
      .get('test-session-text') as { id?: string } | undefined;
    expect(session?.id).toBe('test-session-text');

    const saved = JSON.parse(fs.readFileSync(path.join(outDir, 'messages.json'), 'utf8'));
    expect(saved[1].parts.some((p: { type: string; text?: string }) => p.type === 'text' && p.text?.includes('Hello'))).toBe(true);
  });

  it('executes a real tool, records state change, and feeds the result to the next step', async () => {
    const { stateDir, outDir } = freshCase('tool');
    const seen: PromptSnapshot[][] = [];
    const model = queueModel(
      [
        () => toolCallChunks('call-1', 'createTask', { title: 'Harness tool task' }),
        () => textChunks('Created the task.'),
      ],
      seen,
    );

    const result = await harness.runHarness({
      prompts: ['Create a task called Harness tool task'],
      model,
      stateDir,
      outDir,
    });

    expect(result.ok).toBe(true);
    expect(result.requests).toBe(1);
    expect(result.finalText).toBe('Created the task.');

    const tasks = (dbClient.getDb().prepare('SELECT * FROM tasks').all() as Array<{ title: string }>);
    expect(tasks.some((t) => t.title === 'Harness tool task')).toBe(true);

    expect(result.events.some((e) => e.type === 'tool-call' && e.toolName === 'createTask')).toBe(true);
    expect(result.events.some((e) => e.type === 'tool-result' && e.toolName === 'createTask')).toBe(true);
    const change = result.events.find((e) => e.type === 'state-change');
    expect(change).toBeTruthy();
    expect(
      (change!.tables as Array<{ table: string; before: number; after: number }>).some(
        (t) => t.table === 'tasks' && t.after === t.before + 1,
      ),
    ).toBe(true);

    // The second model call must include the real tool result.
    expect(seen.length).toBe(2);
    const serialized = JSON.stringify(seen[1]);
    expect(serialized).toContain('Harness tool task');
    expect(serialized).toContain('tool-result');

    const state = JSON.parse(fs.readFileSync(path.join(outDir, 'state.json'), 'utf8'));
    expect(
      state.database.tasks.some((t: { title?: string }) => t.title === 'Harness tool task'),
    ).toBe(true);
  });

  it('runs multiple prompts as turns, rebuilds the agent, and carries history forward', async () => {
    const { stateDir, outDir } = freshCase('multi-turn');
    const seen: PromptSnapshot[][] = [];
    const model = queueModel(
      [() => textChunks('First reply.'), () => textChunks('Second reply.')],
      seen,
    );

    const result = await harness.runHarness({
      prompts: ['First prompt', 'Second prompt'],
      model,
      stateDir,
      outDir,
      sessionId: 'test-session-multi',
    });

    expect(result.ok).toBe(true);
    expect(result.turns).toBe(2);
    expect(result.requests).toBe(2);
    expect(result.finalText).toBe('Second reply.');
    expect(result.messages.filter((m) => m.role === 'user').length).toBe(2);

    // Second request sees the whole conversation, including the prior reply.
    const secondPromptText = seen[1].map((m) => m.text).join('\n');
    expect(secondPromptText).toContain('First prompt');
    expect(secondPromptText).toContain('First reply.');
    expect(secondPromptText).toContain('Second prompt');

    const requestStarts = result.events.filter((e) => e.type === 'request-start');
    expect(requestStarts.length).toBe(2);

    const saved = JSON.parse(fs.readFileSync(path.join(outDir, 'messages.json'), 'utf8'));
    expect(saved.length).toBe(4);
  });

  it('denies a destructive tool when approval policy denies, without mutating state', async () => {
    const { stateDir, outDir } = freshCase('deny');
    const task = dbTasks.createTask({ title: 'Keep me' });
    const seen: PromptSnapshot[][] = [];
    const model = queueModel(
      [
        () => toolCallChunks('call-del', 'deleteTask', { taskId: task.id }),
        () => textChunks('The deletion was denied.'),
      ],
      seen,
    );

    const result = await harness.runHarness({
      prompts: ['Delete the task Keep me'],
      model,
      stateDir,
      outDir,
      approval: 'deny',
    });

    expect(result.ok).toBe(true);
    expect(dbTasks.getTask(task.id)).toBeTruthy();

    const decision = result.events.find((e) => e.type === 'approval-decision');
    expect(decision).toBeTruthy();
    expect(decision!.approved).toBe(false);
    expect(decision!.toolName).toBe('deleteTask');
    expect(decision!.decidedBy).toBe('deny');

    const approvalRequest = result.events.find((e) => e.type === 'tool-approval-request');
    expect(approvalRequest).toBeTruthy();
    expect(approvalRequest!.automatic).toBe(false);

    // Approval continuation builds a fresh agent request carrying the response.
    expect(result.requests).toBe(2);
    expect(JSON.stringify(seen[1])).toContain('deleteTask');
    expect(JSON.stringify(seen[1])).toMatch(/denied|approval/i);
    expect(result.events.some((e) => e.type === 'tool-call' && e.toolName === 'deleteTask')).toBe(true);
    // A denied tool reports a denial, never a success result.
    expect(result.events.some((e) => e.type === 'tool-result' && e.toolName === 'deleteTask')).toBe(false);
    expect(result.events.some((e) => e.type === 'tool-output-denied' && e.toolCallId === 'call-del')).toBe(true);
  });

  it('approves a destructive tool under auto policy and deletes the real row', async () => {
    const { stateDir, outDir } = freshCase('approve');
    const task = dbTasks.createTask({ title: 'Delete me' });
    const model = queueModel([
      () => toolCallChunks('call-del-2', 'deleteTask', { taskId: task.id }),
      () => textChunks('Deleted.'),
    ]);

    const result = await harness.runHarness({
      prompts: ['Delete the task Delete me'],
      model,
      stateDir,
      outDir,
      approval: 'auto',
    });

    expect(result.ok).toBe(true);
    expect(dbTasks.getTask(task.id)).toBeNull();

    const decision = result.events.find((e) => e.type === 'approval-decision');
    expect(decision?.approved).toBe(true);
    expect(decision?.decidedBy).toBe('auto');
    expect(result.requests).toBe(2);
    expect(result.finalText).toBe('Deleted.');
  });

  it('honours a per-run approval callback', async () => {
    const { stateDir, outDir } = freshCase('callback');
    const taskA = dbTasks.createTask({ title: 'Approve this' });
    const model = queueModel([
      () => toolCallChunks('call-a', 'deleteTask', { taskId: taskA.id }),
      () => textChunks('Done.'),
    ]);
    const asked: string[] = [];

    const result = await harness.runHarness({
      prompts: ['Delete the task Approve this'],
      model,
      stateDir,
      outDir,
      approval: (request) => {
        asked.push(request.toolName);
        return { approved: true, decidedBy: 'test-callback' };
      },
    });

    expect(asked).toEqual(['deleteTask']);
    expect(dbTasks.getTask(taskA.id)).toBeNull();
    expect(result.events.find((e) => e.type === 'approval-decision')?.decidedBy).toBe('test-callback');
  });

  it('reports a stream error honestly and still writes artifacts', async () => {
    const { stateDir, outDir } = freshCase('error');
    const model = queueModel([() => errorChunks('mock provider failure')]);

    let thrown: unknown;
    try {
      await harness.runHarness({
        prompts: ['Trigger error'],
        model,
        stateDir,
        outDir,
      });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeTruthy();
    expect(String((thrown as Error).message)).toContain('mock provider failure');
    expect(fs.existsSync(path.join(outDir, 'trace.jsonl'))).toBe(true);
    expect(fs.existsSync(path.join(outDir, 'state.json'))).toBe(true);
    const trace = fs
      .readFileSync(path.join(outDir, 'trace.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { type: string; ok?: boolean });
    expect(trace.some((e) => e.type === 'error')).toBe(true);
    const end = trace[trace.length - 1];
    expect(end.type).toBe('run-end');
    expect(end.ok).toBe(false);
  });

  it('persists state across separate runs that reuse the same state directory', async () => {
    const root = path.join(TEST_ROOT, `${++caseCounter}-persist`);
    const stateDir = path.join(root, 'state');
    const outA = path.join(root, 'out-a');
    const outB = path.join(root, 'out-b');

    await harness.runHarness({
      prompts: ['Create a task'],
      model: queueModel([
        () => toolCallChunks('call-p1', 'createTask', { title: 'Persisted task' }),
        () => textChunks('Saved.'),
      ]),
      stateDir,
      outDir: outA,
    });

    // New run, same state directory, fresh process-level harness state.
    const resultB = await harness.runHarness({
      prompts: ['List tasks'],
      model: queueModel([() => textChunks('I can see the saved task.')]),
      stateDir,
      outDir: outB,
    });

    expect(resultB.ok).toBe(true);
    const stateA = JSON.parse(fs.readFileSync(path.join(outA, 'state.json'), 'utf8'));
    const stateB = JSON.parse(fs.readFileSync(path.join(outB, 'state.json'), 'utf8'));
    expect(
      stateA.database.tasks.some((t: { title?: string }) => t.title === 'Persisted task'),
    ).toBe(true);
    expect(
      stateB.database.tasks.some((t: { title?: string }) => t.title === 'Persisted task'),
    ).toBe(true);
  });

  it('sanitizes large and base64 payloads in the trace', async () => {
    const { stateDir, outDir } = freshCase('sanitize');
    const huge = 'x'.repeat(50_000);
    fs.mkdirSync(path.join(stateDir, 'generated'), { recursive: true });
    fs.writeFileSync(path.join(stateDir, 'generated', 'note.txt'), huge, 'utf8');
    const model = queueModel([() => textChunks('ok')]);

    const result = await harness.runHarness({
      prompts: ['Say ok'],
      model,
      stateDir,
      outDir,
    });
    expect(result.ok).toBe(true);

    const traceRaw = fs.readFileSync(path.join(outDir, 'trace.jsonl'), 'utf8');
    expect(traceRaw.includes(huge)).toBe(false);

    const sanitized = harness.sanitizeValue({
      dataUrl: `data:image/png;base64,${'A'.repeat(10_000)}`,
      raw: 'B'.repeat(20_000),
      items: Array.from({ length: 300 }, (_, i) => i),
    }) as Record<string, unknown>;
    expect(String(sanitized.dataUrl).length).toBeLessThan(500);
    expect(String(sanitized.raw).length).toBeLessThan(5000);
    expect((sanitized.items as unknown[]).length).toBeLessThan(300);
    expect(String(sanitized.dataUrl)).toMatch(/omitted|truncated/);
  });

  it('returns honest failures for browser-only Electron APIs', async () => {
    let clipboardError: unknown;
    try {
      await shim.clipboard.writeText('hello');
    } catch (error) {
      clipboardError = error;
    }
    expect(clipboardError).toBeInstanceOf(Error);
    expect(String((clipboardError as Error).message)).toMatch(/headless|not available/i);

    let windowError: unknown;
    try {
      // eslint-disable-next-line no-new
      new (shim.BrowserWindow as unknown as new () => unknown)();
    } catch (error) {
      windowError = error;
    }
    expect(windowError).toBeInstanceOf(Error);
    expect(String((windowError as Error).message)).toMatch(/headless|not available/i);

    expect(() => new (shim.Tray as unknown as new () => unknown)()).toThrow(/headless/i);
  });

  it('fails clearly for an unknown agent adapter', async () => {
    const { stateDir, outDir } = freshCase('unknown-agent');
    let message = '';
    try {
      await harness.runHarness({
        agent: 'does-not-exist',
        prompts: ['hello'],
        stateDir,
        outDir,
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('Unknown agent');
    expect(message).toContain('chat');
  });
});
