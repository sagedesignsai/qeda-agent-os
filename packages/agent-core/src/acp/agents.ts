/**
 * lib/acp/agents.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Launch profiles for ACP-capable coding agents, and PATH discovery.
 *
 * Each vendor spells its ACP mode differently (`opencode acp`, `gemini --acp`,
 * …), so the flag lives with the profile instead of being inferred. A custom
 * profile lets any future agent be configured from Settings without a code
 * change.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs from 'node:fs';
import path from 'node:path';
import type {
  AcpAgentAvailability,
  AcpAgentProfile,
  BuiltInAcpAgentId,
} from '@qeda/ipc-contracts';
import { CUSTOM_ACP_AGENT_ID } from '@qeda/ipc-contracts';

export { CUSTOM_ACP_AGENT_ID };

export const ACP_AGENT_PROFILES: readonly AcpAgentProfile[] = [
  {
    id: 'opencode',
    label: 'OpenCode',
    executable: 'opencode',
    args: ['acp'],
    docsUrl: 'https://opencode.ai/docs/cli/acp/',
  },
  {
    id: 'cline',
    label: 'Cline',
    executable: 'cline',
    args: ['--acp'],
  },
  {
    id: 'kiro',
    label: 'Kiro CLI',
    executable: 'kiro-cli',
    args: ['acp'],
    docsUrl: 'https://kiro.dev/docs/cli/acp/',
  },
  {
    id: 'gemini',
    label: 'Gemini CLI',
    executable: 'gemini',
    args: ['--acp'],
    docsUrl: 'https://geminicli.com/docs/cli/acp-mode',
  },
];

export interface AcpAgentSelection {
  /** Profile id, or `custom`. Unknown ids fall back to OpenCode. */
  agentId?: string | null;
  /** Executable override, or the custom profile's executable. */
  command?: string | null;
  /** Argument override, or the custom profile's arguments. */
  args?: readonly string[] | null;
}

function builtInProfile(agentId: string): AcpAgentProfile {
  return (
    ACP_AGENT_PROFILES.find((profile) => profile.id === agentId) ??
    ACP_AGENT_PROFILES[0]
  );
}

/**
 * Resolve the profile a session should launch.
 *
 * Precedence is: explicit command → profile executable; explicit args →
 * profile args. A custom profile with no command is returned unresolved so the
 * caller can explain the missing configuration instead of spawning `""`.
 */
export function resolveAcpAgent(
  selection: AcpAgentSelection = {},
): AcpAgentProfile {
  const agentId = selection.agentId?.trim() || 'opencode';
  const command = selection.command?.trim() || '';
  const args = (selection.args ?? []).map((arg) => String(arg)).filter(Boolean);

  if (agentId === CUSTOM_ACP_AGENT_ID) {
    return {
      id: CUSTOM_ACP_AGENT_ID,
      label: 'Custom ACP agent',
      executable: command,
      args,
    };
  }

  const profile = builtInProfile(agentId);
  return {
    ...profile,
    executable: command || profile.executable,
    args: args.length > 0 ? args : profile.args,
  };
}

function isRunnableFile(candidate: string): boolean {
  try {
    if (!fs.statSync(candidate).isFile()) return false;
    if (process.platform === 'win32') return true;
    fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Resolve an executable name against PATH, honoring PATHEXT on Windows. */
export function resolveExecutable(
  executable: string,
  env: Record<string, string | undefined>,
): string | null {
  const value = executable.trim();
  if (!value) return null;
  if (path.isAbsolute(value)) return isRunnableFile(value) ? value : null;

  const searchPath = env.PATH ?? '';
  const extensions =
    process.platform === 'win32'
      ? (env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';')
      : [''];

  for (const directory of searchPath.split(path.delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = path.join(
        directory,
        process.platform === 'win32' && !path.extname(value)
          ? `${value}${extension}`
          : value,
      );
      if (isRunnableFile(candidate)) return candidate;
    }
  }

  return null;
}

/**
 * Every profile this machine can launch, plus a resolved launch path.
 *
 * The custom profile is always reported so Settings can offer it even before a
 * command has been configured.
 */
export function discoverAcpAgents(
  options: {
    env?: Record<string, string | undefined>;
    selection?: AcpAgentSelection;
  } = {},
): AcpAgentAvailability[] {
    const env = options.env ?? (process.env as Record<string, string | undefined>);
  const selection = options.selection ?? {};
  const selectedId = selection.agentId?.trim() || 'opencode';
  const profiles = [
    ...ACP_AGENT_PROFILES,
    { ...resolveAcpAgent({ ...selection, agentId: CUSTOM_ACP_AGENT_ID }) },
  ];

  return profiles.map((profile) => {
    // A configured command/args override belongs to the selected agent. Applying
    // it to every profile would report Gemini's path against OpenCode, and make
    // an uninstalled agent look available.
    const launch =
      profile.id === CUSTOM_ACP_AGENT_ID
        ? profile
        : profile.id === selectedId
          ? resolveAcpAgent({ ...selection, agentId: profile.id })
          : resolveAcpAgent({ agentId: profile.id });
    return {
      ...profile,
      executable: launch.executable,
      args: launch.args,
      resolvedPath: resolveExecutable(launch.executable, env),
    };
  });
}

export function isBuiltInAcpAgentId(value: string): value is BuiltInAcpAgentId {
  return ACP_AGENT_PROFILES.some((profile) => profile.id === value);
}
