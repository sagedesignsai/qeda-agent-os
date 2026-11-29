/**
 * main/blender/live/session.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * "Open Blender and connect" as one operation, shared by the panel's Launch
 * button and the agent's `builder.live.launch` tool.
 *
 * Order matters: adopt an already-running add-on first, only then spawn, and
 * finally wait for the socket. That keeps a second Blender from starting when
 * the user already has one open and answering.
 */

import type { BuilderLiveStatus } from '../../../lib/builder/live';
import { blenderLauncher } from './launcher';
import { builderLiveService } from './service';

export interface LiveBlenderLaunchResult {
  launched: boolean;
  alreadyRunning?: boolean;
  pid?: number;
  path?: string;
  error?: string;
  status: BuilderLiveStatus;
}

export async function launchLiveBlender(): Promise<LiveBlenderLaunchResult> {
  if (builderLiveService.getStatus().state === 'connected') {
    return {
      launched: false,
      alreadyRunning: true,
      status: builderLiveService.getStatus(),
    };
  }

  // A Blender that is already open with the add-on running should be adopted
  // rather than duplicated. A closed port fails immediately.
  const probe = await builderLiveService.connect();
  if (probe.state === 'connected') {
    return { launched: false, alreadyRunning: true, status: probe };
  }

  const endpoint = builderLiveService.getEndpoint();
  const localHost = ['127.0.0.1', '::1', 'localhost'].includes(
    endpoint.host.toLowerCase(),
  );
  if (!localHost) {
    return {
      launched: false,
      error: `Live Blender is configured at ${endpoint.host}:${endpoint.port}. Launch only starts a local Blender; connect to the remote session instead.`,
      status: builderLiveService.getStatus(),
    };
  }

  const launch = await blenderLauncher.launch(endpoint);
  if (!launch.launched && !launch.alreadyRunning) {
    return { ...launch, status: builderLiveService.getStatus() };
  }

  // Blender's add-on starts its socket during startup. Wait for it instead of
  // making the user click Connect again a second later.
  const status = await builderLiveService.connectWithRetry(20_000);
  return { ...launch, status };
}
