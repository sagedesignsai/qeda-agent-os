import { EventEmitter } from 'node:events';
import type { ChildProcess, spawn } from 'node:child_process';

import { BlenderLauncher } from '@/main/blender/live/launcher';

interface FakeChild extends EventEmitter {
  pid?: number;
  unref: jest.Mock;
}

function fakeChild(
  options: {
    pid?: number;
    spawnError?: Error;
  } = {},
): FakeChild {
  const child = new EventEmitter() as FakeChild;
  child.pid = options.pid ?? 4242;
  child.unref = jest.fn();
  process.nextTick(() => {
    if (options.spawnError) child.emit('error', options.spawnError);
    else child.emit('spawn');
  });
  return child;
}

function launcherWith(
  child: FakeChild,
  executable: string | undefined = '/usr/bin/blender',
) {
  const spawnProcess = jest.fn(
    () => child as unknown as ChildProcess,
  ) as unknown as typeof spawn;
  const launcher = new BlenderLauncher(spawnProcess, () => executable);
  return { launcher, spawnProcess };
}

describe('BlenderLauncher', () => {
  it('spawns a detached GUI Blender on the live port', async () => {
    const child = fakeChild();
    const { launcher, spawnProcess } = launcherWith(child);

    const result = await launcher.launch({ host: '127.0.0.1', port: 9876 });

    expect(result).toMatchObject({
      launched: true,
      pid: 4242,
      path: '/usr/bin/blender',
    });
    expect(spawnProcess).toHaveBeenCalledTimes(1);
    expect(spawnProcess).toHaveBeenCalledWith(
      '/usr/bin/blender',
      [],
      expect.objectContaining({
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: expect.objectContaining({
          BLENDER_HOST: '127.0.0.1',
          BLENDER_PORT: '9876',
        }),
      }),
    );
    expect(child.unref).toHaveBeenCalled();
    expect(launcher.getStatus()).toMatchObject({
      running: true,
      pid: 4242,
      path: '/usr/bin/blender',
    });
  });

  it('does not start a second instance while the first is alive', async () => {
    const child = fakeChild();
    const { launcher, spawnProcess } = launcherWith(child);

    await launcher.launch({ host: '127.0.0.1', port: 9876 });
    const second = await launcher.launch({
      host: '127.0.0.1',
      port: 9876,
    });

    expect(second).toMatchObject({
      launched: false,
      alreadyRunning: true,
      pid: 4242,
    });
    expect(spawnProcess).toHaveBeenCalledTimes(1);
  });

  it('reports a missing binary without spawning', async () => {
    const child = fakeChild();
    const { launcher, spawnProcess } = launcherWith(child, '');

    const result = await launcher.launch({ host: '127.0.0.1', port: 9876 });

    expect(result.launched).toBe(false);
    expect(result.error).toContain('Blender binary not found');
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it('returns the spawn error instead of leaving a dead child tracked', async () => {
    const child = fakeChild({ spawnError: new Error('ENOENT') });
    const { launcher } = launcherWith(child);

    const result = await launcher.launch({ host: '127.0.0.1', port: 9876 });

    expect(result.launched).toBe(false);
    expect(result.error).toContain('Could not start Blender');
    expect(launcher.getStatus().running).toBe(false);
  });

  it('forgets the process when Blender exits', async () => {
    const child = fakeChild();
    const { launcher } = launcherWith(child);

    await launcher.launch({ host: '127.0.0.1', port: 9876 });
    child.emit('exit', 0, null);

    expect(launcher.getStatus().running).toBe(false);
  });
});
