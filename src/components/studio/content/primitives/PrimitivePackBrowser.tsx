/**
 * components/studio/content/primitives/PrimitivePackBrowser.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Collapsible shelf of built-in and installed primitive packs: install from a
 * folder, enable or disable, and remove. The list is fetched when the section
 * opens, so the primitives tab does no IPC work until it is used.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useState } from 'react';
import { ChevronDownIcon, PackageIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useIpcInvoke } from '@/hooks/use-ipc';
import { syncInstalledPrimitivePacks } from '@/lib/studio/primitives/pack-sync';
import type {
  PrimitivePackInstallOutcome,
  PrimitivePackSummary,
} from '@/lib/studio/primitives/packs';

const STATUS_LABELS: Record<PrimitivePackSummary['status'], string> = {
  builtin: 'Built in',
  active: 'Active',
  disabled: 'Disabled',
  error: 'Needs attention',
};

const PACK_LIST_ID = 'primitive-pack-list';

export function PrimitivePackBrowser() {
  const invoke = useIpcInvoke();
  const [open, setOpen] = useState(false);
  const [packs, setPacks] = useState<PrimitivePackSummary[] | null>(null);
  const [busy, setBusy] = useState(false);

  const reloadPacks = async () => {
    setPacks(
      await invoke<PrimitivePackSummary[]>('studio:primitive-pack-list'),
    );
  };

  const runAction = async (
    action: () => Promise<void>,
    failureTitle: string,
  ) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast.error(failureTitle, {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const toggleOpen = () => {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && packs === null) {
      void runAction(reloadPacks, 'Could not load packs');
    }
  };

  const installPack = () =>
    runAction(async () => {
      const outcome = await invoke<PrimitivePackInstallOutcome>(
        'studio:primitive-pack-install',
      );
      if (outcome.status === 'cancelled') return;
      if (outcome.status === 'rejected') {
        toast.error('Pack was not installed', {
          description: outcome.errors.slice(0, 3).join('\n'),
        });
        return;
      }
      toast.success(`Installed ${outcome.pack.name} ${outcome.pack.version}`);
      await syncInstalledPrimitivePacks();
      await reloadPacks();
    }, 'Pack install failed');

  const setPackEnabled = (pack: PrimitivePackSummary, enabled: boolean) =>
    runAction(async () => {
      setPacks(
        await invoke<PrimitivePackSummary[]>(
          'studio:primitive-pack-set-enabled',
          {
            packId: pack.packId,
            version: pack.version,
            enabled,
          },
        ),
      );
      await syncInstalledPrimitivePacks();
    }, 'Could not update pack');

  const removePack = (pack: PrimitivePackSummary) =>
    runAction(async () => {
      setPacks(
        await invoke<PrimitivePackSummary[]>(
          'studio:primitive-pack-uninstall',
          {
            packId: pack.packId,
            version: pack.version,
          },
        ),
      );
      await syncInstalledPrimitivePacks();
    }, 'Could not remove pack');

  return (
    <section
      aria-label="Primitive packs"
      className="shrink-0 rounded-md border border-border/40 bg-muted/20"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={PACK_LIST_ID}
        onClick={toggleOpen}
        className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-[11px] font-semibold text-foreground"
      >
        <span className="flex items-center gap-1.5">
          <PackageIcon className="size-3.5" aria-hidden="true" />
          Packs
        </span>
        <ChevronDownIcon
          className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={PACK_LIST_ID}
          className="flex flex-col gap-2 border-t border-border/40 p-2"
        >
          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void installPack()}
            >
              Install pack…
            </Button>
          </div>

          {packs === null ? (
            <p className="text-[11px] text-muted-foreground">Loading packs…</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {packs.map((pack) => (
                <li
                  key={`${pack.packId}@${pack.version}`}
                  className="flex flex-col gap-1 rounded-md border border-border/40 bg-background/40 p-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-medium text-foreground">
                        {pack.name}{' '}
                        <span className="text-muted-foreground">
                          v{pack.version}
                        </span>
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {pack.primitiveCount} primitive
                        {pack.primitiveCount === 1 ? '' : 's'}
                        {' · '}
                        {pack.license ?? 'No license'}
                        {pack.author ? ` · ${pack.author}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {STATUS_LABELS[pack.status]}
                    </span>
                  </div>

                  {pack.error && (
                    <p
                      role="alert"
                      className="whitespace-pre-line text-[10px] text-destructive"
                    >
                      {pack.error}
                    </p>
                  )}

                  {pack.source === 'installed' && (
                    <div className="flex gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        aria-label={`${pack.enabled ? 'Disable' : 'Enable'} ${pack.name} ${pack.version}`}
                        onClick={() => void setPackEnabled(pack, !pack.enabled)}
                      >
                        {pack.enabled ? 'Disable' : 'Enable'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        aria-label={`Remove ${pack.name} ${pack.version}`}
                        onClick={() => void removePack(pack)}
                      >
                        Remove
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
