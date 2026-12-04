/**
 * ipc/handlers/studio-voiceover-copilot.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * IPC handlers for the Studio Voiceover Copilot Agent.
 *
 * Streams agent turns, tool calls, and results back to the renderer over
 * `studio:voiceover-stream-*` channels.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { type UIMessage } from 'ai';
import { ipcMain, type BrowserWindow } from 'electron';
import { prepareModelMessages } from '../../ai/messages.js';
import { resolveModelChain } from '../../ai/provider.js';
import { createStudioVoiceoverCopilotAgent } from '../../ai/studio-voiceover-copilot-agent.js';
import { isRetryableProviderError, describeFallbackReason, isOutputChunk } from '../../ai/fallback.js';

export function registerStudioVoiceoverCopilotHandlers({
  mainWindow,
}: {
  mainWindow: BrowserWindow;
}): void {
  ipcMain.handle(
    'studio:voiceover-chat',
    async (
      _e,
      {
        messages,
        context,
      }: {
        messages: UIMessage[];
        context: {
          trackNotes?: string;
          projectId?: string;
        };
      },
    ) => {
      const fail = (err: unknown) => {
        if (
          mainWindow.isDestroyed() ||
          mainWindow.webContents.isDestroyed()
        ) return;
        mainWindow.webContents.send('studio:voiceover-stream-error', {
          error:
            err instanceof Error
              ? err.message
              : String(err),
        });
      };

      const abortController = new AbortController();

      try {
        const modelMessages = await prepareModelMessages(messages);
        const chain = await resolveModelChain();
        if (chain.length === 0) {
          throw new Error(
            'No model configured. Pick a provider and model in Settings.',
          );
        }

        let lastError: unknown;

        for (let attempt = 0; attempt < chain.length; attempt += 1) {
          const target = chain[attempt];
          let emitted = false;

          try {
            const agent = createStudioVoiceoverCopilotAgent({
              target,
              trackNotes: context?.trackNotes,
              projectId: context?.projectId,
            });

            const result = await agent.stream({
              messages: modelMessages,
              abortSignal: abortController.signal,
            });

            let streamError: unknown;
            for await (const chunk of result.fullStream) {
              if (abortController.signal.aborted) break;

              emitted = true;
              if (
                mainWindow.isDestroyed() ||
                mainWindow.webContents.isDestroyed()
              ) {
                abortController.abort();
                break;
              }

              if (chunk?.type === 'error') {
                streamError = chunk.error;
                break;
              }

              mainWindow.webContents.send(
                'studio:voiceover-stream-chunk',
                JSON.stringify(chunk),
              );
            }

            if (streamError) throw streamError;

            mainWindow.webContents.send('studio:voiceover-stream-done', {});
            return;
          } catch (err) {
            lastError = err;

            // If it's not a provider error, fail immediately
            if (!isRetryableProviderError(err)) {
              throw err;
            }

            // If this is the last attempt, fail
            if (attempt === chain.length - 1) {
              throw err;
            }

            // Otherwise, notify of fallback and try next provider
            if (emitted && isOutputChunk((err as any)?.type)) {
              const reason = describeFallbackReason(err);
              mainWindow.webContents.send(
                'studio:voiceover-stream-fallback',
                { reason },
              );
            }
          }
        }

        fail(
          lastError ||
            new Error(
              'Unknown error. No model configured or fallback chain exhausted.',
            ),
        );
      } catch (err) {
        fail(err);
      }
    },
  );
}
