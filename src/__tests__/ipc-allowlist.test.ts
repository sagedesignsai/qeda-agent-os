/**
 * Preload IPC allowlist: declared channels and renderer event streams pass,
 * arbitrary strings are rejected.
 */

import {
  IPC_CHANNEL_ALLOWLIST,
  isAllowedIpcChannel,
} from '@qeda/ipc-contracts';
import { isPreloadChannelAllowed } from '../main/preload';

describe('IPC allowlist', () => {
  it('allows declared request and stream channels', () => {
    expect(isAllowedIpcChannel('diagnostics:context-state')).toBe(true);
    expect(isAllowedIpcChannel('agent:stream-chunk')).toBe(true);
    expect(isAllowedIpcChannel('agent:chat')).toBe(true);
    expect(isPreloadChannelAllowed('copilot:stream-done')).toBe(true);
  });

  it('allows undeclared channels the renderer still uses', () => {
    expect(isAllowedIpcChannel('studio:voiceover-chat')).toBe(true);
    expect(isAllowedIpcChannel('pty:run-command')).toBe(true);
  });

  it('blocks arbitrary IPC strings', () => {
    expect(isAllowedIpcChannel('fs:read-anything')).toBe(false);
    expect(isPreloadChannelAllowed('electron:internal')).toBe(false);
    expect(IPC_CHANNEL_ALLOWLIST.length).toBeGreaterThan(100);
  });
});
