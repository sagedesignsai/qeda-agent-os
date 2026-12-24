/**
 * Shared Agent Client Protocol client used by Builder (and available to Terminal).
 */
export { AcpClient } from './client.js';
export type { AcpClientOptions } from './client.js';
export {
  ACP_AGENT_PROFILES,
  discoverAcpAgents,
  isBuiltInAcpAgentId,
  resolveAcpAgent,
  resolveExecutable,
} from './agents.js';
export type { AcpAgentSelection } from './agents.js';
export {
  AGENT_MESSAGE_ID,
  contentText,
  normalizeSessionUpdate,
  toolPaths,
} from './normalize.js';
export { createStdioTransport } from './transport.js';
export type {
  AcpTransport,
  AcpTransportConnection,
  AcpTransportExit,
  StdioTransportOptions,
} from './transport.js';
export { CUSTOM_ACP_AGENT_ID } from '@qeda/ipc-contracts';
export type {
  AcpAgentAvailability,
  AcpAgentProfile,
  AcpClientStatus,
  AcpEvent,
  AcpPermissionRequest,
  AcpPlanEntry,
  BuiltInAcpAgentId,
} from '@qeda/ipc-contracts';
