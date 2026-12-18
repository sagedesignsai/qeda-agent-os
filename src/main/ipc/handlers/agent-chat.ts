/**
 * ipc/handlers/agent-chat.ts
 * ────────────────────────────────────────────────────────────────────────────
 * The streaming chat agent turn.
 *
 * Extracted verbatim from the former monolithic ipc/handlers.ts.
 * Wired up by ipc/index.ts, which is the map of channel -> module.
 * ────────────────────────────────────────────────────────────────────────────
 */

import { type UIMessage } from 'ai';
import { ipcMain, type BrowserWindow } from 'electron';
import {
  describeFallbackReason,
  isOutputChunk,
  isRetryableProviderError,
} from '../../ai/fallback';
import { prepareModelMessages } from '../../ai/messages';
import { appendAttachmentsToLastUserMessage } from '../../ai/chat-attachments';
import { resolveModelChain } from '../../ai/provider';
import { getChatGPTErrorAction } from '../../ai/chatgpt-errors';
import {
  type AgentIntent,
  type ChatContext,
  type AgentPlanEvent,
} from '../channels';
import { getAgent, detectMode } from '../agent-runtime';
import { captureUsage } from '../../ai/usage-capture';
import { upsertConversationSummaryMemory } from '../../tools/rag';
import { checkContextWindow, estimateContextTokens } from '../../ai/context-checker';
import { getDb } from '../../db/client';

/** Track active stream AbortControllers per session to support cancellation. */
const activeStreamControllers = new Map<string, AbortController>();

export function registerAgentChatHandlers({
  mainWindow,
}: {
  mainWindow: BrowserWindow;
}): void {
  ipcMain.handle(
    'agent:chat',
    async (
      _e,
      {
        sessionId,
        messages,
        context,
        intent,
      }: {
        sessionId: string;
        messages: UIMessage[];
        context?: ChatContext;
        intent?: AgentIntent;
      },
    ) => {
      // Clean up any previous controller for this session
      activeStreamControllers.delete(sessionId);
      const abortController = new AbortController();
      activeStreamControllers.set(sessionId, abortController);

      const fail = (err: unknown) => {
        activeStreamControllers.delete(sessionId);
        if (mainWindow.isDestroyed()) return;
        const chatGPTAction = getChatGPTErrorAction(err);
        mainWindow.webContents.send('agent:stream-error', {
          error:
            chatGPTAction?.message ??
            (err instanceof Error ? err.message : String(err)),
          ...(chatGPTAction
            ? {
                code: chatGPTAction.code,
                action: chatGPTAction.action,
              }
            : {}),
        });
      };

      /**
       * A user abort is a decision, not a failure. It is reported on its own
       * channel so the renderer can return to a ready composer rather than
       * painting the turn as an error.
       */
      const cancelled = () => {
        activeStreamControllers.delete(sessionId);
        if (mainWindow.isDestroyed()) return;
        mainWindow.webContents.send('agent:stream-cancelled', { sessionId });
      };

      try {
        // Convert UIMessages to model messages once and reuse them for every
        // attempt – sanitizing reasoning parts so providers like Groq do not reject them.
        const baseModelMessages = await prepareModelMessages(messages);
        const modelMessages = appendAttachmentsToLastUserMessage(
          baseModelMessages,
          context?.attachments,
        );

        // A declared intent always wins. The heuristic stays as the fallback
        // for free-form chat, where nothing knows the mode but the wording.
        const mode = intent ?? detectMode(messages);
        const chain = await resolveModelChain();
        if (chain.length === 0) {
          throw new Error(
            'No model configured. Pick a provider and model in Settings.',
          );
        }

        let lastError: unknown;

        for (let attempt = 0; attempt < chain.length; attempt += 1) {
          // Check if stream was aborted
          if (abortController.signal.aborted) {
            cancelled();
            return;
          }

          const target = chain[attempt];
          // Once a content-bearing chunk has reached the renderer this attempt
          // is committed: retrying elsewhere would duplicate or contradict
          // what the user can already see. Lifecycle chunks do not count – the
          // SDK emits `start` before a provider error.
          let emitted = false;

          try {
            const agent = getAgent(target, mode, context);

            if ((agent as any).planManager) {
              (agent as any).planManager.reset();
              (agent as any).planManager.setEmit((event: AgentPlanEvent) => {
                if (mainWindow.isDestroyed()) return;
                mainWindow.webContents.send('agent:plan-event', event);
              });
            }

            // Check context window fill before streaming
            // FIX: Include the agent's system prompt in token estimation
            // The prompt can be 3,000-4,000 tokens; excluding it caused false "safe" readings
            const systemPrompt = (agent as any).instructions ?? '';
            const estimatedTokens = estimateContextTokens(
              modelMessages.map((m) => ({
                role: m.role,
                content: m.content,
              })),
              systemPrompt,
            );
            const contextCheck = checkContextWindow(
              getDb(),
              target.providerId,
              target.modelId,
              estimatedTokens,
            );

            if (contextCheck.status === 'critical') {
              // Block the request and emit a warning event
              if (!mainWindow.isDestroyed()) {
                mainWindow.webContents.send('agent:context-critical', {
                  sessionId,
                  ...contextCheck,
                });
              }
              throw new Error(
                `Context window critical (${contextCheck.fillPercentage.toFixed(1)}% full). ` +
                  'Reset context, prune messages, or switch models.',
              );
            }

            if (contextCheck.status === 'warning') {
              // Emit warning but allow to proceed
              if (!mainWindow.isDestroyed()) {
                mainWindow.webContents.send('agent:context-warning', {
                  sessionId,
                  ...contextCheck,
                });
              }
            }

            const result = await (agent as any).stream({
              messages: modelMessages,
            });

            // `fullStream` reports provider failures as an `error` part rather
            // than throwing, so capture it and let the catch block decide.
            let streamError: unknown;
            let assistantText = '';
            for await (const chunk of result.fullStream) {
              if (mainWindow.isDestroyed()) return;
              if (abortController.signal.aborted) {
                cancelled();
                return;
              }
              if (chunk?.type === 'error') {
                streamError = chunk.error;
                break;
              }
              if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') {
                assistantText += chunk.text;
              }
              if (isOutputChunk(chunk?.type)) emitted = true;
              mainWindow.webContents.send(
                'agent:stream-chunk',
                JSON.stringify(chunk),
              );
            }

            if (streamError) throw streamError;

            if (context?.projectId && emitted && assistantText.trim()) {
              const lastUser = [...messages]
                .reverse()
                .find((m) => m.role === 'user');
              const userText =
                lastUser?.parts
                  ?.filter((p: any) => p?.type === 'text' && typeof p.text === 'string')
                  .map((p: any) => p.text)
                  .join(' ') ?? '';
              const summary = `User: ${userText.slice(0, 300)} | Assistant: ${assistantText.slice(0, 600)}`;
              void upsertConversationSummaryMemory({
                projectId: context.projectId,
                sessionId,
                summary,
              }).catch(() => {});
            }

            // Capture usage data from the stream result
            const turnNumber = messages.length;
            const usage = (result as any).usage;
            let usageData = undefined;
            if (usage) {
              usageData = captureUsage(getDb(), {
                sessionId,
                turnNumber,
                provider: target.providerId,
                model: target.modelId,
                usage,
                agentName: 'chat',
              });
            }

            // Persistence is handled by the renderer via
            // `sessions:save-messages` once it has folded the stream into
            // UIMessages – the raw model messages are not in UIMessage shape.
            activeStreamControllers.delete(sessionId);
            mainWindow.webContents.send('agent:stream-done', {
              sessionId,
              usage: usageData
                ? {
                    recordedAt: usageData.createdAt,
                    inputTokens: usageData.inputTokens,
                    outputTokens: usageData.outputTokens,
                    cacheReadTokens: usageData.cacheReadTokens,
                    cacheCreatedTokens: usageData.cacheCreatedTokens,
                    totalTokens:
                      usageData.inputTokens +
                      usageData.outputTokens +
                      usageData.cacheReadTokens +
                      usageData.cacheCreatedTokens,
                    estimatedCost: usageData.estimatedCost,
                    provider: usageData.provider,
                    model: usageData.model,
                    agentName: usageData.agentName,
                  }
                : undefined,
            });
            return;
          } catch (err) {
            // Aborting rejects the in-flight stream; never treat that as a
            // provider failure and never retry it on another model.
            if (abortController.signal.aborted) {
              cancelled();
              return;
            }
            lastError = err;

            const isLast = attempt === chain.length - 1;
            const canFallback =
              !emitted && !isLast && isRetryableProviderError(err);

            if (!canFallback) break;

            const next = chain[attempt + 1];
            if (!mainWindow.isDestroyed()) {
              mainWindow.webContents.send('agent:stream-fallback', {
                fromProvider: target.providerId,
                fromModel: target.modelId,
                toProvider: next.providerId,
                toModel: next.modelId,
                reason: describeFallbackReason(err),
              });
            }
          }
        }

        fail(lastError);
      } catch (err) {
        fail(err);
      }
    },
  );

  // Handle abort requests. Scoped to one session when the renderer names it, so
  // stopping one conversation cannot kill a turn running in another surface.
  ipcMain.handle(
    'agent:abort',
    async (_e, req?: { sessionId?: string } | void) => {
      const sessionId = req?.sessionId;
      if (sessionId) {
        const controller = activeStreamControllers.get(sessionId);
        if (!controller) return;
        controller.abort();
        activeStreamControllers.delete(sessionId);
        if (!mainWindow.isDestroyed()) {
          mainWindow.webContents.send('agent:stream-cancelled', { sessionId });
        }
        return;
      }

      for (const controller of activeStreamControllers.values()) {
        controller.abort();
      }
      activeStreamControllers.clear();
    },
  );
}
