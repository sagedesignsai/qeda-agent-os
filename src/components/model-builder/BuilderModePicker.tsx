/**
 * components/model-builder/BuilderModePicker.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Mode cards shown before a builder conversation starts. Selecting a mode
 * creates a separate persisted session and preview document; it is not a prompt
 * toggle inside one thread.
 */

import { ArrowRightIcon, BoxIcon, Building2Icon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  BUILDER_MODES,
  type BuilderModeDefinition,
  type BuilderModeId,
} from '@/lib/builder/modes';

export function builderModeIcon(mode: BuilderModeDefinition, className = 'size-5') {
  return mode.icon === 'building-2' ? (
    <Building2Icon className={className} />
  ) : (
    <BoxIcon className={className} />
  );
}

export interface BuilderModePickerProps {
  activeMode: BuilderModeId;
  onSelect: (mode: BuilderModeId) => void;
  compact?: boolean;
}

export function BuilderModePicker({
  activeMode,
  onSelect,
  compact = false,
}: BuilderModePickerProps) {
  return (
    <div
      className={
        compact
          ? 'grid gap-2 sm:grid-cols-2'
          : 'grid w-full max-w-2xl gap-3 sm:grid-cols-2'
      }
    >
      {BUILDER_MODES.map((mode) => {
        const active = mode.id === activeMode;
        return (
          <button
            key={mode.id}
            type="button"
            onClick={() => onSelect(mode.id)}
            className={`group flex flex-col rounded-xl border p-4 text-left transition-all cursor-pointer ${
              active
                ? 'border-primary/60 bg-primary/5 shadow-sm'
                : 'border-border/60 bg-card/40 hover:border-primary/40 hover:bg-secondary/40'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <span
                className={`rounded-lg border p-2 ${
                  active
                    ? 'border-primary/30 bg-primary/10 text-primary'
                    : 'border-border/60 bg-secondary/50 text-muted-foreground'
                }`}
              >
                {builderModeIcon(
                  mode,
                  compact ? 'size-4' : 'size-5',
                )}
              </span>
              <span className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                {mode.requiresLive ? 'Live Blender' : 'Headless'}
                {!compact && <ArrowRightIcon className="size-3 opacity-0 transition-opacity group-hover:opacity-100" />}
              </span>
            </div>
            <span className="mt-3 text-sm font-semibold text-foreground">
              {mode.label}
            </span>
            <span className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {mode.description}
            </span>
            {!compact && (
              <span className="mt-3 flex flex-wrap gap-1.5">
                <span className="rounded-full border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground">
                  {mode.output === 'collection-set'
                    ? 'Grouped collections'
                    : 'Single model'}
                </span>
                {mode.supportsReferences && (
                  <span className="rounded-full border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground">
                    Reference camera
                  </span>
                )}
                {mode.id === 'architect' && (
                  <span className="rounded-full border border-border/60 px-2 py-0.5 text-[10px] text-muted-foreground">
                    Audit + compare
                  </span>
                )}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function BuilderModeCompareButton({
  activeMode,
  onSelect,
}: BuilderModePickerProps) {
  return (
    <div className="flex items-center gap-1">
      {BUILDER_MODES.map((mode) => (
        <Button
          key={mode.id}
          type="button"
          size="sm"
          variant={mode.id === activeMode ? 'secondary' : 'ghost'}
          className="h-6 gap-1 px-1.5 text-[10px]"
          onClick={() => onSelect(mode.id)}
          title={`Switch to ${mode.label}`}
        >
          {builderModeIcon(mode, 'size-3')}
          {mode.shortLabel}
        </Button>
      ))}
    </div>
  );
}