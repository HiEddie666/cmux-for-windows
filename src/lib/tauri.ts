import * as coreApi from '@tauri-apps/api/core';
import * as eventApi from '@tauri-apps/api/event';
import type { InvokeArgs } from '@tauri-apps/api/core';
import type { UnlistenFn } from '@tauri-apps/api/event';
import type { ShellType } from '../types';

type InvokeFn = <T>(cmd: string, args?: InvokeArgs) => Promise<T>;
type ListenFn = <T>(
  event: string,
  handler: (event: { payload: T }) => void,
) => Promise<UnlistenFn>;

export interface TerminalBridge {
  spawnPaneSession: (workspaceId: string, paneId: string, shellType: ShellType) => Promise<void>;
  writePaneInput: (paneId: string, data: string) => Promise<void>;
  subscribePaneOutput: (paneId: string, callback: (data: string) => void) => Promise<UnlistenFn>;
}

const noopUnlisten: UnlistenFn = () => undefined;
const noopInvoke: InvokeFn = async () => undefined as never;
const noopListen: ListenFn = async () => noopUnlisten;

const tauriInvoke = ('invoke' in coreApi ? (coreApi as { invoke: InvokeFn }).invoke : noopInvoke) as InvokeFn;
const tauriListen = ('listen' in eventApi ? (eventApi as { listen: ListenFn }).listen : noopListen) as ListenFn;

const shouldUseNoopBridge = (invokeImpl: InvokeFn, listenImpl: ListenFn) =>
  !coreApi.isTauri() && invokeImpl === tauriInvoke && listenImpl === tauriListen;

const warnBridgeFailure = (action: string, error: unknown) => {
  console.warn(`[terminalBridge] ${action} is unavailable.`, error);
};

export function createTerminalBridge(
  invokeImpl: InvokeFn = tauriInvoke,
  listenImpl: ListenFn = tauriListen,
): TerminalBridge {
  let isDisabled = false;
  const disableBridge = (action: string, error: unknown) => {
    if (!isDisabled) {
      warnBridgeFailure(action, error);
    }

    isDisabled = true;
  };

  return {
    async spawnPaneSession(workspaceId, paneId, shellType) {
      if (isDisabled || shouldUseNoopBridge(invokeImpl, listenImpl)) {
        return;
      }

      try {
        await invokeImpl('spawn_pane_session', {
          workspaceId,
          paneId,
          shellType,
        });
      } catch (error) {
        disableBridge('spawnPaneSession', error);
      }
    },
    async writePaneInput(paneId, data) {
      if (isDisabled || shouldUseNoopBridge(invokeImpl, listenImpl)) {
        return;
      }

      try {
        await invokeImpl('write_pane_input', { paneId, data });
      } catch (error) {
        disableBridge('writePaneInput', error);
      }
    },
    async subscribePaneOutput(paneId, callback) {
      if (isDisabled || shouldUseNoopBridge(invokeImpl, listenImpl)) {
        return noopUnlisten;
      }

      try {
        return await listenImpl<string>(`pane-output:${paneId}`, (event) => {
          callback(event.payload);
        });
      } catch (error) {
        disableBridge('subscribePaneOutput', error);
        return noopUnlisten;
      }
    },
  };
}

export const terminalBridge = createTerminalBridge();
