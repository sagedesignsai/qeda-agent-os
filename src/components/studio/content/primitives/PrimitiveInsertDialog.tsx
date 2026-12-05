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
  onInsert: (manifest: PrimitiveManifest, vars: Record<string, unknown>) => void;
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[420px] max-w-[calc(100vw-2rem)]">
        <DialogHeader>
          <DialogTitle className="text-sm">{manifest.title}</DialogTitle>
          <DialogDescription className="text-xs">
            {manifest.description}
          </DialogDescription>
        </DialogHeader>

        <div className="flex max-h-[50vh] flex-col gap-3 overflow-y-auto pr-1">
          <PrimitiveVariableGroups
            manifest={manifest}
            values={values}
            onChange={(id, value) =>
              setValues((previous) => ({ ...previous, [id]: value }))
            }
          />

          {resolved.invalid.length > 0 && (
            <p className="text-[10px] text-destructive">
              {resolved.invalid.join('; ')}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            className="h-7 text-xs"
            disabled={resolved.invalid.length > 0}
            onClick={() => {
              onInsert(manifest, resolved.vars);
              onOpenChange(false);
            }}
          >
            Insert
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
