/**
 * hooks/use-agent-chat.ts
 * Thin re-export of `@qeda/copilot-ui` so existing imports keep working.
 */
export {
  useAgentChat,
  applyStreamPart,
  DEFAULT_AGENT_TRANSPORT,
} from '@qeda/copilot-ui';
export type {
  AgentStatus,
  AgentChatError,
  AgentTransport,
  UseAgentChatOptions,
  UseAgentChatReturn,
  RespondToApprovalArgs,
  FallbackNotice,
  AgentDriftNotice,
} from '@qeda/copilot-ui';
