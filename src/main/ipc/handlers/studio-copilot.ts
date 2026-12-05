/**
 * ipc/handlers/studio-copilot.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * IPC handlers for the autonomous Studio Copilot Agent.
 *
 * Streams agent turns, tool calls, and results back to the renderer over
 * `studio-copilot:stream-*` channels, and broadcasts `studio:changed` on any
 * timeline or styling mutation so the canvas and timeline update in real-time.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { type UIMessage } from 'ai';
import { ipcMain, Notification, type BrowserWindow } from 'electron';
import {
  describeFallbackReason,
  isOutputChunk,
  isRetryableProviderError,
} from '../../ai/fallback.js';
import { prepareModelMessages } from '../../ai/messages.js';
import { renderProjectContext, resolveActiveProjectId } from '../../ai/project-context.js';
import { resolveModelChain } from '../../ai/provider.js';
import { createStudioCopilotAgent } from '../../ai/studio-copilot-agent.js';
import { PlanManager } from '../../ai/plan-manager.js';
import { StudioSignInHandoff } from '../../studio-sign-in-handoff.js';
import type { AgentPlanEvent } from '../../../lib/agent-plan.js';
import type {
  StudioSignInDecision,
  StudioSignInRequest,
} from '../../../lib/studio/types.js';
import { captureUsage } from '../../ai/usage-capture.js';
import { getDb } from '../../db/client.js';

export function registerStudioCopilotHandlers({
  mainWindow,
}: {
  mainWindow: BrowserWindow;
}): void {
  const signInHandoff = new StudioSignInHandoff({
    sendRequest: (request: StudioSignInRequest) => {
      if (
        mainWindow.isDestroyed() ||
        mainWindow.webContents.isDestroyed()
      ) {
        throw new Error('Studio closed before sign-in could be requested.');
      }
      if (Notification.isSupported()) {
        const notification = new Notification({
          title: 'Sign in to continue',
          body: 'Finish signing in in the browser, then return to Studio to confirm.',
        });
        notification.on('click', () => {
          if (mainWindow.isDestroyed()) return;
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        });
        notification.show();
      }
      mainWindow.webContents.send(
        'studio-copilot:sign-in-request',
        request,
      );
    },
    sendExpired: (requestId) => {
      if (
        !mainWindow.isDestroyed() &&
        !mainWindow.webContents.isDestroyed()
      ) {
        mainWindow.webContents.send(
          'studio-copilot:sign-in-expired',
          { requestId },
        );
      }
    },
  });
  mainWindow.once('closed', () => signInHandoff.cancelAll());

  ipcMain.handle(
    'studio-copilot:sign-in-reply',
    (
      event,
      reply: { requestId?: unknown; decision?: unknown },
    ): { accepted: boolean } => {
      if (event.sender !== mainWindow.webContents) {
        throw new Error('Sign-in confirmation came from an unexpected window.');
      }
      if (
        typeof reply?.requestId !== 'string' ||
        (reply.decision !== 'continue' && reply.decision !== 'cancel')
      ) {
        throw new Error('Invalid Studio sign-in confirmation.');
      }
      return signInHandoff.reply(
        reply.requestId,
        reply.decision as StudioSignInDecision,
      );
    },
  );

  ipcMain.handle(
    'studio-copilot:chat',
    async (
      _e,
      {
        messages,
        context,
      }: {
        messages: UIMessage[];
        context: {
          takeId: string;
          projectId?: string;
          currentTimeMs?: number;
          mode?: 'edit' | 'showcase';
        };
      },
    ) => {
      const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const fail = (err: unknown) => {
        if (
          mainWindow.isDestroyed() ||
          mainWindow.webContents.isDestroyed()
        ) return;
        mainWindow.webContents.send('studio-copilot:stream-error', {
          error: err instanceof Error ? err.message : String(err),
        });
      };

      const broadcastChanged = () => {
        if (!mainWindow.isDestroyed()) {
          mainWindow.webContents.send('studio:changed');
        }
      };
      const abortController = new AbortController();
      let signInInterrupted = false;

      try {
        const modelMessages = await prepareModelMessages(messages);
        const projectId = resolveActiveProjectId(context?.projectId);
        const activeProject = projectId
          ? renderProjectContext({ projectId })
          : undefined;

        const chain = await resolveModelChain();
        if (chain.length === 0) {
          throw new Error(
            'No model configured. Pick a provider and model in Settings.',
          );
        }

        const planManager = new PlanManager();
        planManager.setEmit((event: AgentPlanEvent) => {
          if (mainWindow.isDestroyed()) return;
          mainWindow.webContents.send('studio-copilot:plan-event', event);
        });

        let lastError: unknown;

        for (let attempt = 0; attempt < chain.length; attempt += 1) {
          const target = chain[attempt];
          let emitted = false;
          planManager.reset();

          try {
            const agent = createStudioCopilotAgent({
              activeTakeId: context.takeId,
              mode: context.mode === 'showcase' ? 'showcase' : 'edit',
              projectId: projectId ?? undefined,
              activeProject,
              requestUserSignIn: async (browserId) => {
                try {
                  const outcome = await signInHandoff.request(browserId);
                  if (outcome !== 'confirmed') {
                    signInInterrupted = true;
                    abortController.abort();
                  }
                  return outcome;
                } catch (error) {
                  signInInterrupted = true;
                  abortController.abort();
                  throw error;
                }
              },
              currentTimeMs: context.currentTimeMs,
              target,
              broadcastChanged,
              planManager,
            });

            const result = await agent.stream({
              messages: modelMessages,
              abortSignal: abortController.signal,
            });

            let streamError: unknown;
            for await (const chunk of result.fullStream) {
              if (mainWindow.isDestroyed()) return;
              if (chunk?.type === 'error') {
                streamError = chunk.error;
                break;
              }
              if (isOutputChunk(chunk?.type)) emitted = true;
              mainWindow.webContents.send(
                'studio-copilot:stream-chunk',
                JSON.stringify(chunk),
              );
            }

            if (signInInterrupted) {
              throw new Error(
                'Sign-in was cancelled or expired. No demo recording was started.',
              );
            }
            if (streamError) throw streamError;

            if (mainWindow.isDestroyed()) return;

            // Capture token usage for the studio copilot turn
            const studioUsage = (result as any).usage;
            let studioUsageData = undefined;
            if (studioUsage) {
              studioUsageData = captureUsage(getDb(), {
                sessionId: `studio-copilot-${runId}`,
                turnNumber: messages.length,
                provider: target.providerId,
                model: target.modelId,
                usage: studioUsage,
                agentName: 'studio-copilot',
              });
            }

            mainWindow.webContents.send('studio-copilot:stream-done', {
              runId,
              usage: studioUsageData
                ? {
                    recordedAt: studioUsageData.createdAt,
                    inputTokens: studioUsageData.inputTokens,
                    outputTokens: studioUsageData.outputTokens,
                    cacheReadTokens: studioUsageData.cacheReadTokens,
                    cacheCreatedTokens: studioUsageData.cacheCreatedTokens,
                    totalTokens:
                      studioUsageData.inputTokens +
                      studioUsageData.outputTokens +
                      studioUsageData.cacheReadTokens +
                      studioUsageData.cacheCreatedTokens,
                    estimatedCost: studioUsageData.estimatedCost,
                    provider: studioUsageData.provider,
                    model: studioUsageData.model,
                    agentName: studioUsageData.agentName,
                  }
                : undefined,
            });
            broadcastChanged();
            return;
          } catch (err) {
            lastError = err;

            const isLast = attempt === chain.length - 1;
            const canFallback =
              !signInInterrupted &&
              !emitted &&
              !isLast &&
              isRetryableProviderError(err);

            if (!canFallback) break;

            const next = chain[attempt + 1];
            if (!mainWindow.isDestroyed()) {
              mainWindow.webContents.send('studio-copilot:stream-fallback', {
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
}
