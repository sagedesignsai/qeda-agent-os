/**
 * components/settings/views/IntegrationsView.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Settings → Integrations: the canonical home for external *accounts*.
 *
 * Phase 1 covers the ChatGPT plan connection (browser OAuth, multi-account
 * switch, plan consent, sign-out/revocation, usage link). API keys and
 * developer connections still live with the features that use them; the links
 * at the bottom make that discoverable instead of pretending this page owns
 * everything already.
 *
 * Sign-in only ever happens here. AI & Models shows a compact status row and
 * deep-links to this card, which keeps one set of account controls rather than
 * two subtly divergent copies.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CheckCircleIcon,
  CpuIcon,
  ExternalLinkIcon,
  KeyIcon,
  PlusIcon,
  SparklesIcon,
} from 'lucide-react';
import {
  describeChatGPTAccount,
  useChatGPTAccounts,
} from '../chatgpt-accounts';
import { useSettingsNavigation } from '../settings-navigation';

export function IntegrationsView() {
  const {
    status,
    activeAccount,
    busy,
    signIn,
    signOut,
    selectAccount,
    openUsage,
  } = useChatGPTAccounts();
  const { goToSection } = useSettingsNavigation();

  const accounts = status?.accounts ?? [];
  const planEnabled = Boolean(activeAccount?.signedIn && activeAccount.planUsageEnabled);
  const needsConsent = Boolean(
    activeAccount?.signedIn && !activeAccount.planUsageEnabled,
  );

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h3 className="text-sm font-medium">Connected accounts</h3>
        <p className="text-xs text-muted-foreground">
          Sign in once and let Qeda use the account you choose. Credentials are
          kept in OS-backed encrypted storage; they never enter the chat
          renderer.
        </p>
      </div>

      <section
        id="integration-chatgpt"
        tabIndex={-1}
        aria-busy={busy}
        className="space-y-3 rounded-lg border border-border/60 p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
              <SparklesIcon className="size-4 text-muted-foreground" />
            </span>
            <div className="grid gap-0.5">
              <Label className="text-sm">ChatGPT plan</Label>
              <p className="max-w-prose text-xs text-muted-foreground">
                Use an eligible ChatGPT plan through browser sign-in and the
                public Responses API. No API key required.
              </p>
            </div>
          </div>
          {planEnabled ? (
            <Badge variant="secondary" className="gap-1">
              <CheckCircleIcon className="size-3 text-green-500" />
              Connected
            </Badge>
          ) : needsConsent ? (
            <Badge variant="outline">Consent needed</Badge>
          ) : activeAccount ? (
            <Badge variant="outline">Sign in required</Badge>
          ) : (
            <Badge variant="outline">Not connected</Badge>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          {describeChatGPTAccount(activeAccount)}
        </p>

        {accounts.length > 1 && (
          <div className="space-y-1.5">
            <Label htmlFor="integration-chatgpt-account" className="text-xs">
              Active account
            </Label>
            <Select
              value={status?.activeAccountId ?? ''}
              onValueChange={(accountId) => void selectAccount(accountId)}
            >
              <SelectTrigger
                id="integration-chatgpt-account"
                className="w-full max-w-sm"
                disabled={busy}
              >
                <SelectValue placeholder="Choose a ChatGPT account…" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((account) => (
                  <SelectItem key={account.id} value={account.id}>
                    {account.label}
                    {!account.signedIn
                      ? ' · sign in required'
                      : !account.planUsageEnabled
                        ? ' · enable plan use'
                        : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {!activeAccount && (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => void signIn({})}
            >
              {busy ? 'Waiting…' : 'Continue with ChatGPT'}
            </Button>
          )}

          {activeAccount && !activeAccount.signedIn && (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() =>
                void signIn(
                  activeAccount.planUsageEnabled
                    ? { accountId: activeAccount.id }
                    : {
                        accountId: activeAccount.id,
                        requestPlanConsent: true,
                      },
                )
              }
            >
              {busy ? 'Waiting…' : 'Sign in'}
            </Button>
          )}

          {activeAccount?.signedIn && (
            <>
              {needsConsent && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void signIn({
                      accountId: activeAccount.id,
                      requestPlanConsent: true,
                    })
                  }
                >
                  {busy ? 'Waiting…' : 'Enable plan usage'}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void signOut()}
              >
                Sign out
              </Button>
            </>
          )}

          {accounts.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void signIn({ newAccount: true })}
            >
              <PlusIcon className="mr-1 size-3.5" />
              Add account
            </Button>
          )}

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void openUsage()}
          >
            Manage usage
            <ExternalLinkIcon className="ml-1 size-3" />
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          Sign-in opens your browser. Requests made with this account count
          toward its plan or credits, not OpenAI API billing; models and limits
          depend on your account.
        </p>
      </section>

      <Separator />

      <div className="space-y-2">
        <Label>More connections</Label>
        <p className="text-xs text-muted-foreground">
          API keys and developer connections stay with the feature that uses
          them for now.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              goToSection('models', { focusId: 'provider-select' })
            }
          >
            <KeyIcon className="mr-1 size-3.5" />
            AI provider keys
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => goToSection('builder')}
          >
            <CpuIcon className="mr-1 size-3.5" />
            GitHub, E2B &amp; MCP
          </Button>
        </div>
      </div>
    </div>
  );
}
