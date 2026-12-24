/**
 * Compatibility shim — implementation moved during Phase 4.
 * Tracked in docs/MONOREPO_MIGRATION.md.
 */
import { bindSessionEnvPersistence } from '@qeda/agent-core';
import { getTerminalSession, updateTerminalSession } from '../db/terminal.js';

bindSessionEnvPersistence({
  read: (sessionId) => getTerminalSession(sessionId)?.env ?? null,
  write: (sessionId, envJson) => {
    updateTerminalSession(sessionId, { env: envJson });
  },
});

export * from '@qeda/agent-core';
