import { getStudioHost, type StudioWindowLike } from '../host.js';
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
import { createStudioCopilotAgent } from '../ai/studio-copilot-agent.js';
import { StudioSignInHandoff } from '../studio-sign-in-handoff.js';
import type { AgentPlanEvent } from '@qeda/ipc-contracts';
import type {
  StudioSignInDecision,
  StudioSignInRequest,
} from '../../lib/types.js';

export function registerStudioCopilotHandlers({
  mainWindow,
}: {
  mainWindow: StudioWindowLike;
}): void {
  const signInHandoff = new StudioSignInHandoff({
    sendRequest: (request: StudioSignInRequest) => {
      if (
        mainWindow.isDestroyed() ||
        mainWindow.webContents.isDestroyed()
      ) {
        throw new Error('Studio closed before sign-in could be requested.');
      }
      getStudioHost().notifySignIn();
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

  getStudioHost().ipcMain.handle(
    'studio-copilot:sign-in-reply',
    (
      _event: unknown,
      reply: { requestId?: unknown; decision?: unknown },
    ): { accepted: boolean } => {
      if ((_event as { sender?: unknown }).sender !== mainWindow.webContents) {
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

  getStudioHost().ipcMain.handle(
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
        const modelMessages = await getStudioHost().prepareModelMessages(messages);
        const projectId = getStudioHost().resolveActiveProjectId(context?.projectId);
        const activeProject = projectId
          ? getStudioHost().renderProjectContext({ projectId })
          : undefined;

        const chain = await getStudioHost().resolveModelChain();
        if (chain.length === 0) {
          throw new Error(
            'No model configured. Pick a provider and model in Settings.',
          );
        }

        const planManager = getStudioHost().createPlanManager();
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
              if (getStudioHost().isOutputChunk(chunk?.type)) emitted = true;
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
              studioUsageData = getStudioHost().captureUsage(getStudioHost().getDb(), {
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
              getStudioHost().isRetryableProviderError(err);

            if (!canFallback) break;

            const next = chain[attempt + 1];
            if (!mainWindow.isDestroyed()) {
              mainWindow.webContents.send('studio-copilot:stream-fallback', {
                fromProvider: target.providerId,
                fromModel: target.modelId,
                toProvider: next.providerId,
                toModel: next.modelId,
                reason: getStudioHost().describeFallbackReason(err),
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
