import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { tool } from 'ai';
import { z } from 'zod';
import { withBoundedToolOutput } from '../main/ai/tool-output-guard';

describe('withBoundedToolOutput', () => {
  let spillDir: string;

  beforeEach(async () => {
    spillDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qeda-spill-test-'));
  });

  afterEach(async () => {
    await fs.rm(spillDir, { recursive: true, force: true });
  });

  it('passes through small outputs unchanged', async () => {
    const tools = withBoundedToolOutput(
      {
        small: tool({
          description: 'small tool',
          inputSchema: z.object({}),
          execute: async () => ({ ok: true, count: 3 }),
        }),
      },
      { maxChars: 200, previewChars: 50, spillDir },
    );

    const modelOut = await (tools.small as any).toModelOutput({
      toolCallId: 'c1',
      input: {},
      output: { ok: true, count: 3 },
    });
    expect(modelOut).toEqual({
      type: 'json',
      value: { ok: true, count: 3 },
    });
  });

  it('spills oversized outputs to disk and returns a compact preview', async () => {
    const bigPayload = { data: 'x'.repeat(1000) };
    const tools = withBoundedToolOutput(
      {
        huge: tool({
          description: 'huge tool',
          inputSchema: z.object({}),
          execute: async () => bigPayload,
        }),
      },
      { maxChars: 200, previewChars: 40, spillDir },
    );

    const modelOut = await (tools.huge as any).toModelOutput({
      toolCallId: 'c2',
      input: {},
      output: bigPayload,
    });
    expect(modelOut.type).toBe('text');
    const parsed = JSON.parse(modelOut.value);
    expect(parsed.truncated).toBe(true);
    expect(parsed.toolName).toBe('huge');
    expect(parsed.preview.length).toBe(40);
    expect(typeof parsed.spilledTo).toBe('string');

    const spilled = await fs.readFile(parsed.spilledTo, 'utf8');
    expect(JSON.parse(spilled)).toEqual(bigPayload);
  });

  it('preserves existing toModelOutput and caps it if still oversized', async () => {
    const tools = withBoundedToolOutput(
      {
        custom: tool({
          description: 'custom tool',
          inputSchema: z.object({}),
          execute: async () => ({ raw: 'ignored' }),
          toModelOutput: ({ output }) => ({
            type: 'text',
            value: `summary:${(output as any).raw}`,
          }),
        }),
      },
      { maxChars: 30, previewChars: 10, spillDir },
    );

    const smallOut = await (tools.custom as any).toModelOutput({
      toolCallId: 'c3',
      input: {},
      output: { raw: 'ok' },
    });
    expect(smallOut).toEqual({ type: 'text', value: 'summary:ok' });

    const bigOut = await (tools.custom as any).toModelOutput({
      toolCallId: 'c4',
      input: {},
      output: { raw: 'y'.repeat(100) },
    });
    expect(bigOut.type).toBe('text');
    const parsed = JSON.parse(bigOut.value);
    expect(parsed.truncated).toBe(true);
    expect(parsed.preview).toBe('summary:yy');
  });
});
