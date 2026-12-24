import { useEffect, useRef, type ReactNode } from 'react';
import type { UIMessage } from 'ai';
import { BotIcon, PlusIcon, XIcon } from 'lucide-react';

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '../../../src/components/ai-elements/conversation.js';
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from '../../../src/components/ai-elements/prompt-input.js';
import { MessageList } from '../../../src/components/chat/MessageList.js';
import { PlanPanel } from '../../../src/components/plan/PlanPanel.js';
import { Button } from '../../../src/components/ui/button.js';
import { cn } from '../../../src/lib/utils.js';
import type { AgentPlan } from '../../../src/lib/agent-plan.js';
import type { UseAgentChatReturn } from './use-agent-chat.js';
import { CopilotTokenBadge } from './CopilotTokenBadge.js';

type CopilotHookState = Pick<
  UseAgentChatReturn,
  | 'messages'
  | 'status'
  | 'error'
  | 'fallbackNotice'
  | 'dismissFallbackNotice'
  | 'sendMessage'
  | 'respondToApproval'
  | 'clearMessages'
> & {
  plan?: AgentPlan | null;
  clearPlan?: () => void;
};

export type CopilotSuggestion =
  | string
  | { prompt: string; label?: string; icon?: ReactNode };

export interface CopilotShellProps {
  containerType: 'sheet' | 'panel';
  hookState: CopilotHookState;
  title: string;
  titleIcon?: ReactNode;
  description?: string;
  suggestions?: CopilotSuggestion[];
  initialPrompt?: string | null;
  onInitialPromptHandled?: () => void;
  onChanged?: () => void;
  headerExtra?: ReactNode;
  headerClassName?: string;
  conversationClassName?: string;
  conversationExtra?: ReactNode;
  emptyState?: ReactNode;
  placeholder?: string;
  notices?: ReactNode;
  footerTools?: ReactNode;
  hideHeader?: boolean;
  showTokenBadge?: boolean;
  overrides?: {
    renderFooter?: () => ReactNode;
  };
}

export function CopilotShell({
  containerType,
  hookState,
  title,
  titleIcon,
  description,
  suggestions = [],
  initialPrompt,
  onInitialPromptHandled,
  headerExtra,
  headerClassName,
  conversationClassName,
  conversationExtra,
  emptyState: emptyStateOverride,
  placeholder = 'Ask, plan, or break something down…',
  notices,
  footerTools,
  hideHeader = false,
  showTokenBadge = true,
  overrides,
}: CopilotShellProps) {
  const {
    messages,
    status,
    error,
    fallbackNotice,
    dismissFallbackNotice,
    sendMessage,
    respondToApproval,
    clearMessages,
    plan,
  } = hookState;
  const handledPrompt = useRef<string | null>(null);

  useEffect(() => {
    const prompt = initialPrompt?.trim();
    if (!prompt) {
      handledPrompt.current = null;
      return;
    }
    if (handledPrompt.current === prompt || status === 'streaming') return;

    handledPrompt.current = prompt;
    sendMessage(prompt);
    onInitialPromptHandled?.();
  }, [initialPrompt, onInitialPromptHandled, sendMessage, status]);

  const emptyState = emptyStateOverride ?? (
    <div className="flex h-full flex-col items-center justify-center gap-5 p-8 text-center">
      <div className="rounded-full bg-primary/10 p-4">
        <BotIcon className="size-6 text-primary" />
      </div>
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-muted-foreground">
          Ask a question or choose a suggestion to get started.
        </p>
      </div>
      {suggestions.length > 0 && (
        <div className="flex w-full max-w-sm flex-col gap-1.5">
          {suggestions.map((suggestion) => {
            const prompt =
              typeof suggestion === 'string' ? suggestion : suggestion.prompt;
            const label =
              typeof suggestion === 'string'
                ? suggestion
                : suggestion.label ?? suggestion.prompt;
            const icon = typeof suggestion === 'string' ? null : suggestion.icon;

            return (
              <button
                key={prompt}
                type="button"
                onClick={() => sendMessage(prompt)}
                className="flex items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:border-border hover:text-foreground"
              >
                {icon}
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!hideHeader && (
      <header
        className={cn(
          'shrink-0',
          containerType === 'sheet'
            ? 'border-b border-border/60 px-4 py-3'
            : 'border-b border-border/40 bg-card/80 px-3 py-3',
          headerClassName,
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
            {titleIcon}
            <span className="truncate">{title}</span>
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={clearMessages}
            title="New session / Clear"
            disabled={messages.length === 0}
          >
            <PlusIcon className="size-3.5" />
            <span className="sr-only">New session</span>
          </Button>
        </div>
        {description && (
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
        )}
        {headerExtra}
      </header>
      )}

      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-hidden',
          conversationClassName,
        )}
      >
        {conversationExtra}
        <Conversation className="relative min-h-0 flex-1">
          <ConversationContent className="p-0 pb-20">
            <MessageList
              messages={messages as UIMessage[]}
              status={status}
              error={error}
              onApproval={respondToApproval}
              emptyState={emptyState}
              onRetry={sendMessage}
            />
          </ConversationContent>
          <ConversationScrollButton />
          {plan && (
            <div className="absolute bottom-0 left-0 right-0 z-20 bg-background/80 px-3 pb-3 backdrop-blur-xs">
              <PlanPanel
                plan={plan}
                isRunning={status === 'streaming'}
                title="Copilot Plan"
                compact
              />
            </div>
          )}
        </Conversation>

        {notices}
        {fallbackNotice && (
          <div className="mx-3 my-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-500">
            <span className="truncate">
              Provider <strong>{fallbackNotice.fromProvider}</strong> unavailable (
              {fallbackNotice.reason}) — switched to{' '}
              <strong>{fallbackNotice.toProvider}</strong>
            </span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-5 shrink-0 text-amber-500 hover:text-amber-400"
              onClick={dismissFallbackNotice}
            >
              <XIcon className="size-3" />
            </Button>
          </div>
        )}
      </div>

      {overrides?.renderFooter ? (
        overrides.renderFooter()
      ) : (
        <div className="shrink-0 border-t border-border/60 p-3">
          <PromptInput
            onSubmit={({ text }: { text: string }) => {
              const value = text.trim();
              if (value) sendMessage(value);
            }}
          >
            <PromptInputBody>
              <PromptInputTextarea placeholder={placeholder} />
            </PromptInputBody>
            <PromptInputFooter>
              <PromptInputTools>
                {footerTools}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[11px] text-muted-foreground"
                  onClick={clearMessages}
                  disabled={messages.length === 0}
                >
                  Clear
                </Button>
                {showTokenBadge && <CopilotTokenBadge messages={messages as never} />}
              </PromptInputTools>
              <PromptInputSubmit
                status={status}
                disabled={status === 'streaming'}
              />
            </PromptInputFooter>
          </PromptInput>
        </div>
      )}
    </div>
  );
}