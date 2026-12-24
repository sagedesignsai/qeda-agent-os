/** OpenCode installation and plugin registration contracts. */

export type OpenCodeInstallState =
  | 'not-installed'
  | 'installed-not-running'
  | 'installed-unsupported'
  | 'running-unsupported'
  | 'connected'
  | 'error';

export interface OpenCodeDetection {
  state: OpenCodeInstallState;
  version: string | null;
  binaryPath: string | null;
  serviceUrl: string | null;
  message: string;
}

export interface RegistrationResult {
  ok: boolean;
  configPath: string;
  pluginEntry: string;
  added: boolean;
  message: string;
}
