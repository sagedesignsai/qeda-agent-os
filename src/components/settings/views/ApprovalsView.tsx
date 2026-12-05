/**
 * components/settings/views/ApprovalsView.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Chooses how much the agents may do without stopping for approval.
 *
 * The three modes are defined in main/tools/approval-mode.ts, which is also
 * what the capability policy reads. This view deliberately does not restate the
 * bypass rules in its own words beyond a one-line summary — a second definition
 * here is exactly the kind of drift the capability framework exists to avoid.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { CheckIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ApprovalMode } from '@/main/tools/approval-mode';

interface ModeOption {
  id: ApprovalMode;
  label: string;
  description: string;
  bypasses: string;
}

/**
 * Kept as data rather than importing `APPROVAL_MODES` from main: the renderer
 * bundle must not pull in a main-process module. The ids are the contract; the
 * main-side normalizer rejects anything else.
 */
const MODES: readonly ModeOption[] = [
  {
    id: 'supervised',
    label: 'Supervised',
    description:
      'Ask before irreversible or metered work. Every other call runs freely.',
    bypasses: 'Destructive and cost tools ask.',
  },
  {
    id: 'agent',
    label: 'Agent',
    description:
      'Trust the agent with reversible and metered work; keep the stop for irreversible operations.',
    bypasses: 'Cost tools and write-local overrides run; destructive tools ask.',
  },
  {
    id: 'autopilot',
    label: 'Autopilot',
    description:
      'Never stop for approval. Classified tools run unattended; unclassified tools are still refused.',
    bypasses: 'Destructive, cost, and dynamic calls run.',
  },
];

export function ApprovalsView() {
  const [mode, setMode] = useState<ApprovalMode>('supervised');
  const [saved, setSaved] = useState<ApprovalMode>('supervised');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    window.electron.ipc
      .invoke<{ approvalMode?: ApprovalMode }>('settings:get')
      .then((s) => {
        if (cancelled) return;
        const next: ApprovalMode =
          s?.approvalMode === 'agent' || s?.approvalMode === 'autopilot'
            ? s.approvalMode
            : 'supervised';
        setMode(next);
        setSaved(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await window.electron.ipc.invoke('settings:save', { approvalMode: mode });
      setSaved(mode);
      toast.success('Approval mode saved');
    } catch (err) {
      toast.error('Failed to save: ' + (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h3 className="text-sm font-medium">Approval mode</h3>
        <p className="text-xs text-muted-foreground">
          Controls when agents pause for a decision. Applies to Chat, the Focus,
          Studio, Trace, Presence and Correspondence copilots, the Document
          Drafter, and manual tool execution on the Tools page.
        </p>
      </div>

      <div className="space-y-2" role="radiogroup" aria-label="Approval mode">
        {MODES.map((option) => {
          const selected = option.id === mode;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setMode(option.id)}
              className={cn(
                'flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors',
                'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                selected
                  ? 'border-primary/50 bg-primary/[0.04]'
                  : 'border-border hover:bg-accent/40',
              )}
            >
              <span
                className={cn(
                  'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border',
                  selected
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-muted-foreground/40',
                )}
              >
                {selected && <CheckIcon className="size-3" />}
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block text-sm font-medium">{option.label}</span>
                <span className="block text-xs text-muted-foreground">
                  {option.description}
                </span>
                <span className="block text-[11px] text-muted-foreground/80">
                  {option.bypasses}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={saving || mode === saved}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
        {mode === 'autopilot' && saved !== 'autopilot' && (
          <p className="text-xs text-amber-600 dark:text-amber-400">
            Autopilot lets agents write files and run shell commands without
            asking. Unclassified tools are still refused.
          </p>
        )}
      </div>
    </div>
  );
}
