/**
 * Renderer TTS IPC helper. The TTS engine stays in the desktop host; Studio
 * only speaks the shared contract.
 */

import type {
  TtsAsset,
  TtsAssetPage,
  TtsAssetQuery,
  TtsCapabilities,
  TtsExportRequest,
  TtsExportResult,
  TtsGenerateRequest,
  TtsProgress,
  TtsResult,
  TtsVoiceCatalog,
  TtsVoiceQuery,
} from '@qeda/ipc-contracts';

function invoke<T>(channel: string, payload?: unknown): Promise<T> {
  return window.electron.ipc.invoke<T>(channel, payload);
}

export const ttsClient = {
  capabilities(): Promise<TtsResult<TtsCapabilities[]>> {
    return invoke('tts:capabilities');
  },
  voices(query?: TtsVoiceQuery): Promise<TtsResult<TtsVoiceCatalog>> {
    return invoke('tts:voices', query);
  },
  generate(req: TtsGenerateRequest): Promise<TtsResult<TtsAsset>> {
    return invoke('tts:generate', req);
  },
  cancel(requestId: string): Promise<{ ok: boolean }> {
    return invoke('tts:cancel', { requestId });
  },
  list(query?: TtsAssetQuery): Promise<TtsAssetPage> {
    return invoke('tts:list', query ?? {});
  },
  exportAsset(req: TtsExportRequest): Promise<TtsExportResult> {
    return invoke('tts:export', req);
  },
  onProgress(listener: (progress: TtsProgress) => void): () => void {
    return window.electron.ipc.on('tts:progress', (payload) => {
      listener(payload as TtsProgress);
    });
  },
};
