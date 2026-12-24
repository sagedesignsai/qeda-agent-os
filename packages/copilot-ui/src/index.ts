/**
 * @qeda/copilot-ui
 *
 * Shared copilot shell, token badge, and streaming chat hooks.
 */

export const COPILOT_UI_PACKAGE = '@qeda/copilot-ui' as const;

export { CopilotShell } from './CopilotShell.js';
export type { CopilotShellProps, CopilotSuggestion } from './CopilotShell.js';
export { CopilotTokenBadge } from './CopilotTokenBadge.js';
export type { CopilotTokenBadgeProps } from './CopilotTokenBadge.js';
export {
  useAgentChat,
  applyStreamPart,
  DEFAULT_AGENT_TRANSPORT,
} from './use-agent-chat.js';
export type {
  AgentStatus,
  AgentChatError,
  AgentTransport,
  UseAgentChatOptions,
  UseAgentChatReturn,
  RespondToApprovalArgs,
  FallbackNotice,
  AgentDriftNotice,
} from './use-agent-chat.js';
export { useCopilotChat } from './use-copilot-chat.js';
