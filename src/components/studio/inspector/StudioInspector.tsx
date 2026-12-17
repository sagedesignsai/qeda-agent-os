/**
 * components/studio/inspector/StudioInspector.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Master context-aware Studio Inspector:
 *   - Automatically renders dedicated Clip Properties section when a clip is
 *     selected on the timeline (Zoom 2D targets, Caption text, Video/Audio)
 *   - Houses modular Global Showcase Accordion sections:
 *       1. Magic Agent & Export actions
 *       2. Canvas & Framing (Aspect ratios, padding, corner radius, drop shadow)
 *       3. Wallpaper & Background (Mesh gradients, solids, custom hex)
 *       4. Camera & Kinetic Motion (Zoom intensity, easing curves)
 *       5. Subtitles & Typography (Karaoke, minimal, badge)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React from 'react';
import { SlidersIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { StudioStyling } from '@/lib/studio-types';
import type {
  MotionProgramSnapshot,
  StudioEffectType,
  StudioMediaAsset,
  TraceProgramSnapshot,
} from '@/lib/studio/types';
import { useSelectedClip, timelineStore } from '@/hooks/use-timeline-store';
import {
  GlobalFramingSection,
  GlobalWallpaperSection,
  GlobalCameraSection,
  ClipPropertiesSection,
  EffectsPalette,
} from './sections';
import { InspectorAccordionContext } from './components/InspectorSection';

export interface StudioInspectorProps {
  styling: StudioStyling;
  onUpdateStyling: (updates: Partial<StudioStyling>) => void;
  onToggleCollapse?: () => void;
  onAddZoomAtPlayhead?: () => void;
  mediaAssets?: StudioMediaAsset[];
  tracePrograms?: TraceProgramSnapshot[];
  onUpdateTracePrograms?: (programs: TraceProgramSnapshot[]) => Promise<void>;
  motionPrograms?: MotionProgramSnapshot[];
  onUpdateMotionPrograms?: (programs: MotionProgramSnapshot[]) => Promise<void>;
}

export function StudioInspector({
  styling,
  onUpdateStyling,
  onToggleCollapse,
  onAddZoomAtPlayhead,
  mediaAssets = [],
  tracePrograms = [],
  onUpdateTracePrograms,
  motionPrograms = [],
  onUpdateMotionPrograms,
}: StudioInspectorProps) {
  const selectedClipData = useSelectedClip();
  // Agent actions (draft, social kit, export) are the primary commands, so they
  // own the single open slot by default; everything else is one click away.
  const [openSection, setOpenSection] = React.useState<string | null>(
    'Magic Agent & Export',
  );

  // Track drag-over state for visual feedback
  const [draggedEffect, setDraggedEffect] = React.useState<StudioEffectType | null>(null);

  const handleUpdateClip = (
    clipId: string,
    patch: Parameters<typeof timelineStore.updateClip>[1],
  ) => {
    timelineStore.updateClip(clipId, patch);
  };

  const handleDeleteClip = () => {
    timelineStore.deleteSelectedClip();
  };

  const handleDeselectClip = () => {
    timelineStore.setSelectedClipId(null);
  };

  const handleEffectDragStart = (_effectType: StudioEffectType) => {
    setDraggedEffect(_effectType);
  };

  return (
    <aside
      aria-label="Studio Properties Inspector"
      className="w-full flex flex-col h-full bg-card/40 border-l border-border/30 select-none overflow-y-auto"
    >
      {/* ── Dense Inspector Header with Mode Indicator ─────────────────────── */}
      <div className="h-9 px-2.5 border-b border-border/40 flex items-center justify-between sticky top-0 bg-background/50 backdrop-blur-sm z-10 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <SlidersIcon className="w-3.5 h-3.5 text-primary shrink-0" />
          {selectedClipData ? (
            <>
              <h2 className="font-bold text-xs text-foreground truncate">
                Clip Properties
              </h2>
              <Badge
                variant="default"
                className="h-5 text-[8px] font-mono px-1.5 font-bold bg-primary text-primary-foreground tracking-tight"
              >
                SELECTED
              </Badge>
            </>
          ) : (
            <>
              <h2 className="font-bold text-xs text-foreground">
                Global Settings
              </h2>
              <Badge
                variant="outline"
                className="h-5 text-[8px] font-mono px-1.5 font-bold bg-secondary/40 border-secondary/60 text-foreground/70 tracking-tight"
              >
                GLOBAL
              </Badge>
            </>
          )}
        </div>

        {onToggleCollapse && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onToggleCollapse}
            className="h-5 w-5 text-muted-foreground hover:text-foreground"
            title="Collapse inspector"
          >
            <XIcon className="w-3 h-3" />
          </Button>
        )}
      </div>

      {/* ── Context-Aware Clip Properties Section ────────────────────────────── */}
      {selectedClipData && (
        <ClipPropertiesSection
          track={selectedClipData.track}
          clip={selectedClipData.clip}
          onUpdateClip={handleUpdateClip}
          onDeleteClip={handleDeleteClip}
          onDeselectClip={handleDeselectClip}
          mediaAssets={mediaAssets}
          tracePrograms={tracePrograms}
          onUpdateTracePrograms={onUpdateTracePrograms}
          motionPrograms={motionPrograms}
          onUpdateMotionPrograms={onUpdateMotionPrograms}
        />
      )}

      {/* ── Global Showcase Styling Accordion ─────────────────────────────────── */}
      {!selectedClipData && (
        <InspectorAccordionContext.Provider
          value={{ openTitle: openSection, setOpenTitle: setOpenSection }}
        >
          {/* Empty State Guide */}
          <div className="px-3 py-4 border-b border-border/40 bg-secondary/10">
            <div className="rounded-lg bg-background/60 border border-border/40 p-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-md bg-primary/10 border border-primary/20 text-primary shrink-0 mt-0.5">
                  <SlidersIcon className="w-4 h-4" />
                </div>
                <div className="flex flex-col gap-1.5 min-w-0">
                  <p className="text-xs font-semibold text-foreground">
                    No Clip Selected
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Select a clip on the timeline to edit its properties, or adjust the global canvas settings below.
                  </p>
                </div>
              </div>
              <div className="flex flex-col gap-2 pt-2 border-t border-border/40">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Quick Tips:</p>
                <ul className="text-[11px] text-muted-foreground/80 space-y-1 ml-1">
                  <li className="flex gap-1.5">
                    <span className="text-primary/60">•</span>
                    <span>Click a clip to select and edit it</span>
                  </li>
                  <li className="flex gap-1.5">
                    <span className="text-primary/60">•</span>
                    <span>Use Shift+Click for multi-select</span>
                  </li>
                  <li className="flex gap-1.5">
                    <span className="text-primary/60">•</span>
                    <span>Customize global canvas below</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="flex flex-col">
            {/* 1. Canvas & Framing */}
            <GlobalFramingSection
              styling={styling}
              onUpdateStyling={onUpdateStyling}
              defaultOpen={false}
            />

            {/* 2. Wallpaper & Theme */}
            <GlobalWallpaperSection
              styling={styling}
              onUpdateStyling={onUpdateStyling}
              defaultOpen={false}
            />

            {/* 3. Camera & Kinetic Motion (zoom intensity, easing, add zoom) */}
            <GlobalCameraSection
              styling={styling}
              onUpdateStyling={onUpdateStyling}
              onAddZoomAtPlayhead={onAddZoomAtPlayhead}
              defaultOpen={false}
            />

            {/* Effects Palette */}
            <EffectsPalette
              isOpen={false}
              onEffectDragStart={handleEffectDragStart}
            />
          </div>
        </InspectorAccordionContext.Provider>
      )}
    </aside>
  );
}
