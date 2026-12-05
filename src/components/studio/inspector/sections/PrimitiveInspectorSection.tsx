/**
 * components/studio/inspector/sections/PrimitiveInspectorSection.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Generic variable inspector for native and code `itemType: 'primitive'` clips.
 *
 * Variable changes go through `buildPrimitiveVarsUpdate`, the same builder the
 * agent tools use, so validation and the stored payload stay identical across
 * both paths. When the pinned version is unavailable, the section explains why
 * and disables editing instead of writing against a different manifest.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useState } from 'react';
import { RotateCcwIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { TimelineClip } from '@/lib/studio-types';
import {
  buildPrimitiveVarsUpdate,
  describePinnedPrimitiveProblem,
} from '@/lib/studio/editing/primitives';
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
  const [varsError, setVarsError] = useState<{
    clipId: string;
    message: string;
  } | null>(null);

  const primitive = clip.payload?.primitive;
  if (!primitive) return null;

  const registry = getPrimitiveRegistry();
  const resolution = registry.resolvePinned(
    primitive.primitiveId,
    primitive.primitiveVersion,
  );

  if (resolution.status !== 'exact') {
    return (
      <StudioPanelSection
        title="Primitive"
        open={open}
        onOpenChange={onOpenChange}
      >
        <p
          role="alert"
          className="rounded-md border border-amber-500/30 bg-amber-500/5 px-2 py-1.5 text-[11px] leading-snug text-amber-200"
        >
          {describePinnedPrimitiveProblem(primitive, resolution)}
        </p>
      </StudioPanelSection>
    );
  }

  const manifest = resolution.manifest;
  const currentVars = resolvePrimitiveVars(manifest, primitive.vars).vars;

  const applyChanges = (changes: Record<string, unknown>) => {
    const update = buildPrimitiveVarsUpdate(clip.payload, changes, registry);
    if (!update.ok) {
      setVarsError({ clipId: clip.id, message: update.error });
      return;
    }
    setVarsError(null);
    onUpdateClip(clip.id, update.patch);
  };

  const visibleError = varsError?.clipId === clip.id ? varsError.message : null;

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
          onClick={() => applyChanges(defaultPrimitiveVars(manifest))}
        >
          <RotateCcwIcon className="size-3" />
          Reset
        </Button>
      </div>

      <PrimitiveVariableGroups
        manifest={manifest}
        values={currentVars}
        onChange={(id, value) => applyChanges({ [id]: value })}
      />

      {visibleError && (
        <p role="alert" className="text-[10px] text-destructive">
          {visibleError}
        </p>
      )}

      <p className="rounded bg-muted/20 px-2 py-1 text-[10px] leading-snug text-muted-foreground">
        {manifest.useWhen}
      </p>
    </StudioPanelSection>
  );
}
