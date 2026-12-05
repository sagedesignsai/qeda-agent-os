/**
 * lib/acp/index.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Public surface of Qeda's Agent Client Protocol client library.
 *
 * Typical use:
 *
 *   const client = new AcpClient({
 *     transport: createStdioTransport({ command, args, cwd }),
 *     onEvent: render,
 *   });
 *   await client.start('/absolute/project');
 *   await client.prompt('Fix the failing test');
 *   await client.stop();
 * ─────────────────────────────────────────────────────────────────────────────
 */

export { AcpClient } from './client';
export type { AcpClientOptions } from './client';
export {
  ACP_AGENT_PROFILES,
  discoverAcpAgents,
  isBuiltInAcpAgentId,
  resolveAcpAgent,
  resolveExecutable,
} from './agents';
export type { AcpAgentSelection } from './agents';
export {
  AGENT_MESSAGE_ID,
  contentText,
  normalizeSessionUpdate,
  toolPaths,
} from './normalize';
export { createStdioTransport } from './transport';
export type {
  AcpTransport,
  AcpTransportConnection,
  AcpTransportExit,
  StdioTransportOptions,
} from './transport';
export { CUSTOM_ACP_AGENT_ID } from './types';
export type {
  AcpAgentAvailability,
  AcpAgentProfile,
  AcpClientStatus,
  AcpEvent,
  AcpPermissionRequest,
  AcpPlanEntry,
  BuiltInAcpAgentId,
} from './types';
