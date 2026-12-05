/**
 * components/studio/inspector/sections/PrimitiveInspectorSection.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Generic variable inspector for native `itemType: 'primitive'` clips.
 *
 * Reads `manifest.variables[]` from the primitive registry and writes changes
 * straight to `clip.payload.primitive.vars` via `onUpdateClip`, triggering the
 * timeline store's undo/redo snapshot and live display-list re-render.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { RotateCcwIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { TimelineClip } from '@/lib/studio-types';
import { resolvePrimitiveVars } from '@/lib/studio/primitives/manifest';
import { getPrimitiveRegistry } from '@/lib/studio/primitives/registry';
import {
  defaultPrimitiveVars,
  PrimitiveVariableGroups,
} from '../../content/primitives/PrimitiveVariableFields';
import { StudioPanelSection } from '../components';

interface PrimitiveInspectorSectionProps {
  clip: TimelineClip;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PrimitiveInspectorSection({
  clip,
  onUpdateClip,
  open,
  onOpenChange,
}: PrimitiveInspectorSectionProps) {
  const primitive = clip.payload?.primitive;
  if (!primitive) return null;

  const registry = getPrimitiveRegistry();
  const manifest =
    registry.get(primitive.primitiveId, primitive.primitiveVersion) ??
    registry.get(primitive.primitiveId);

  if (!manifest) {
    return (
      <StudioPanelSection
        title="Primitive"
        open={open}
        onOpenChange={onOpenChange}
      >
        <p className="text-[11px] text-muted-foreground">
          Unknown primitive{' '}
          <span className="font-mono text-foreground">
            {primitive.primitiveId}@{primitive.primitiveVersion}
          </span>
          .
        </p>
      </StudioPanelSection>
    );
  }

  const resolved = resolvePrimitiveVars(manifest, primitive.vars);
  const currentVars = resolved.vars;

  const applyVars = (nextRaw: Record<string, unknown>, changedKey?: string) => {
    const nextResolved = resolvePrimitiveVars(manifest, nextRaw);
    if (nextResolved.invalid.length > 0) return;

    const durationPatch =
      changedKey === 'durationMs' &&
      typeof nextResolved.vars.durationMs === 'number' &&
      nextResolved.vars.durationMs >= 100
        ? { durationMs: Math.round(nextResolved.vars.durationMs) }
        : {};

    onUpdateClip(clip.id, {
      ...durationPatch,
      payload: {
        primitive: {
          ...primitive,
          vars: nextResolved.vars,
        },
      },
    });
  };

  return (
    <StudioPanelSection
      title="Primitive"
      open={open}
      onOpenChange={onOpenChange}
    >
      <div className="flex items-center justify-between gap-2 rounded-md border border-border/40 bg-muted/20 px-2 py-1.5">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-medium text-foreground">
            {manifest.title}
          </p>
          <p className="truncate font-mono text-[9px] text-muted-foreground">
            {manifest.id}@{manifest.version} · {manifest.space ?? 'content'}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-6 shrink-0 gap-1 px-1.5 text-[10px]"
          title="Reset variables to defaults"
          onClick={() => applyVars(defaultPrimitiveVars(manifest))}
        >
          <RotateCcwIcon className="size-3" />
          Reset
        </Button>
      </div>

      <PrimitiveVariableGroups
        manifest={manifest}
        values={currentVars}
        onChange={(id, value) =>
          applyVars({ ...currentVars, [id]: value }, id)
        }
      />

      <p className="rounded bg-muted/20 px-2 py-1 text-[10px] leading-snug text-muted-foreground">
        {manifest.useWhen}
      </p>
    </StudioPanelSection>
  );
}
