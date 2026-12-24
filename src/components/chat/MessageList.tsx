/**
 * components/chat/MessageList.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Renders the list of UIMessages using an agent-first, dense, minimalist layout:
 *   • User prompts: full-width, capped-height capsules with hover copy & retry actions
 *   • Reasoning: compact single-line "Worked on reasoning ❯" accordions
 *   • Tool calls: ultra-dense status pills with natural-language labels
 *   • Tool approvals: human-in-the-loop interactive confirmation cards
 *   • Assistant output: unboxed, high-density markdown documents
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useState, type ReactNode } from 'react';
import type { UIMessage } from 'ai';
import {
  AlertCircleIcon,
  BrainIcon,
  CheckIcon,
  ChevronRightIcon,
  XIcon,
} from 'lucide-react';

import { MessageResponse } from '@/components/ai-elements/message';
import {
  Confirmation,
  ConfirmationTitle,
  ConfirmationRequest,
  ConfirmationAccepted,
  ConfirmationRejected,
  ConfirmationActions,
  ConfirmationAction,
  type ConfirmationProps,
} from '@/components/ai-elements/confirmation';
import { ToolCard } from './ToolCard';
import { CostBadge } from './CostBadge';
import { PromptCapsule } from '@/components/agent-ui/PromptCapsule';
import { Spinner } from '@/components/ui/spinner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { getMessageUsage } from '@/hooks/use-message-usage';
import type { AgentChatError } from '@/hooks/use-agent-chat';
import { ChatGPTUsageAction } from './ChatGPTUsageAction';

/** Normalised view of a `tool-*` UI part. */
interface ToolPartView {
  toolCallId: string;
  toolName?: string;
  state?: string;
  input?: Record<string, unknown>;
  output?: unknown;
  errorText?: string;
  approval?: ConfirmationProps['approval'];
}

export interface MessageListProps {
  messages: UIMessage[];
  status: 'ready' | 'streaming' | 'error';
  error: AgentChatError | undefined;
  onApproval: (args: {
    approvalId: string;
    toolCallId: string;
    approved: boolean;
  }) => void;
  /** Replaces the default empty state (used by the focus copilot). */
  emptyState?: ReactNode;
  /** Callback to retry or re-populate a prompt. */
  onRetry?: (text: string) => void;
}

/** Compact single-line collapsible thinking block for model reasoning. */
function ReasoningBlock({ text }: { text: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="my-0.5 w-full">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="group flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <BrainIcon className="size-3 text-muted-foreground/70 group-hover:text-foreground" />
        <span>Reasoning</span>
        <ChevronRightIcon
          className={cn(
            'size-3 text-muted-foreground/50 transition-transform duration-150 group-hover:text-foreground',
            open && 'rotate-90 text-foreground',
          )}
        />
      </button>
      {open && (
        <div className="mt-1.5 rounded-lg border border-border/40 bg-muted/20 p-2.5 text-xs leading-relaxed text-muted-foreground whitespace-pre-wrap italic">
          {text}
        </div>
      )}
    </div>
  );
}

export function MessageList({
  messages,
  status,
  error,
  onApproval,
  emptyState,
  onRetry,
}: MessageListProps) {
  if (messages.length === 0 && status === 'ready') {
    if (emptyState) return <>{emptyState}</>;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="rounded-full bg-primary/10 p-4">
            <span className="text-3xl">🤖</span>
          </div>
          <h2 className="text-lg font-semibold">Qeda</h2>
          <p className="max-w-sm text-sm text-muted-foreground">
            Ask what Qeda can do, research a topic, draft a document, or find
            the workspace that owns the job. Try:{' '}
            <em>&quot;What can Qeda do?&quot;</em>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3.5 px-4 py-5">
      {messages.map((message) => {
        // ── User turn: Capped-height prompt capsule with hover actions ────────
        if (message.role === 'user') {
          const textPart = message.parts.find((p) => p.type === 'text');
          const text =
            textPart && 'text' in textPart ? String(textPart.text) : '';
          const rawDate = (message as { createdAt?: unknown }).createdAt;
          const createdAt =
            typeof rawDate === 'number'
              ? rawDate
              : rawDate instanceof Date
                ? rawDate.getTime()
                : typeof rawDate === 'string'
                  ? new Date(rawDate).getTime()
                  : undefined;

          return (
            <PromptCapsule
              key={message.id}
              text={text}
              createdAt={createdAt}
              onRetry={onRetry}
            />
          );
        }

        // ── Assistant turn: Unboxed, document-style layout ─────────────────────
        const usage = getMessageUsage(message);
        return (
          <div
            key={message.id}
            className="group/assistant relative flex w-full flex-col gap-2.5 text-sm"
          >
            {message.parts.map((part, i) => {
              // ── Text part ──────────────────────────────────────────────────
              if (part.type === 'text') {
                return (
                  <div
                    key={`${message.id}-text-${i}`}
                    className="leading-relaxed text-foreground select-text"
                  >
                    <MessageResponse>{part.text}</MessageResponse>
                  </div>
                );
              }

              // ── Reasoning part ─────────────────────────────────────────────
              if (part.type === 'reasoning') {
                return (
                  <ReasoningBlock
                    key={`${message.id}-reasoning-${i}`}
                    text={part.text}
                  />
                );
              }

              // ── Tool part ──────────────────────────────────────────────────
              if (part.type.startsWith('tool-')) {
                const toolPart = part as unknown as ToolPartView;
                const toolCallId = toolPart.toolCallId;
                const toolName =
                  toolPart.toolName ?? part.type.replace(/^tool-/, '');
                const state = toolPart.state ?? 'input-available';
                const input = toolPart.input ?? {};
                const approval = toolPart.approval;

                // Awaiting a decision from the user.
                //
                // `isAutomatic` means the agent's own policy already resolved
                // this call (approved or denied) — the SDK still emits the
                // request so the decision lands in the transcript, but there
                // is nobody left to ask. Rendering Approve/Deny here would
                // offer a click that cannot change the outcome, so those parts
                // fall through to the plain tool card below, which shows the
                // resolved state instead.
                if (
                  state === 'approval-requested' &&
                  approval?.id &&
                  // Cast rather than widen `ConfirmationProps['approval']`:
                  // the vendored ai-elements type predates the SDK field, and
                  // the existing `requestReason` reads below already cast.
                  !(approval as { isAutomatic?: boolean }).isAutomatic
                ) {
                  const approvalId = approval.id;
                  return (
                    <Confirmation
                      key={`${message.id}-approval-${i}`}
                      approval={approval}
                      state="approval-requested"
                    >
                      <ConfirmationTitle>
                        Tool approval required: <code>{toolName}</code>
                      </ConfirmationTitle>
                      <ConfirmationRequest>
                        <div className="mt-1 space-y-1 text-sm">
                          {(approval as { requestReason?: string })
                            .requestReason && (
                            <p className="text-muted-foreground">
                              {
                                (approval as { requestReason?: string })
                                  .requestReason
                              }
                            </p>
                          )}
                          {Object.entries(input).map(([k, v]) => (
                            <div key={k}>
                              <span className="font-medium">{k}: </span>
                              {k === 'code' || k === 'part' ? (
                                <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-muted/40 p-2 font-mono text-[10px]">
                                  {String(v)}
                                </pre>
                              ) : (
                                <code className="text-xs">{String(v)}</code>
                              )}
                            </div>
                          ))}
                        </div>
                      </ConfirmationRequest>
                      <ConfirmationActions>
                        <ConfirmationAction
                          variant="outline"
                          onClick={() =>
                            onApproval({
                              approvalId,
                              toolCallId,
                              approved: false,
                            })
                          }
                        >
                          Reject
                        </ConfirmationAction>
                        <ConfirmationAction
                          variant="default"
                          onClick={() =>
                            onApproval({
                              approvalId,
                              toolCallId,
                              approved: true,
                            })
                          }
                        >
                          Approve
                        </ConfirmationAction>
                      </ConfirmationActions>
                    </Confirmation>
                  );
                }

                // Decision made, tool (re)running.
                if (state === 'approval-responded' && approval) {
                  return (
                    <Confirmation
                      key={`${message.id}-approved-${i}`}
                      approval={approval}
                      state="approval-responded"
                    >
                      <ConfirmationAccepted>
                        <CheckIcon className="size-4" />
                        <span>Approved – executing {toolName}</span>
                      </ConfirmationAccepted>
                      <ConfirmationRejected>
                        <XIcon className="size-4" />
                        <span>Rejected – {toolName} skipped</span>
                      </ConfirmationRejected>
                    </Confirmation>
                  );
                }

                return (
                  <ToolCard
                    key={`${message.id}-tool-${i}`}
                    toolName={toolName}
                    input={input}
                    output={toolPart.output}
                    errorText={toolPart.errorText}
                    state={state}
                    onSend={status === 'streaming' ? undefined : onRetry}
                  />
                );
              }

              return null;
            })}
            {/* Cost badge: positioned absolutely bottom-right */}
            {usage && (
              <div className="mt-1 flex justify-end opacity-0 transition-opacity group-hover/assistant:opacity-100">
                <CostBadge usage={usage} compact={false} />
              </div>
            )}
          </div>
        );
      })}

      {/* Streaming indicator */}
      {status === 'streaming' && (
        <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
          <Spinner className="h-3 w-3" />
          <span>Agent is thinking…</span>
        </div>
      )}

      {/* Error */}
      {error && (
        <Alert variant="destructive" className="mx-1">
          <AlertCircleIcon className="h-4 w-4" />
          <AlertDescription className="space-y-2">
            <p>{error.message}</p>
            <ChatGPTUsageAction action={error.action} />
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
