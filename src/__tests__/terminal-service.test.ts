/**
 * __tests__/terminal-service.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The shared terminal service is the seam Builder and the Terminal both use for
 * process work, so these tests run real children: exit codes, streamed output,
 * cwd reporting, timeouts, cancellation, and persistent processes.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getTerminalService } from '../main/terminal/service';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('terminal service', () => {
  const service = getTerminalService();
  let tmp: string;

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qeda-terminal-service-'));
    fs.mkdirSync(path.join(tmp, 'sub'));
  });

  afterAll(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('captures stdout and stderr separately and interleaved', async () => {
    const result = await service.runCommand(
      'echo out; echo err 1>&2; exit 3',
    );

    expect(result.stdout).toContain('out');
    expect(result.stderr).toContain('err');
    expect(result.output).toContain('out');
    expect(result.output).toContain('err');
    expect(result.exitCode).toBe(3);
    expect(result.timedOut).toBe(false);
  });

  it('runs in the requested directory and reports the final cwd', async () => {
    const result = await service.runCommand('cd sub && pwd', { cwd: tmp });

    expect(result.stdout.trim()).toBe(path.join(tmp, 'sub'));
    expect(result.finalCwd).toBe(path.join(tmp, 'sub'));
  });

  it('streams output chunks while the command runs', async () => {
    const chunks: string[] = [];
    const result = await service.runCommand('echo streamed', {
      onChunk: (chunk) => chunks.push(chunk),
    });

    expect(chunks.join('')).toContain('streamed');
    expect(result.stdout).toContain('streamed');
  });

  it('times out a long command', async () => {
    const started = Date.now();
    const result = await service.runCommand('sleep 5', { timeoutMs: 150 });

    expect(result.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it('interrupts a running command by id', async () => {
    const pending = service.runCommand('sleep 30', { id: 'cancel-me' });
    await delay(150);

    expect(service.stop('cancel-me')).toBe(true);
    const result = await pending;
    expect(result.exitCode).toBe(130);
  });

  it('stops every command belonging to a session scope', async () => {
    const first = service.runCommand('sleep 30', {
      id: 'scope-1',
      envSessionId: 'scope-a',
    });
    const second = service.runCommand('sleep 30', {
      id: 'scope-2',
      envSessionId: 'scope-a',
    });
    await delay(150);

    service.stopScope('scope-a');

    expect((await first).exitCode).toBe(130);
    expect((await second).exitCode).toBe(130);
  });

  it('returns false when stopping an unknown command', () => {
    expect(service.stop('no-such-command')).toBe(false);
  });

  it('runs a persistent process and stops its group', async () => {
    const handle = service.startProcess('sleep', { args: ['10'] });

    expect(handle.pid).toBeDefined();
    expect(handle.exited).toBe(false);

    handle.kill();
    const info = await handle.waitForExit(5_000);

    expect(info).not.toBeNull();
    expect(handle.exited).toBe(true);
  });
});
