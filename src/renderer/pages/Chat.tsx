/**
 * renderer/pages/Chat.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Main chat interface. Navigation between conversations lives in the rail
 * (ChatMenu); this page is a thin view over the active `/chat/:sessionId`:
 * route params select the session, and the messages come from `useAgentChat`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useState, useEffect, useRef } from 'react';
import {
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router';
import { useAgentChat } from '@/hooks/use-agent-chat';
import { MessageList } from '@/components/chat/MessageList';
import { PlanPanel } from '@/components/plan/PlanPanel';
import { useIpcPlan } from '@/hooks/use-agent-plan';
import { ChatInput } from '@/components/chat/ChatInput';
import { ChatWelcome } from '@/components/chat/ChatWelcome';
import { ChatContextPicker } from '@/components/chat/ChatContextPicker';
import { NewChatButton } from '@/components/chat/NewChatButton';
import { OverflowMenu } from '@/components/OverflowMenu';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Trash2Icon,
  AlertCircleIcon,
  XIcon,
  GlobeIcon,
  CheckSquareIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useProjectScope } from '@/hooks/use-project-scope';

import { AssetSearchDialog } from '@/components/resources/AssetSearchDialog';
import { ProjectLaunchCard } from '@/components/projects/ProjectLaunchCard';
import { useAppStore } from '@/stores/app-store';
import { useSessionUsageSummary, formatTokens } from '@/hooks/use-message-usage';
import type {
  ChatContext,
  AgentIntent,
  DownloadResourceResult,
} from '../../main/ipc/channels';

export interface ChatLocationState {
  chatContext?: ChatContext;
  /** A prompt to auto-send once this chat's session is bound (notebook dialog). */
  initialPrompt?: string;
  /**
   * Declares the turn's operating mode. Set by surfaces that already know
   * they are, so the notebook protocol does not depend on prompt wording.
   */
  intent?: AgentIntent;
}

interface SessionSummary {
  id: string;
  title: string;
}

/** The slice of a session row this page needs for context hydration. */
interface SessionContextRow {
  id: string;
  context_json: string | null;
}

/**
 * The durable half of a chat binding: the page / notebook / research run the
 * conversation is about. Project and task are ambient — they come from the URL
 * and the focused task — and are re-applied on every mount, so persisting them
 * would freeze a stale scope onto the conversation.
 */
function durableContextJson(context: ChatContext | undefined): string | null {
  if (!context) return null;
  const durable: ChatContext = { ...context };
  delete durable.projectId;
  delete durable.taskId;
  delete durable.attachments;
  return Object.keys(durable).length > 0 ? JSON.stringify(durable) : null;
}

export default function Chat() {
  const location = useLocation();
  const navigate = useNavigate();
  const { sessionId } = useParams<{ sessionId?: string }>();
  const {
    projectId,
    projectName,
    clear: clearProjectScope,
    withScope,
  } = useProjectScope();

  const scrollRef = useRef<HTMLDivElement>(null);
  const [sessionTitle, setSessionTitle] = useState('');
  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [chatContext, setChatContext] = useState<ChatContext | undefined>(
    undefined,
  );
  const [isPlanPanelOpen, setIsPlanPanelOpen] = useState(false);

  // Where "Chat" points and where "New chat" goes — the blank start screen with
  // the project scope carried along. Computed once so the breadcrumb and the
  // button can never disagree about the same destination.
  const chatHomePath = withScope('/chat');

  /**
   * Drop the context bound to the conversation being left, keeping only the
   * project scope: `projectId` belongs to the URL (see useProjectScope), not to
   * the turn, and clearing it here would silently un-scope the user out of
   * their project. Everything else was attached by a handover — Workspace's
   * "Chat about page", the notebook dialog — and a new conversation should not
   * inherit it by accident. The focused task is deliberately left alone: it is
   * owned by the Tasks surface and re-supplies itself through the `focusedTask`
   * sync above whenever that is re-run, so this only drops the chat's copy
   * rather than reaching across features to clear global state.
   */
  const resetChatContext = () => {
    setChatContext((prev) =>
      prev?.projectId ? { projectId: prev.projectId } : undefined,
    );
  };

  const handleAssetDownloaded = (res: DownloadResourceResult) => {
    if (!res.fileName) return;
    toast.success(`Asset downloaded: ${res.fileName}`);
  };

  const [searchParams] = useSearchParams();
  const urlTaskId = searchParams.get('task');
  const focusedTask = useAppStore((s) => s.focusedTask);
  const setFocusedTaskId = useAppStore((s) => s.setFocusedTaskId);

  // Sync task ID from URL into app store
  useEffect(() => {
    if (urlTaskId) {
      void setFocusedTaskId(urlTaskId);
    }
  }, [urlTaskId, setFocusedTaskId]);

  // Sync task into chat context
  useEffect(() => {
    const tid = urlTaskId ?? focusedTask?.id;
    if (tid) {
      setChatContext((prev) => ({ ...prev, taskId: tid }));
    }
  }, [urlTaskId, focusedTask?.id]);

  // The chat agent receives the active project so its answers can assume this
  // is the current context of work. Merged, so a handover context (page/notebook)
  // and the URL scope coexist.
  useEffect(() => {
    setChatContext((prev) => {
      if (projectId) return { ...prev, projectId };
      if (!prev?.projectId) return prev;
      const copy = { ...prev };
      delete copy.projectId;
      return Object.keys(copy).length ? (copy as ChatContext) : undefined;
    });
  }, [projectId]);
  // A message typed before a session exists is queued here and sent once the
  // session created for it has been bound to the route.
  const pendingSendRef = useRef<{
    text: string;
    context?: ChatContext;
  } | null>(null);
  // Set while the first message is being turned into a session, so a second
  // submit cannot start a competing one.
  const creatingRef = useRef(false);
  const [creating, setCreating] = useState(false);
  // Guards the one-shot auto-send of an `initialPrompt` handed over via state.
  const initialPromptSentRef = useRef(false);
  // Held in state rather than read off `location.state`, because the auto-send
  // effect clears that state to avoid a replay on remount — and the mode has to
  // survive the clear so the follow-up turns are covered too.
  //
  // The lazy initializer is load-bearing, not stylistic: the intent has to be
  // correct on the FIRST render, because the one-shot auto-send effect below
  // fires in that same commit. Reading it via an effect would leave the
  // generating turn with no intent — i.e. exactly the turn that needs it.
  const [intent, setIntent] = useState<AgentIntent | undefined>(
    () => (location.state as ChatLocationState | null)?.intent,
  );

  // A page can hand over chat context via navigate('/chat', { state }).
  useEffect(() => {
    const state = location.state as ChatLocationState | null;
    if (state?.chatContext) {
      setChatContext((prev) => ({ ...prev, ...state.chatContext }));
    }
    if (state?.intent) setIntent(state.intent);
  }, [location.state]);

  // Session-scoped binding state. `hydratedSession` gates persistence until the
  // stored context has been read, so the first render of a conversation cannot
  // overwrite the saved binding with the pre-hydration (empty) value.
  const hydratedSessionRef = useRef<string | null>(null);
  const [hydratedSession, setHydratedSession] = useState<string | null>(null);
  // Session id created by this page a moment ago: its in-memory context is
  // authoritative and hydration must not race the write that follows.
  const createdSessionRef = useRef<string | null>(null);
  // Route state captured per render, read by the session-only effect below.
  // That effect must not re-run when the state is cleared after auto-send.
  const locationStateRef = useRef<ChatLocationState | null>(
    location.state as ChatLocationState | null,
  );
  locationStateRef.current = location.state as ChatLocationState | null;

  /**
   * Restore the page/notebook a conversation was bound to.
   *
   * Without this, the binding lived only in component state: opening the same
   * conversation from the rail lost it, and a fresh mount started unbound. A
   * handover arriving with route state wins over the stored value — it is the
   * user's current intent.
   */
  useEffect(() => {
    if (!sessionId) {
      hydratedSessionRef.current = null;
      setHydratedSession(null);
      return;
    }
    if (hydratedSessionRef.current === sessionId) return;
    hydratedSessionRef.current = sessionId;

    if (createdSessionRef.current === sessionId) {
      createdSessionRef.current = null;
      setHydratedSession(sessionId);
      return;
    }

    const handover = locationStateRef.current?.chatContext;
    if (handover) {
      setHydratedSession(sessionId);
      return;
    }

    // Switching conversations: drop the previous page/notebook before the new
    // one loads. Ambient project/task context is re-supplied by its own effects.
    setChatContext((prev) => {
      if (!prev) return prev;
      const next: ChatContext = {};
      if (prev.projectId) next.projectId = prev.projectId;
      if (prev.taskId) next.taskId = prev.taskId;
      return Object.keys(next).length > 0 ? next : undefined;
    });

    let cancelled = false;
    void (async () => {
      try {
        const session = await window.electron.ipc.invoke<SessionContextRow | null>(
          'sessions:get',
          { id: sessionId },
        );
        if (cancelled || !session?.context_json) return;
        const saved = JSON.parse(session.context_json) as ChatContext;
        setChatContext((prev) => ({ ...saved, ...prev }));
      } catch {
        // A malformed row must not break the conversation.
      } finally {
        if (!cancelled) setHydratedSession(sessionId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  // Persist the durable binding whenever it changes. Writing it on every change
  // keeps "Chat about page" sticky across navigation and restarts.
  const persistedContextJson = durableContextJson(chatContext);
  useEffect(() => {
    if (!sessionId || hydratedSession !== sessionId) return;
    void window.electron.ipc
      .invoke('sessions:set-context', {
        id: sessionId,
        contextJson: persistedContextJson,
      })
      .catch(() => {
        // Best-effort: losing the binding is not worth interrupting the chat.
      });
  }, [sessionId, hydratedSession, persistedContextJson]);

  // Session-scoped resets: the `<Chat/>` component instance is reused across
  // route param changes (React Router does not remount), so a one-shot ref set
  // for session A would swallow session B's handover prompt, and `intent`
  // (e.g. 'notebook') would leak into a manually started blank chat.
  const prevSessionIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (prevSessionIdRef.current !== sessionId) {
      prevSessionIdRef.current = sessionId;
      initialPromptSentRef.current = false;
    }
    if (!sessionId) {
      // Blank chat: no mode inheritance.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIntent(undefined);
    }
  }, [sessionId]);

  // Safety net for handovers that land on the blank route (e.g. a stale
  // `discussTaskInChat` caller that navigates to `/chat` with an
  // `initialPrompt` but no session): create the session immediately so the
  // one-shot auto-send below can fire. New callers should create eagerly.
  useEffect(() => {
    if (sessionId || initialPromptSentRef.current) return;
    const state = location.state as ChatLocationState | null;
    const prompt = state?.initialPrompt;
    if (!prompt || creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    void (async () => {
      try {
        const session = await window.electron.ipc.invoke<{ id: string }>(
          'sessions:create',
          {
            title: prompt.slice(0, 32).trim() || 'New Chat',
            projectId: projectId ?? null,
          },
        );
        pendingSendRef.current = prompt;
        createdSessionRef.current = session.id;
        navigate(withScope(`/chat/${session.id}`), {
          replace: true,
          state: { ...state, initialPrompt: undefined },
        });
      } catch {
        toast.error('Failed to start a new session.');
      } finally {
        creatingRef.current = false;
        setCreating(false);
      }
    })();
  }, [sessionId, location.state, projectId, navigate, withScope]);

  // Keep the breadcrumb title in sync with the active session.
  useEffect(() => {
    if (!sessionId) return undefined;
    let cancelled = false;
    void (async () => {
      try {
        const list =
          await window.electron.ipc.invoke<SessionSummary[]>('sessions:list');
        const found = list?.find((s) => s.id === sessionId);
        if (!cancelled) setSessionTitle(found?.title ?? '');
      } catch {
        if (!cancelled) setSessionTitle('');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  const {
    messages,
    status,
    error,
    fallbackNotice,
    dismissFallbackNotice,
    sendMessage,
    respondToApproval,
    abortStream,
    clearMessages: rawClearMessages,
  } = useAgentChat({
    sessionId: sessionId ?? '',
    initialMessages: [],
    context: chatContext,
    intent,
  });

  const { plan, clearPlan } = useIpcPlan(
    'agent:plan-event',
    messages,
    sessionId,
  );

  // Compute session usage summary for the header badge
  const usageSummary = useSessionUsageSummary(messages);

  // The last turn created tasks: the reply's final beat is a Start button
  // rather than a summary, so the user can begin without leaving chat.
  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant');
  const turnCreatedTasks =
    status === 'ready' &&
    !!lastAssistant &&
    lastAssistant.parts.some((part) => {
      if (!part.type.startsWith('tool-')) return false;
      const tp = part as { toolName?: string; state?: string };
      const name = tp.toolName ?? part.type.replace(/^tool-/, '');
      if (name !== 'createTask' && name !== 'createTasks') return false;
      return tp.state === 'output-available' || tp.state === 'result';
    });

  const clearMessages = () => {
    clearPlan();
    rawClearMessages();
  };

  // Auto-scroll only when the reader is already at the bottom. Forcing
  // scrollTop on every chunk yanked long tool cards / reasoning out from
  // under the user while streaming.
  const stickToBottomRef = useRef(true);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }, [messages, status]);
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, status]);

  // Flush a queued message once the session exists.
  useEffect(() => {
    if (!sessionId || !pendingSendRef.current) return;
    const queued = pendingSendRef.current;
    pendingSendRef.current = null;
    sendMessage(queued.text, queued.context);
  }, [sessionId, sendMessage]);

  /** Give a default-titled conversation its first line as a title. */
  const maybeAutoTitle = (text: string) => {
    if (!sessionId) return;
    if (sessionTitle === 'New Chat' || sessionTitle === '') {
      const title = text.slice(0, 32).trim();
      setSessionTitle(title);
      window.electron.ipc
        .invoke('sessions:rename', { id: sessionId, title })
        .catch(() => {
          // Cosmetic only.
        });
    }
  };

  // The first message is what brings a conversation into existence: it creates
  // the session, titles it from the message, then hands the text to the flush
  // effect below, which runs once the new `:sessionId` has been bound.
  const handleSend = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || creatingRef.current) return;

    if (sessionId) {
      maybeAutoTitle(trimmed);
      sendMessage(trimmed, chatContext);
      // Attachments are scoped to one message, unlike the durable page,
      // notebook, project, and task bindings in this context.
      setChatContext((prev) => {
        if (!prev?.attachments?.length) return prev;
        const next = { ...prev };
        delete next.attachments;
        return next;
      });
      return;
    }

    creatingRef.current = true;
    setCreating(true);
    void (async () => {
      try {
        const title = trimmed.slice(0, 32).trim();
        const session = await window.electron.ipc.invoke<{ id: string }>(
          'sessions:create',
          { title, projectId: projectId ?? null },
        );
        setSessionTitle(title);
        createdSessionRef.current = session.id;
        pendingSendRef.current = { text: trimmed, context: chatContext };
        setChatContext((prev) => {
          if (!prev?.attachments?.length) return prev;
          const next = { ...prev };
          delete next.attachments;
          return next;
        });
        navigate(withScope(`/chat/${session.id}`), { replace: true });
      } catch {
        toast.error('Failed to start a new session.');
      } finally {
        creatingRef.current = false;
        setCreating(false);
      }
    })();
  };

  // Auto-send a prompt handed over by the notebook dialog. The session was
  // already titled by the dialog, so no auto-titling happens here.
  useEffect(() => {
    if (!sessionId || initialPromptSentRef.current) return;
    const state = location.state as ChatLocationState | null;
    const prompt = state?.initialPrompt;
    if (!prompt) return;
    initialPromptSentRef.current = true;
    sendMessage(prompt);
    // Clear the state so a remount does not replay the prompt.
    navigate(location.pathname, { replace: true, state: null });
  }, [sessionId, location.state, location.pathname, navigate, sendMessage]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background">
      <PageHeader
        crumbs={[
          { label: 'Chat', to: chatHomePath },
          ...(projectName ? [{ label: projectName }] : []),
          { label: sessionTitle || 'New conversation' },
        ]}
        meta={
          <>
            {chatContext?.taskId && (
              <Badge
                variant="outline"
                className="h-5 gap-1 border-amber-500/40 bg-amber-500/10 px-1.5 text-[10px] text-amber-500 font-medium"
                title={focusedTask?.title ?? 'Bound to task'}
              >
                <CheckSquareIcon className="size-2.5" />
                <span className="max-w-[120px] truncate">
                  {focusedTask?.title
                    ? `Task: ${focusedTask.title}`
                    : 'Task context'}
                </span>
              </Badge>
            )}
            {messages.length > 0 && (
              <Badge
                variant="secondary"
                className="h-5 px-1.5 font-mono text-[10px] text-muted-foreground"
              >
                {messages.length} {messages.length === 1 ? 'msg' : 'msgs'}
              </Badge>
            )}
            {usageSummary.totalTokens > 0 && (
              <Badge
                variant="outline"
                className="h-5 px-1.5 font-mono text-[10px] text-muted-foreground"
                title={`Session total: ${usageSummary.totalTokens} tokens, $${usageSummary.totalCost.toFixed(4)}`}
              >
                {formatTokens(usageSummary.totalTokens)} tk · $
                {usageSummary.totalCost.toFixed(4)}
              </Badge>
            )}
          </>
        }
        actions={
          <>
            {/* Inline rather than an overflow item, despite the cluster being
                tight: an overflow entry would be one more click deep for the
                one command people reach for on this screen, which is what the
                sidebar and ⌘K already are. It is the compact `h-7 / text-xs`
                header button used by Tasks and Projects, so it costs ~70px and
                the heading truncates before the controls do. */}
            <NewChatButton to={chatHomePath} onReset={resetChatContext} />
            <ChatContextPicker
              value={chatContext}
              onChange={(ctx) =>
                setChatContext((prev) => {
                  // The picker owns page/notebook context; the project scope is
                  // owned by the URL (see useProjectScope) and survives here.
                  const merged = { projectId: prev?.projectId, ...ctx };
                  return Object.values(merged).some(Boolean)
                    ? (merged as ChatContext)
                    : undefined;
                })
              }
            />
            {/* Situational only, so it collapses. */}
            <OverflowMenu
              label="More chat actions"
              items={[
                {
                  label: 'Web assets',
                  icon: <GlobeIcon className="size-3.5 text-primary" />,
                  onSelect: () => setIsAssetModalOpen(true),
                },
                {
                  label: 'Clear messages',
                  icon: <Trash2Icon className="size-3.5" />,
                  destructive: true,
                  // Nothing to clear on an empty conversation.
                  disabled: messages.length === 0,
                  onSelect: clearMessages,
                  separatorBefore: true,
                },
              ]}
            />
          </>
        }
      />

      {/* Middle Message / Welcome Area + Plan Panel. On an empty conversation the welcome
          view owns the composer, so the docked bar below is suppressed. */}
      <div className="flex-1 flex min-h-0 gap-0">
        {/* Messages Column */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto"
            onScroll={(e) => {
              const el = e.currentTarget;
              stickToBottomRef.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
          >
            {messages.length === 0 ? (
              <ChatWelcome
                onSend={handleSend}
                onStop={abortStream}
                disabled={creating}
                isStreaming={status === 'streaming'}
                contextControls={
                  <ChatContextPicker
                    value={chatContext}
                    onChange={(ctx) =>
                      setChatContext((prev) => {
                        const merged = { projectId: prev?.projectId, ...ctx };
                        return Object.values(merged).some(Boolean)
                          ? (merged as ChatContext)
                          : undefined;
                      })
                    }
                  />
                }
                assetControls={
                  <button
                    type="button"
                    onClick={() => setIsAssetModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card/40 px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:bg-accent/40 hover:text-foreground"
                    title="Download web assets"
                  >
                    <GlobeIcon className="size-3.5 shrink-0 text-primary/70" />
                    <span>Web assets</span>
                  </button>
                }
              />
            ) : (
              <div className="mx-auto max-w-4xl space-y-3 p-4">
                <MessageList
                  messages={messages}
                  status={status}
                  error={error}
                  onApproval={respondToApproval}
                  onRetry={handleSend}
                />
                {turnCreatedTasks && projectId && (
                  <ProjectLaunchCard projectId={projectId} />
                )}
              </div>
            )}
          </div>
        </div>

        {/* Plan Panel Side Column */}
        {plan && isPlanPanelOpen && (
          <div className="w-80 shrink-0 overflow-hidden border-l border-border/40 bg-card/40 flex flex-col">
            <div className="flex-1 overflow-y-auto p-3">
              <PlanPanel
                plan={plan}
                isRunning={status === 'streaming'}
                title="Execution Plan"
                className="border-0 bg-transparent shadow-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* Provider fallback notice */}
      {fallbackNotice && (
        <div className="mx-auto flex w-full max-w-4xl items-start gap-2 px-4 pb-2">
          <Alert className="flex-1 border-amber-500/40 bg-amber-500/5 py-2">
            <AlertCircleIcon className="h-4 w-4 text-amber-500" />
            <AlertDescription className="text-xs">
              <span className="font-medium">{fallbackNotice.fromProvider}</span>{' '}
              was unavailable ({fallbackNotice.reason}) — this reply is coming
              from{' '}
              <span className="font-medium">{fallbackNotice.toProvider}</span>{' '}
              <span className="font-mono text-[11px]">
                {fallbackNotice.toModel}
              </span>
              .
            </AlertDescription>
            <button
              type="button"
              onClick={dismissFallbackNotice}
              aria-label="Dismiss fallback notice"
              className="ml-auto text-muted-foreground hover:text-foreground"
            >
              <XIcon className="h-3.5 w-3.5" />
            </button>
          </Alert>
        </div>
      )}

      {/* Docked prompt input — only once the conversation has content, since
          the empty state renders its own centred composer. */}
      {messages.length > 0 && (
        <div className="border-t bg-card/30 p-3 backdrop-blur-xs sm:p-4">
          <div className="mx-auto max-w-4xl">
            <ChatInput
              onSend={handleSend}
              onStop={abortStream}
              disabled={creating || status === 'streaming'}
              isStreaming={status === 'streaming'}
              hasPlan={!!plan}
              onTogglePlan={() => setIsPlanPanelOpen((p) => !p)}
              contextControls={
                <ChatContextPicker
                  value={chatContext}
                  onChange={(ctx) =>
                    setChatContext((prev) => {
                      const merged = { projectId: prev?.projectId, ...ctx };
                      return Object.values(merged).some(Boolean)
                        ? (merged as ChatContext)
                        : undefined;
                    })
                  }
                />
              }
              assetControls={
                <button
                  type="button"
                  onClick={() => setIsAssetModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card/40 px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:bg-accent/40 hover:text-foreground"
                  title="Download web assets"
                >
                  <GlobeIcon className="size-3.5 shrink-0 text-primary/70" />
                  <span>Web assets</span>
                </button>
              }
              placeholder="Ask a follow up question… (Enter to send, Shift+Enter for newline)"
            />
          </div>
        </div>
      )}

      <AssetSearchDialog
        open={isAssetModalOpen}
        onOpenChange={setIsAssetModalOpen}
        projectId={projectId}
        onAssetDownloaded={handleAssetDownloaded}
      />
    </div>
  );
}
