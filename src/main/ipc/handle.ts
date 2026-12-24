/**
 * Typed ipcMain.handle wrapper. Channel names and payloads are checked against
 * the shared IpcChannels contract.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { IpcChannels } from '@qeda/ipc-contracts';

type RequestChannel = {
  [K in keyof IpcChannels]: IpcChannels[K] extends { req: unknown; res: unknown }
    ? K
    : never;
}[keyof IpcChannels];

type ChannelReq<C extends RequestChannel> = IpcChannels[C] extends {
  req: infer Req;
}
  ? Req
  : never;

type ChannelRes<C extends RequestChannel> = IpcChannels[C] extends {
  res: infer Res;
}
  ? Res
  : never;

export function handleIpc<C extends RequestChannel>(
  channel: C,
  handler: (
    event: IpcMainInvokeEvent,
    payload: ChannelReq<C>,
  ) => ChannelRes<C> | Promise<ChannelRes<C>>,
): void {
  ipcMain.handle(channel, (event, payload) =>
    handler(event, payload as ChannelReq<C>),
  );
}
