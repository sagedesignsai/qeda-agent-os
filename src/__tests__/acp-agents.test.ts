import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ACP_AGENT_PROFILES,
  CUSTOM_ACP_AGENT_ID,
  discoverAcpAgents,
  resolveAcpAgent,
  resolveExecutable,
  // Import the profile module directly: the package index also re-exports the
  // client, which loads the SDK's ESM build and cannot be required by Jest.
} from '../lib/acp/agents';

describe('ACP agent profiles', () => {
  let directory: string;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'qeda-acp-agents-'));
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  function install(name: string): string {
    const executable = path.join(directory, name);
    fs.writeFileSync(executable, '#!/bin/sh\n');
    fs.chmodSync(executable, 0o755);
    return executable;
  }

  it('ships the documented ACP launch flags for each agent', () => {
    expect(
      Object.fromEntries(
        ACP_AGENT_PROFILES.map((profile) => [
          profile.executable,
          profile.args.join(' '),
        ]),
      ),
    ).toEqual({
      opencode: 'acp',
      cline: '--acp',
      'kiro-cli': 'acp',
      gemini: '--acp',
    });
  });

  it('finds executables on PATH and ignores non-runnable files', () => {
    const executable = install('opencode');
    fs.writeFileSync(path.join(directory, 'gemini'), 'not executable');
    fs.chmodSync(path.join(directory, 'gemini'), 0o644);

    expect(resolveExecutable('opencode', { PATH: directory })).toBe(executable);
    expect(resolveExecutable('gemini', { PATH: directory })).toBeNull();
    expect(resolveExecutable('missing', { PATH: directory })).toBeNull();
  });

  it('reports availability for every built-in agent plus custom', () => {
    install('opencode');
    const agents = discoverAcpAgents({ env: { PATH: directory } });

    expect(agents.map((agent) => agent.id)).toEqual([
      'opencode',
      'cline',
      'kiro',
      'gemini',
      CUSTOM_ACP_AGENT_ID,
    ]);
    expect(agents.find((agent) => agent.id === 'opencode')?.resolvedPath).toBe(
      path.join(directory, 'opencode'),
    );
    expect(
      agents.find((agent) => agent.id === 'gemini')?.resolvedPath,
    ).toBeNull();
    expect(
      agents.find((agent) => agent.id === CUSTOM_ACP_AGENT_ID)?.resolvedPath,
    ).toBeNull();
  });

  it('falls back to OpenCode for an unknown agent id', () => {
    expect(resolveAcpAgent({ agentId: 'nope' })).toMatchObject({
      id: 'opencode',
      executable: 'opencode',
      args: ['acp'],
    });
  });

  it('uses a custom command and its own arguments', () => {
    expect(
      resolveAcpAgent({
        agentId: CUSTOM_ACP_AGENT_ID,
        command: '/opt/my-agent',
        args: ['--serve-acp'],
      }),
    ).toMatchObject({
      id: CUSTOM_ACP_AGENT_ID,
      executable: '/opt/my-agent',
      args: ['--serve-acp'],
    });
  });

  it('applies an executable override only to the selected agent', () => {
    const agents = discoverAcpAgents({
      env: { PATH: directory },
      selection: { agentId: 'gemini', command: '/opt/gemini' },
    });

    expect(agents.find((agent) => agent.id === 'gemini')).toMatchObject({
      executable: '/opt/gemini',
      resolvedPath: null,
    });
    expect(agents.find((agent) => agent.id === 'opencode')?.executable).toBe(
      'opencode',
    );
  });

  it('keeps the built-in flag when only the command is overridden', () => {
    expect(
      resolveAcpAgent({ agentId: 'gemini', command: '/opt/gemini' }),
    ).toMatchObject({ executable: '/opt/gemini', args: ['--acp'] });
  });
});
