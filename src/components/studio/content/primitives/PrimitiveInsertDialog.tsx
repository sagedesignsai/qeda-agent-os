/**
 * components/studio/content/primitives/PrimitiveInsertDialog.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Generic variable editor for a primitive.
 *
 * The form is driven entirely by `manifest.variables`, so a new primitive —
 * built-in or installed from a pack — gets an editor without new UI code. Every
 * variable type the contract allows is handled here, which is what keeps the
 * shelf parameterised instead of opaque.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useEffect, useState } from 'react';
import {
  Code2Icon,
  Layers3Icon,
  PackageCheckIcon,
  PanelsTopLeftIcon,
  ShieldCheckIcon,
} from 'lucide-react';
import { PrimitivePreview } from './PrimitivePreview';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  resolvePrimitiveVars,
  type PrimitiveManifest,
} from '@/lib/studio/primitives/manifest';
import {
  defaultPrimitiveVars,
  PrimitiveVariableGroups,
} from './PrimitiveVariableFields';

interface PrimitiveInsertDialogProps {
  manifest: PrimitiveManifest | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInsert: (
    manifest: PrimitiveManifest,
    vars: Record<string, unknown>,
  ) => void;
}

export function PrimitiveInsertDialog({
  manifest,
  open,
  onOpenChange,
  onInsert,
}: PrimitiveInsertDialogProps) {
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    defaultPrimitiveVars(manifest),
  );

  // Reset the draft whenever a different primitive is opened, so reopening a
  // primitive always starts from its manifest defaults.
  useEffect(() => {
    if (open) setValues(defaultPrimitiveVars(manifest));
  }, [manifest, open]);

  if (!manifest) return null;

  const resolved = resolvePrimitiveVars(manifest, values);
  const kindDetails = {
    recipe: {
      label: 'Recipe',
      description: 'Adds a set of editable timeline clips.',
      icon: Layers3Icon,
    },
    native: {
      label: 'Native primitive',
      description: 'Adds one versioned timeline item with editable settings.',
      icon: PackageCheckIcon,
    },
    code: {
      label: 'Code primitive',
      description:
        'Adds one versioned item rendered in Studio’s restricted visual runtime.',
      icon: Code2Icon,
    },
    template: {
      label: 'Template',
      description: 'Builds a complete editable sequence from pinned primitives.',
      icon: PanelsTopLeftIcon,
    },
  }[manifest.kind];
  const KindIcon = kindDetails.icon;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(760px,calc(100vw-2rem))] max-w-none gap-0 overflow-hidden p-0">
        <div className="border-b border-border/60 px-5 py-4">
          <DialogHeader>
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md border border-primary/25 bg-primary/10 text-primary">
                <KindIcon className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle className="text-base">
                    {manifest.title}
                  </DialogTitle>
                  <span className="rounded border border-border/60 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {kindDetails.label}
                  </span>
                </div>
                <DialogDescription className="mt-1 max-w-[60ch] text-xs leading-relaxed">
                  {manifest.description}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="grid max-h-[min(68vh,620px)] min-h-0 grid-cols-1 overflow-y-auto md:grid-cols-[0.9fr_1.1fr] md:overflow-hidden">
          <aside className="flex flex-col gap-4 border-b border-border/50 bg-muted/15 p-5 md:overflow-y-auto md:border-b-0 md:border-r">
            <PrimitivePreview
              manifest={manifest}
              vars={resolved.vars}
              className="shrink-0"
            />

            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                <KindIcon
                  className="size-3.5 text-primary"
                  aria-hidden="true"
                />
                How it works
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                {kindDetails.description}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-md border border-border/50 bg-background/50 p-2.5">
                <span className="block text-[10px] text-muted-foreground">
                  Default length
                </span>
                <span className="mt-1 block text-xs font-medium tabular-nums">
                  {(manifest.durationMs / 1000).toFixed(1)} seconds
                </span>
              </div>
              <div className="rounded-md border border-border/50 bg-background/50 p-2.5">
                <span className="block text-[10px] text-muted-foreground">
                  Settings
                </span>
                <span className="mt-1 block text-xs font-medium">
                  {manifest.variables.length} editable
                </span>
              </div>
            </div>

            {manifest.aspects && manifest.aspects.length > 0 && (
              <div>
                <p className="text-[10px] font-medium text-muted-foreground">
                  Supported formats
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {manifest.aspects.map((aspect) => (
                    <span
                      key={aspect}
                      className="rounded border border-border/50 bg-background/50 px-1.5 py-0.5 text-[10px] text-foreground/80"
                    >
                      {aspect}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-md border border-emerald-500/20 bg-emerald-500/[0.04] p-2.5">
              <p className="flex items-center gap-1.5 text-[10px] font-medium text-emerald-200">
                <ShieldCheckIcon className="size-3.5" aria-hidden="true" />
                Works well when
              </p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                {manifest.useWhen}
              </p>
            </div>

            <div className="rounded-md border border-border/50 bg-background/40 p-2.5">
              <p className="text-[10px] font-medium text-muted-foreground">
                Avoid when
              </p>
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                {manifest.avoidWhen}
              </p>
            </div>

            {manifest.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {manifest.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-secondary/70 px-2 py-0.5 text-[10px] text-muted-foreground"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}

            <p className="break-all border-t border-border/50 pt-3 font-mono text-[9px] text-muted-foreground">
              {manifest.id}@{manifest.version}
            </p>
          </aside>

          <section className="flex min-h-0 flex-col p-5 md:overflow-y-auto">
            <div className="mb-3">
              <h3 className="text-sm font-medium">Configure this primitive</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                These values are saved with the timeline item and remain
                editable later.
              </p>
            </div>
            <div className="flex flex-col gap-4">
              <PrimitiveVariableGroups
                manifest={manifest}
                values={values}
                onChange={(id, value) =>
                  setValues((previous) => ({ ...previous, [id]: value }))
                }
              />

              {resolved.invalid.length > 0 && (
                <p role="alert" className="text-[10px] text-destructive">
                  {resolved.invalid.join('; ')}
                </p>
              )}
            </div>
          </section>
        </div>

        <DialogFooter className="border-t border-border/60 px-5 py-3">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={resolved.invalid.length > 0}
            onClick={() => {
              onInsert(manifest, resolved.vars);
              onOpenChange(false);
            }}
          >
            Add to timeline
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
