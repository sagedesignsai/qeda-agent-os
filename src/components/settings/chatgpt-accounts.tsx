/**
 * components/settings/chatgpt-accounts.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * One owner for ChatGPT-account state inside the Settings dialog.
 *
 * Before the Integrations section existed, AI & Models held the only copy of
 * this state and rendered all the controls. Both sections now need it, and the
 * dialog keeps every section mounted at once, so two independent copies would
 * drift the moment one tab refreshed a token or switched accounts.
 *
 * The provider therefore owns the IPC calls and exposes them through context.
 * Views subscribe to `status` for display and to `revision` for side effects —
 * AI & Models uses the latter to reload providers/models after a sign-in or
 * account switch that happened in Integrations.
 *
 * Secrets never enter the renderer: `chatgpt:status` returns only account
 * metadata, and every mutation returns the same sanitised shape.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type {
  ChatGPTSignInOptions,
  ChatGPTStatus,
} from '../../main/ai/chatgpt-account';

export type ChatGPTAccount = ChatGPTStatus['accounts'][number];

/** Human-readable status shared by the Integrations card and the Models row. */
export function describeChatGPTAccount(account?: ChatGPTAccount): string {
  if (!account) return 'Not connected. Sign in with your ChatGPT plan.';
  if (account.signedIn && account.planUsageEnabled) {
    return `Using ChatGPT plan as ${account.label}`;
  }
  if (account.signedIn) {
    return `${account.label} connected; plan usage is not enabled.`;
  }
  if (account.planUsageEnabled) {
    return `${account.label} is signed out. Sign in to use this plan.`;
  }
  return `${account.label} needs browser sign-in and plan-use consent.`;
}

interface ChatGPTAccountsContextValue {
  status: ChatGPTStatus | null;
  activeAccount: ChatGPTAccount | undefined;
  busy: boolean;
  /** Increments after every successful account mutation. */
  revision: number;
  reload: () => Promise<ChatGPTStatus | null>;
  signIn: (options?: ChatGPTSignInOptions) => Promise<ChatGPTStatus | null>;
  signOut: () => Promise<boolean | null>;
  selectAccount: (accountId: string) => Promise<ChatGPTStatus | null>;
  openUsage: () => Promise<void>;
  markPlanWelcomeSeen: () => Promise<void>;
}

const ChatGPTAccountsContext =
  createContext<ChatGPTAccountsContextValue | null>(null);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function ChatGPTAccountsProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<ChatGPTStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [welcomeOpen, setWelcomeOpen] = useState(false);

  // Sign-out needs the *current* active account id; keeping it in a ref avoids
  // rebuilding the callback (and re-registering it in consumers) on each status
  // change.
  const statusRef = useRef<ChatGPTStatus | null>(status);
  statusRef.current = status;

  const reload = useCallback(async () => {
    try {
      const next = await window.electron.ipc.invoke<ChatGPTStatus>(
        'chatgpt:status',
      );
      setStatus(next ?? null);
      return next ?? null;
    } catch {
      // A failed status read is not actionable; the card falls back to the
      // "not connected" copy instead of showing a toast on every dialog open.
      setStatus(null);
      return null;
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const signIn = useCallback(async (options: ChatGPTSignInOptions = {}) => {
    setBusy(true);
    try {
      const next = await window.electron.ipc.invoke<ChatGPTStatus>(
        'chatgpt:signin',
        options,
      );
      setStatus(next);
      setRevision((value) => value + 1);
      const account = next.accounts.find(
        (entry) => entry.id === next.activeAccountId,
      );
      if (account?.planUsageEnabled) {
        toast.success('Signed in to ChatGPT.');
      } else {
        toast(
          'Connected to ChatGPT, but plan usage is not enabled. Choose “Enable plan usage” to grant access.',
        );
      }
      return next;
    } catch (error) {
      toast.error(`ChatGPT sign-in failed: ${errorMessage(error)}`);
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setBusy(true);
    try {
      const result = await window.electron.ipc.invoke<{
        revocationConfirmed: boolean;
      }>('chatgpt:signout', {
        accountId: statusRef.current?.activeAccountId,
      });
      await reload();
      setRevision((value) => value + 1);
      if (result.revocationConfirmed) {
        toast.success('Signed out of ChatGPT.');
      } else {
        toast.error(
          'Signed out locally, but ChatGPT could not confirm token revocation. Check your connected apps in ChatGPT settings.',
        );
      }
      return result.revocationConfirmed;
    } catch (error) {
      toast.error(`ChatGPT sign-out failed: ${errorMessage(error)}`);
      return null;
    } finally {
      setBusy(false);
    }
  }, [reload]);

  const selectAccount = useCallback(async (accountId: string) => {
    setBusy(true);
    try {
      const next = await window.electron.ipc.invoke<ChatGPTStatus>(
        'chatgpt:select-account',
        { accountId },
      );
      setStatus(next);
      setRevision((value) => value + 1);
      return next;
    } catch (error) {
      toast.error(`Could not switch ChatGPT account: ${errorMessage(error)}`);
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  const openUsage = useCallback(async () => {
    try {
      await window.electron.ipc.invoke('chatgpt:open-usage');
    } catch (error) {
      toast.error(
        `Could not open ChatGPT usage settings: ${errorMessage(error)}`,
      );
    }
  }, []);

  const markPlanWelcomeSeen = useCallback(async () => {
    try {
      const next = await window.electron.ipc.invoke<ChatGPTStatus>(
        'chatgpt:mark-plan-welcome-seen',
      );
      setStatus(next);
      setWelcomeOpen(false);
    } catch (error) {
      toast.error(`Could not save confirmation: ${errorMessage(error)}`);
    }
  }, []);

  const activeAccount = status?.accounts.find(
    (account) => account.id === status.activeAccountId,
  );

  // First-use guidance lives here rather than in a single view so it fires the
  // same way whether the user arrived via AI & Models or Integrations.
  useEffect(() => {
    if (
      activeAccount?.signedIn &&
      activeAccount.planUsageEnabled &&
      status?.planWelcomeSeen === false
    ) {
      setWelcomeOpen(true);
    }
  }, [
    activeAccount?.signedIn,
    activeAccount?.planUsageEnabled,
    status?.planWelcomeSeen,
  ]);

  const value = useMemo<ChatGPTAccountsContextValue>(
    () => ({
      status,
      activeAccount,
      busy,
      revision,
      reload,
      signIn,
      signOut,
      selectAccount,
      openUsage,
      markPlanWelcomeSeen,
    }),
    [
      status,
      activeAccount,
      busy,
      revision,
      reload,
      signIn,
      signOut,
      selectAccount,
      openUsage,
      markPlanWelcomeSeen,
    ],
  );

  return (
    <ChatGPTAccountsContext.Provider value={value}>
      {children}
      <Dialog open={welcomeOpen} onOpenChange={setWelcomeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>You’re using your ChatGPT plan</DialogTitle>
            <DialogDescription>
              Eligible AI requests in Qeda will use this ChatGPT account and
              count toward its plan or credits. This is separate from OpenAI API
              billing; limits depend on your account.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => void openUsage()}
            >
              Manage usage
            </Button>
            <Button type="button" onClick={() => void markPlanWelcomeSeen()}>
              Got it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ChatGPTAccountsContext.Provider>
  );
}

export function useChatGPTAccounts(): ChatGPTAccountsContextValue {
  const value = useContext(ChatGPTAccountsContext);
  if (!value) {
    throw new Error(
      'useChatGPTAccounts must be used inside ChatGPTAccountsProvider.',
    );
  }
  return value;
}
