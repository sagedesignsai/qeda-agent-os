import { getSettings, type AppSettings, type ChatGPTAccountSettings } from './settings';

export const CHATGPT_PLAN_SCOPE = 'chatgpt.tokens.use.direct';

export interface ChatGPTAccountStatus {
  id: string;
  label: string;
  signedIn: boolean;
  planUsageEnabled: boolean;
  expiresAt?: number;
}

export interface ChatGPTStatus {
  accounts: ChatGPTAccountStatus[];
  activeAccountId?: string;
  planWelcomeSeen: boolean;
}

export interface ChatGPTSignInOptions {
  /** Reuse one saved account registration instead of creating a new one. */
  accountId?: string;
  /** Start a distinct dynamic registration for another ChatGPT account. */
  newAccount?: boolean;
  /** Show the plan-use consent screen after an explicit user choice. */
  requestPlanConsent?: boolean;
}

export function accountList(settings: AppSettings): ChatGPTAccountSettings[] {
  const accounts = settings.chatgptAccounts ?? [];
  if (accounts.length > 0) return accounts;

  const legacy = settings.chatgptAuth;
  if (
    !legacy?.clientId ||
    !legacy.scopes?.split(/\s+/).includes(CHATGPT_PLAN_SCOPE)
  ) {
    return [];
  }
  return [{ ...legacy, clientId: legacy.clientId }];
}

export function hasChatGPTPlanScope(account: ChatGPTAccountSettings): boolean {
  return Boolean(account.scopes?.split(/\s+/).includes(CHATGPT_PLAN_SCOPE));
}

export function getActiveChatGPTAccount(
  settings: AppSettings = getSettings(),
): ChatGPTAccountSettings | undefined {
  const accounts = accountList(settings);
  return (
    accounts.find((account) => account.clientId === settings.chatgptActiveAccountId) ??
    accounts.find((account) => account.accessToken && hasChatGPTPlanScope(account)) ??
    accounts[0]
  );
}

export function isChatGPTAccountSignedIn(
  account: ChatGPTAccountSettings,
): boolean {
  return Boolean(
    account.subject &&
      ((account.accessToken &&
        (!account.expiresAt || account.expiresAt > Date.now())) ||
        account.refreshToken),
  );
}

export function getChatGPTStatus(
  settings: AppSettings = getSettings(),
): ChatGPTStatus {
  const accounts = accountList(settings);
  return {
    accounts: accounts.map((account, index) => ({
      id: account.clientId,
      label:
        account.label ??
        `${account.email && account.emailVerified ? account.email : `ChatGPT account ${index + 1}`} · ${account.clientId.slice(-6)}`,
      signedIn: isChatGPTAccountSignedIn(account),
      planUsageEnabled: hasChatGPTPlanScope(account),
      ...(account.expiresAt ? { expiresAt: account.expiresAt } : {}),
    })),
    ...(settings.chatgptActiveAccountId
      ? { activeAccountId: settings.chatgptActiveAccountId }
      : {}),
    planWelcomeSeen: settings.chatgptPlanWelcomeSeen === true,
  };
}