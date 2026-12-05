import { createServer, type Server } from 'node:http';
import crypto from 'node:crypto';
import log from 'electron-log';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import {
  getSettings,
  isCredentialStorageAvailable,
  saveSettings,
  type AppSettings,
  type ChatGPTAccountSettings,
} from './settings';
import { buildChatGPTAuthorizationUrl } from './chatgpt-oauth-url';
import {
  accountList,
  getActiveChatGPTAccount,
  getChatGPTStatus,
  hasChatGPTPlanScope,
  isChatGPTAccountSignedIn,
  CHATGPT_PLAN_SCOPE,
  type ChatGPTSignInOptions,
  type ChatGPTStatus,
} from './chatgpt-account';

const DISCOVERY_URL = 'https://auth.openai.com/.well-known/openid-configuration';
const ISSUER = 'https://auth.openai.com';
const RESOURCE = 'https://api.openai.com/v1';
const TOKEN_REFRESH_MARGIN_MS = 60_000;
const CALLBACK_TIMEOUT_MS = 300_000;
const REQUEST_TIMEOUT_MS = 15_000;

interface OpenAIDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  revocation_endpoint: string;
  jwks_uri: string;
}

interface OAuthTokenResponse {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  token_type?: string;
  expires_in?: number;
  scope?: string;
  earliest_refresh_at?: number | string;
  error?: string;
  error_description?: string;
}

interface OAuthCallback {
  code?: string;
  clientId?: string;
  error?: string;
  errorDescription?: string;
}

let discoveryPromise: Promise<OpenAIDiscovery> | undefined;
let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;
let refreshTimer: ReturnType<typeof setInterval> | undefined;
const refreshes = new Map<string, Promise<string | undefined>>();
const refreshRetryAt = new Map<string, number>();
const refreshFailures = new Map<string, number>();
const signOutsInProgress = new Set<string>();

function safeHttpsEndpoint(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.origin === 'https://auth.openai.com';
  } catch {
    return false;
  }
}

async function getOpenAIDiscovery(): Promise<OpenAIDiscovery> {
  if (!discoveryPromise) {
    discoveryPromise = (async () => {
      const response = await fetch(DISCOVERY_URL, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) throw new Error('Could not load OpenAI sign-in configuration.');
      const value = (await response.json()) as Partial<OpenAIDiscovery>;
      if (
        value.issuer !== ISSUER ||
        !safeHttpsEndpoint(value.authorization_endpoint) ||
        !safeHttpsEndpoint(value.token_endpoint) ||
        !safeHttpsEndpoint(value.revocation_endpoint) ||
        !safeHttpsEndpoint(value.jwks_uri)
      ) {
        throw new Error('OpenAI sign-in configuration was invalid.');
      }
      return value as OpenAIDiscovery;
    })().catch((error) => {
      discoveryPromise = undefined;
      throw error;
    });
  }
  return discoveryPromise;
}

function generatePKCE(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto
    .createHash('sha256')
    .update(verifier)
    .digest('base64url');
  return { verifier, challenge };
}

interface LoopbackCallbackServer {
  redirectUri: string;
  callback: Promise<OAuthCallback>;
  close: () => void;
}

async function startLoopbackCallbackServer(
  expectedState: string,
): Promise<LoopbackCallbackServer> {
  let resolveCallback!: (callback: OAuthCallback) => void;
  let rejectCallback!: (error: Error) => void;
  const callback = new Promise<OAuthCallback>((resolve, reject) => {
    resolveCallback = resolve;
    rejectCallback = reject;
  });
  void callback.catch(() => undefined);

  let redirectUri = '';
  const server: Server = createServer((request, response) => {
    const host = request.headers.host;
    if (
      request.method !== 'GET' ||
      host !== new URL(redirectUri).host ||
      !request.url
    ) {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Invalid sign-in callback.');
      return;
    }

    const url = new URL(request.url, redirectUri);
    if (url.pathname !== '/auth/callback') {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found.');
      return;
    }

    if (url.searchParams.get('state') !== expectedState) {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Invalid sign-in state. Return to Qeda and try again.');
      return;
    }

    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'",
      'Content-Type': 'text/plain; charset=utf-8',
      'Referrer-Policy': 'no-referrer',
    });
    response.end('ChatGPT sign-in is complete. You can close this window.');
    resolveCallback({
      code: url.searchParams.get('code') ?? undefined,
      clientId: url.searchParams.get('client_id') ?? undefined,
      error: url.searchParams.get('error') ?? undefined,
      errorDescription: url.searchParams.get('error_description') ?? undefined,
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Could not start the local ChatGPT sign-in callback.');
  }
  redirectUri = `http://127.0.0.1:${address.port}/auth/callback`;
  const timeout = setTimeout(
    () => rejectCallback(new Error('ChatGPT sign-in timed out.')),
    CALLBACK_TIMEOUT_MS,
  );
  timeout.unref?.();
  server.once('error', rejectCallback);

  return {
    redirectUri,
    callback,
    close: () => {
      clearTimeout(timeout);
      server.close();
    },
  };
}

function oauthErrorMessage(response: OAuthTokenResponse, status: number): string {
  const code = response.error || `HTTP ${status}`;
  const detail = response.error_description?.slice(0, 240);
  return `ChatGPT authorization failed (${code})${detail ? `: ${detail}` : '.'}`;
}

async function postOAuthForm(
  endpoint: string,
  params: URLSearchParams,
): Promise<OAuthTokenResponse> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const data = (await response.json().catch(() => ({}))) as OAuthTokenResponse;
  if (!response.ok) throw new Error(oauthErrorMessage(data, response.status));
  return data;
}

function timestamp(value: number | string | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 10_000_000_000 ? value * 1000 : value;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? undefined : parsed;
  }
  return undefined;
}

async function verifyIdentityToken(
  token: string,
  clientId: string,
  expectedNonce?: string,
): Promise<JWTPayload> {
  const discovery = await getOpenAIDiscovery();
  jwks ??= createRemoteJWKSet(new URL(discovery.jwks_uri));
  const { payload } = await jwtVerify(token, jwks, {
    issuer: ISSUER,
    audience: clientId,
    requiredClaims: ['sub', 'exp', 'iat'],
    clockTolerance: 5,
  });
  if (expectedNonce && payload.nonce !== expectedNonce) {
    throw new Error('ChatGPT sign-in returned an invalid nonce. Please try again.');
  }
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
    throw new Error('ChatGPT sign-in did not return a valid account identity.');
  }
  return payload;
}

function normalizedScopes(scope: string | undefined): string {
  return [...new Set(scope?.split(/\s+/).filter(Boolean) ?? [])].join(' ');
}

function tokenExpiry(expiresIn: number | undefined): number {
  const duration =
    typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 0
      ? expiresIn
      : 3600;
  return Date.now() + duration * 1000;
}

function isIssuedClientId(value: string | undefined): value is string {
  return Boolean(value && /^oaiapp_[A-Za-z0-9._-]+$/.test(value));
}

function saveAccounts(
  settings: AppSettings,
  accounts: ChatGPTAccountSettings[],
  activeAccountId = settings.chatgptActiveAccountId,
): void {
  saveSettings({
    ...settings,
    chatgptAuth: undefined,
    chatgptAccounts: accounts,
    ...(activeAccountId ? { chatgptActiveAccountId: activeAccountId } : {}),
  });
}

let signInInFlight: Promise<ChatGPTStatus> | undefined;

export function performChatGPTSignIn(
  options: ChatGPTSignInOptions = {},
): Promise<ChatGPTStatus> {
  if (signInInFlight) {
    return Promise.reject(new Error('A ChatGPT sign-in is already in progress.'));
  }
  signInInFlight = signIn(options).finally(() => {
    signInInFlight = undefined;
  });
  return signInInFlight;
}

async function signIn(options: ChatGPTSignInOptions): Promise<ChatGPTStatus> {
  if (!isCredentialStorageAvailable()) {
    throw new Error(
      'ChatGPT sign-in requires OS secure storage. Enable a system keychain and try again; OAuth tokens will not be stored in plaintext.',
    );
  }
  const settings = getSettings();
  const accounts = accountList(settings);
  const account = options.newAccount
    ? undefined
    : options.accountId
      ? accounts.find((entry) => entry.clientId === options.accountId)
      : getActiveChatGPTAccount(settings);
  if (options.accountId && !account) {
    throw new Error('That saved ChatGPT account is no longer available.');
  }
  if (account && signOutsInProgress.has(account.clientId)) {
    throw new Error('ChatGPT sign-out is already in progress for this account.');
  }

  const storedHostId = settings.chatgptHostId ?? settings.chatgptAuth?.hostId;
  const hostId = storedHostId
    ? storedHostId.startsWith('urn:uuid:')
      ? storedHostId
      : `urn:uuid:${storedHostId}`
    : `urn:uuid:${crypto.randomUUID()}`;
  if (settings.chatgptHostId !== hostId) {
    saveSettings({ ...settings, chatgptHostId: hostId });
  }
  const { verifier, challenge } = generatePKCE();
  const state = crypto.randomBytes(32).toString('base64url');
  const nonce = crypto.randomBytes(32).toString('base64url');
  const discovery = await getOpenAIDiscovery();
  const callbackServer = await startLoopbackCallbackServer(state);

  try {
    const authUrl = buildChatGPTAuthorizationUrl({
      authorizationEndpoint: discovery.authorization_endpoint,
      redirectUri: callbackServer.redirectUri,
      state,
      nonce,
      challenge,
      hostId,
      requestPlanConsent: options.requestPlanConsent,
      account,
    });
    const { shell } = await import('electron');
    await shell.openExternal(authUrl);
    const result = await callbackServer.callback;
    if (result.error) {
      if (result.error === 'access_denied') {
        throw new Error(
          'ChatGPT plan usage was not enabled. You can try again and approve the requested permission in the browser.',
        );
      }
      throw new Error(
        `ChatGPT sign-in was not completed (${result.error}). ${result.errorDescription ?? ''}`.trim(),
      );
    }
    if (!result.code) throw new Error('ChatGPT did not return an authorization code.');

    let clientId: string;
    if (account) {
      if (result.clientId && result.clientId !== account.clientId) {
        throw new Error('ChatGPT returned a different account registration. Please retry.');
      }
      clientId = account.clientId;
    } else {
      if (!isIssuedClientId(result.clientId)) {
        throw new Error('ChatGPT did not complete the new app registration. Please retry.');
      }
      clientId = result.clientId;
    }

    const token = await postOAuthForm(
      discovery.token_endpoint,
      new URLSearchParams({
        grant_type: 'authorization_code',
        code: result.code,
        redirect_uri: callbackServer.redirectUri,
        client_id: clientId,
        code_verifier: verifier,
        resource: RESOURCE,
      }),
    );
    if (!token.access_token || !token.id_token) {
      throw new Error('ChatGPT returned an incomplete sign-in response. Please retry.');
    }
    if (token.token_type && token.token_type.toLowerCase() !== 'bearer') {
      throw new Error('ChatGPT returned an unsupported token type.');
    }
    // The token response is authoritative. Missing plan scope means identity
    // sign-in succeeded, but plan use remains disabled until explicit consent.
    const scopes = normalizedScopes(token.scope);
    const identity = await verifyIdentityToken(token.id_token, clientId, nonce);
    if (account && account.subject && account.subject !== identity.sub) {
      throw new Error(
        'The selected ChatGPT account did not match its saved registration. No credentials were changed.',
      );
    }
    const latestSettings = getSettings();
    const latestAccounts = accountList(latestSettings);
    const collision = latestAccounts.find((entry) => entry.clientId === clientId);
    if (collision && collision.subject && collision.subject !== identity.sub) {
      throw new Error(
        'This ChatGPT registration is already associated with a different account. No credentials were changed.',
      );
    }

    const nextAccount: ChatGPTAccountSettings = {
      clientId,
      label: `${
        typeof identity.email === 'string' && identity.email_verified === true
          ? identity.email
          : 'ChatGPT account'
      } · ${clientId.slice(-6)}`,
      hostId,
      subject: identity.sub,
      ...(typeof identity.email === 'string' ? { email: identity.email } : {}),
      ...(typeof identity.email_verified === 'boolean'
        ? { emailVerified: identity.email_verified }
        : {}),
      scopes,
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      idToken: token.id_token,
      expiresAt: tokenExpiry(token.expires_in),
      earliestRefreshAt: timestamp(token.earliest_refresh_at),
    };
    const nextAccounts = [
      ...latestAccounts.filter((entry) => entry.clientId !== clientId),
      nextAccount,
    ];
    saveSettings({
      ...latestSettings,
      chatgptHostId: hostId,
      chatgptAccounts: nextAccounts,
      chatgptActiveAccountId: clientId,
      chatgptAuth: undefined,
    });
    return getChatGPTStatus(getSettings());
  } finally {
    callbackServer.close();
  }
}

function updateAccount(
  accountId: string,
  updated: ChatGPTAccountSettings,
): void {
  const settings = getSettings();
  const existingAccounts = accountList(settings);
  if (!existingAccounts.some((account) => account.clientId === accountId)) return;
  const accounts = existingAccounts.map((account) =>
    account.clientId === accountId ? updated : account,
  );
  saveAccounts(settings, accounts);
}

const TERMINAL_REFRESH_ERRORS = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
]);

async function refreshAccountToken(
  accountId: string,
): Promise<string | undefined> {
  if (signOutsInProgress.has(accountId)) return undefined;
  const settings = getSettings();
  const account = accountList(settings).find((entry) => entry.clientId === accountId);
  if (!account || !hasChatGPTPlanScope(account)) return undefined;
  const now = Date.now();
  if (
    account.accessToken &&
    account.expiresAt &&
    account.expiresAt > now + TOKEN_REFRESH_MARGIN_MS
  ) {
    return account.accessToken;
  }
  if (account.earliestRefreshAt && account.earliestRefreshAt > now) {
    return account.accessToken;
  }
  if (!account.refreshToken) return undefined;
  if ((refreshRetryAt.get(accountId) ?? 0) > now) {
    return account.accessToken && (account.expiresAt ?? 0) > now
      ? account.accessToken
      : undefined;
  }

  try {
    const discovery = await getOpenAIDiscovery();
    const token = await postOAuthForm(
      discovery.token_endpoint,
      new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: account.refreshToken,
        client_id: account.clientId,
        resource: RESOURCE,
      }),
    );
    if (!token.access_token) throw new Error('ChatGPT returned no refreshed access token.');
    const scopes = token.scope ? normalizedScopes(token.scope) : account.scopes;
    if (!scopes || !scopes.split(/\s+/).includes(CHATGPT_PLAN_SCOPE)) {
      throw new Error('ChatGPT plan permission is no longer available.');
    }
    let updatedIdToken = account.idToken;
    if (token.id_token) {
      const identity = await verifyIdentityToken(token.id_token, account.clientId);
      if (account.subject && identity.sub !== account.subject) {
        throw new Error('ChatGPT refreshed a different account identity.');
      }
      updatedIdToken = token.id_token;
    }
    const updated: ChatGPTAccountSettings = {
      ...account,
      scopes,
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? account.refreshToken,
      idToken: updatedIdToken,
      expiresAt: tokenExpiry(token.expires_in),
      earliestRefreshAt: timestamp(token.earliest_refresh_at),
    };
    updateAccount(accountId, updated);
    refreshRetryAt.delete(accountId);
    refreshFailures.delete(accountId);
    return updated.accessToken;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const terminalError = [...TERMINAL_REFRESH_ERRORS].find((code) =>
      message.includes(`(${code})`),
    );
    if (terminalError) {
      updateAccount(accountId, {
        ...account,
        accessToken: undefined,
        refreshToken: undefined,
        idToken: undefined,
        expiresAt: undefined,
        earliestRefreshAt: undefined,
      });
      refreshRetryAt.delete(accountId);
      refreshFailures.delete(accountId);
      return undefined;
    }
    const failures = (refreshFailures.get(accountId) ?? 0) + 1;
    refreshFailures.set(accountId, failures);
    const delay = Math.min(30_000 * 2 ** (failures - 1), 15 * 60_000);
    refreshRetryAt.set(accountId, now + delay);
    if (account.accessToken && (account.expiresAt ?? 0) > now) {
      return account.accessToken;
    }
    throw new Error('Unable to refresh the ChatGPT session. Please try signing in again.');
  }
}

export function refreshChatGPTToken(
  accountId?: string,
): Promise<string | undefined> {
  const settings = getSettings();
  const account = accountId
    ? accountList(settings).find((entry) => entry.clientId === accountId)
    : getActiveChatGPTAccount(settings);
  if (!account || signOutsInProgress.has(account.clientId)) {
    return Promise.resolve(undefined);
  }
  const pending = refreshes.get(account.clientId);
  if (pending) return pending;
  const refresh = refreshAccountToken(account.clientId).finally(() => {
    refreshes.delete(account.clientId);
  });
  refreshes.set(account.clientId, refresh);
  return refresh;
}

export async function performChatGPTSignOut(
  accountId?: string,
): Promise<{ revocationConfirmed: boolean }> {
  if (!isCredentialStorageAvailable()) {
    throw new Error(
      'OS secure storage is unavailable, so ChatGPT tokens cannot be read or revoked. Enable the system keychain and try again.',
    );
  }
  const initialSettings = getSettings();
  const initialAccount = accountId
    ? accountList(initialSettings).find((entry) => entry.clientId === accountId)
    : getActiveChatGPTAccount(initialSettings);
  if (!initialAccount) return { revocationConfirmed: true };

  const targetId = initialAccount.clientId;
  signOutsInProgress.add(targetId);
  try {
    await refreshes.get(targetId)?.catch(() => undefined);
    const settings = getSettings();
    const account = accountList(settings).find(
      (entry) => entry.clientId === targetId,
    );
    if (!account) return { revocationConfirmed: true };

    let revocationConfirmed = !account.refreshToken;
    if (account.refreshToken) {
      try {
        const discovery = await getOpenAIDiscovery();
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            const response = await fetch(discovery.revocation_endpoint, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({
                token: account.refreshToken,
                token_type_hint: 'refresh_token',
                client_id: account.clientId,
              }).toString(),
              signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            });
            if (response.status === 200) {
              revocationConfirmed = true;
              break;
            }
            if (response.status < 500) break;
          } catch {
            if (attempt === 2) break;
          }
          await new Promise((resolve) =>
            setTimeout(resolve, 250 * 2 ** attempt),
          );
        }
      } catch {
        revocationConfirmed = false;
      }
    }

    const latestSettings = getSettings();
    const accounts = accountList(latestSettings).map((entry) =>
      entry.clientId === targetId
        ? {
            ...entry,
            accessToken: undefined,
            refreshToken: undefined,
            idToken: undefined,
            expiresAt: undefined,
            earliestRefreshAt: undefined,
          }
        : entry,
    );
    const nextActive =
      accounts.find(
        (entry) =>
          entry.clientId !== targetId && isChatGPTAccountSignedIn(entry),
      )?.clientId ?? targetId;
    saveAccounts(latestSettings, accounts, nextActive);
    refreshRetryAt.delete(targetId);
    refreshFailures.delete(targetId);
    return { revocationConfirmed };
  } finally {
    signOutsInProgress.delete(targetId);
  }
}

/** Refresh stored sessions before expiry; each account refresh is serialized. */
export function startChatGPTTokenRefresh(): void {
  if (refreshTimer) return;

  const refresh = async () => {
    const accounts = accountList(getSettings());
    await Promise.all(
      accounts.map(async (account) => {
        try {
          await refreshChatGPTToken(account.clientId);
        } catch {
          log.warn('[chatgpt-auth] ChatGPT token refresh failed.');
        }
      }),
    );
  };

  void refresh();
  refreshTimer = setInterval(() => void refresh(), 30_000);
  refreshTimer.unref?.();
}

export async function openChatGPTUsageSettings(): Promise<void> {
  const { shell } = await import('electron');
  await shell.openExternal('https://chatgpt.com/settings/usage');
}
