/**
 * ipc/handlers/motion-copilot.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * IPC handlers for the Motion Copilot Agent.
 *
 * Streams agent turns, tool calls, and results back to the renderer over
 * `motion-copilot:stream-*` channels, and broadcasts `motion:changed` on any
 * scene mutation so the editor updates in real-time.
 *
 * The renderer passes the current document in the chat request; the agent
 * applies ops via `createMotionTools` and the modified document is saved
 * back by the renderer after the turn completes.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { type UIMessage } from 'ai';
import { ipcMain, type BrowserWindow } from 'electron';
import {
  describeFallbackReason,
  isOutputChunk,
  isRetryableProviderError,
} from '../../ai/fallback.js';
import { prepareModelMessages } from '../../ai/messages.js';
import { renderProjectContext, resolveActiveProjectId } from '../../ai/project-context.js';
import { resolveModelChain } from '../../ai/provider.js';
import { createMotionCopilotAgent } from '../../ai/motion-copilot-agent.js';
import { PlanManager } from '../../ai/plan-manager.js';
import { planMotionCommand, applyMotionCommand, mintMotionApprovalToken, type MotionApplyResult } from '../../../lib/motion/plan.js';
import { diffMotionDocuments } from '../../../lib/motion/diff.js';
import type { AgentPlanEvent } from '../../../lib/agent-plan.js';
import type { MotionDocument, MotionSelection } from '../../../lib/motion/types.js';
import {
  getMotionAssetStore,
  getMotionProjectStore,
  getMotionRenderHost,
} from '../../motion/service.js';
import { MotionProjectError } from '../../motion/project-store.js';
import { captureUsage } from '../../ai/usage-capture.js';
import { getDb } from '../../db/client.js';

export function registerMotionCopilotHandlers({
  mainWindow,
}: {
  mainWindow: BrowserWindow;
}): void {
  ipcMain.handle(
    'motion-copilot:chat',
    async (
      _e,
      {
        messages,
        context,
      }: {
        messages: UIMessage[];
        context: {
          projectId?: string;
          document: MotionDocument;
          selection?: MotionSelection;
          playheadSeconds?: number;
        };
      },
    ) => {
      const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const fail = (err: unknown) => {
        if (mainWindow.isDestroyed()) return;
        mainWindow.webContents.send('motion-copilot:stream-error', {
          error: err instanceof Error ? err.message : String(err),
        });
      };

      // Mutable document reference the agent tools read and write
      let currentDoc: MotionDocument = context.document;
      const getDocument = () => currentDoc;
      const apply = (plan: ReturnType<typeof planMotionCommand>): MotionApplyResult => {
        try {
          // Every tool-built plan needs the editor-owned token; without it
          // `applyMotionCommand` rejects even a safe op and all copilot edits
          // silently become APPLY_ERROR no-ops.
          const token = mintMotionApprovalToken(plan);
          const next = applyMotionCommand(currentDoc, plan, {
            now: new Date().toISOString(),
            approvalToken: token,
            // The editor receives the saved document and can undo the whole
            // turn in one step; destructive tool calls still need to apply for
            // scene operations (remove/reparent) to be usable.
            confirmedDestructive: true,
          });
          currentDoc = next.document;
          return next;
        } catch (err) {
          // On failure, return a no-op result so the tool doesn't crash
          const diff = diffMotionDocuments(currentDoc, currentDoc);
          return {
            document: currentDoc,
            revision: currentDoc.revision,
            applied: 0,
            diff,
            warnings: [{ code: 'APPLY_ERROR', message: err instanceof Error ? err.message : String(err) }],
          };
        }
      };

      const broadcastChanged = () => {
        if (!mainWindow.isDestroyed()) {
          mainWindow.webContents.send('motion:changed');
        }
      };

      try {
        const modelMessages = await prepareModelMessages(messages);
        // Motion bundle IDs are separate from Qeda's project DB IDs. Resolve
        // only the optional Qeda context for shared project/repo tools; keep
        // the bundle ID for Motion storage, rendering, and asset imports.
        const qedaProjectId = resolveActiveProjectId();
        const activeProject = qedaProjectId
          ? renderProjectContext({ projectId: qedaProjectId })
          : undefined;
        const assetStatusPromises = new Map<string, Promise<boolean>>();
        const isAssetMissing = async (assetId: string): Promise<boolean> => {
          if (!context.projectId) return false;
          let status = assetStatusPromises.get(assetId);
          if (!status) {
            status = getMotionAssetStore()
              .inspectAsset(context.projectId, assetId)
              .then((entry) => entry.missing);
            assetStatusPromises.set(assetId, status);
          }
          return status;
        };

        const chain = await resolveModelChain();
        if (chain.length === 0) {
          throw new Error(
            'No model configured. Pick a provider and model in Settings.',
          );
        }

        const planManager = new PlanManager();
        planManager.setEmit((event: AgentPlanEvent) => {
          if (mainWindow.isDestroyed()) return;
          mainWindow.webContents.send('motion-copilot:plan-event', event);
        });

        let lastError: unknown;

        for (let attempt = 0; attempt < chain.length; attempt += 1) {
          const target = chain[attempt];
          let emitted = false;
          planManager.reset();

          try {
            const renderHost = getMotionRenderHost();
            const agent = createMotionCopilotAgent({
              getDocument,
              getSelection: () => context.selection ?? null,
              getPlayheadSeconds: () => context.playheadSeconds ?? 0,
              apply,
              ...(renderHost
                ? {
                    renderPreview: (req) =>
                      renderHost.startStill({
                        projectId: context.projectId ?? currentDoc.meta.id,
                        document: getDocument(),
                        ...req,
                      }),
                  }
                : {}),
              activeProject,
              projectId: context.projectId ?? undefined,
              isAssetMissing,
              target,
              broadcastChanged,
              planManager,
            });

            const result = await agent.stream({ messages: modelMessages });

            let streamError: unknown;
            for await (const chunk of result.fullStream) {
              if (mainWindow.isDestroyed()) return;
              if (chunk?.type === 'error') {
                streamError = chunk.error;
                break;
              }
              if (isOutputChunk(chunk?.type)) emitted = true;
              mainWindow.webContents.send(
                'motion-copilot:stream-chunk',
                JSON.stringify(chunk),
              );
            }

            if (streamError) throw streamError;

            if (mainWindow.isDestroyed()) return;

            // Save the modified document back to disk. The user may have saved
            // in the editor during the turn; the store's revision check makes
            // that a conflict rather than a silent clobber. The user's copy
            // wins and we tell the renderer to surface a drift notice.
            let persisted = false;
            let canApply = !context.projectId;
            if (context.projectId && currentDoc.revision !== context.document.revision) {
              try {
                const store = getMotionProjectStore();
                await store.saveProject(context.projectId, currentDoc, {
                  expectedRevision: context.document.revision,
                });
                persisted = true;
                canApply = true;
              } catch (saveErr) {
                if (
                  saveErr instanceof MotionProjectError &&
                  saveErr.code === 'MOTION_SAVE_CONFLICT'
                ) {
                  if (!mainWindow.isDestroyed()) {
                    mainWindow.webContents.send('motion-copilot:drift', {
                      projectId: context.projectId,
                      expectedRevision: context.document.revision,
                      message:
                        'The project changed in the editor while the copilot was working. ' +
                        'Your editor version was kept; the copilot changes were not saved. ' +
                        'Re-run the request to apply them on top of your latest edits.',
                    });
                  }
                } else {
                  // The disk write failed, but the tool-built document is still
                  // valid in memory. Hand it to the editor as unsaved so the
                  // user's normal save path can retry instead of losing the turn.
                  canApply = true;
                  console.error('Motion copilot save failed:', saveErr);
                }
              }
            }

            const changed = currentDoc.revision !== context.document.revision;
            if (changed && canApply && !mainWindow.isDestroyed()) {
              // Push the document the tools built back into the editor. The
              // renderer only applies it when its own revision still matches
              // `baseRevision`, so a user edit made during the turn wins.
              mainWindow.webContents.send('motion:document-changed', {
                projectId: context.projectId,
                document: currentDoc,
                baseRevision: context.document.revision,
                persisted,
              });
            }

            // Capture token usage for the motion copilot turn
            const motionUsage = (result as any).usage;
            let motionUsageData = undefined;
            if (motionUsage) {
              motionUsageData = captureUsage(getDb(), {
                sessionId: `motion-copilot-${runId}`,
                turnNumber: messages.length,
                provider: target.providerId,
                model: target.modelId,
                usage: motionUsage,
                agentName: 'motion-copilot',
              });
            }

            mainWindow.webContents.send('motion-copilot:stream-done', {
              runId,
              usage: motionUsageData
                ? {
                    recordedAt: motionUsageData.createdAt,
                    inputTokens: motionUsageData.inputTokens,
                    outputTokens: motionUsageData.outputTokens,
                    cacheReadTokens: motionUsageData.cacheReadTokens,
                    cacheCreatedTokens: motionUsageData.cacheCreatedTokens,
                    totalTokens:
                      motionUsageData.inputTokens +
                      motionUsageData.outputTokens +
                      motionUsageData.cacheReadTokens +
                      motionUsageData.cacheCreatedTokens,
                    estimatedCost: motionUsageData.estimatedCost,
                    provider: motionUsageData.provider,
                    model: motionUsageData.model,
                    agentName: motionUsageData.agentName,
                  }
                : undefined,
            });
            broadcastChanged();
            return;
          } catch (err) {
            lastError = err;

            const isLast = attempt === chain.length - 1;
            const canFallback =
              !emitted && !isLast && isRetryableProviderError(err);

            if (!canFallback) break;

            const next = chain[attempt + 1];
            if (!mainWindow.isDestroyed()) {
              mainWindow.webContents.send('motion-copilot:stream-fallback', {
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
