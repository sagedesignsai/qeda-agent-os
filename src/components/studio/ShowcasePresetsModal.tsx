/**
 * components/studio/ShowcasePresetsModal.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Modal for discovering and applying showcase presets.
 *
 * Two-step UX flow:
 *   1. Browse: Grid of 4 preset cards with metadata
 *   2. Customize: Fill slots + select recordings from media pool
 *   3. Apply: Builds timeline and closes modal
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useMemo, useState, useEffect } from 'react';
import { ChevronLeftIcon, SparklesIcon, AlertCircleIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import type {
  ShowcasePresetSummary,
  ShowcasePresetSlot,
} from '@/lib/studio/showcase-presets';

interface ShowcasePresetsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Video media available in the media pool (video assets only) */
  videoMedia?: Array<{ id: string; name: string; durationMs: number }>;
  /** Callback when a preset is applied */
  onApply?: (result: {
    presetId: string;
    slots: Record<string, string>;
    /** Selected video media assetIds to place on the preset timeline */
    videoMediaIds?: Array<{ assetId: string }>;
  }) => Promise<void>;
  isApplying?: boolean;
}

export function ShowcasePresetsModal({
  open,
  onOpenChange,
  videoMedia = [],
  onApply,
  isApplying = false,
}: ShowcasePresetsModalProps) {
  const [presets, setPresets] = useState<ShowcasePresetSummary[]>([]);
  const [presetsLoaded, setPresetsLoaded] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [step, setStep] = useState<'browse' | 'customize'>('browse');
  const [slots, setSlots] = useState<Record<string, string>>({});
  const [selectedVideoIds, setSelectedVideoIds] = useState<string[]>([]);

  // Load presets on first open
  useEffect(() => {
    if (!open || presetsLoaded) return;
    const loadPresets = async () => {
      try {
        const result = await window.electron.ipc.invoke<{
          success: boolean;
          presets: ShowcasePresetSummary[];
        }>('studio:list-showcase-presets', {});
        if (result.success) {
          setPresets(result.presets);
          if (result.presets.length > 0 && !activePresetId) {
            setActivePresetId(result.presets[0].id);
          }
        }
      } catch (error) {
        console.error('Failed to load presets', error);
        toast.error('Failed to load presets');
      } finally {
        setPresetsLoaded(true);
      }
    };
    void loadPresets();
  }, [open, presetsLoaded, activePresetId]);



  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col p-0 overflow-hidden bg-card/95 backdrop-blur-xl border border-border/50 shadow-2xl">
        {step === 'browse' ? (
          <>
            <DialogHeader className="px-6 py-3 border-b border-border/40 flex-shrink-0">
              <div className="flex items-center gap-2">
                <SparklesIcon className="size-4 text-primary" />
                <DialogTitle className="text-base font-semibold">
                  Showcase Templates
                </DialogTitle>
              </div>
              <DialogDescription className="text-xs mt-0.5">
                Choose a template and customize it with your content
              </DialogDescription>
            </DialogHeader>

            <ScrollArea className="flex-1 overflow-hidden">
              <div className="px-6 py-4">
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                  {presets.map((preset) => (
                    <PresetCard
                      key={preset.id}
                      preset={preset}
                      isActive={activePresetId === preset.id}
                      onSelect={() => setActivePresetId(preset.id)}
                    />
                  ))}
                </div>
              </div>
            </ScrollArea>

            {activePresetId && (
              <>
                <div className="border-t border-border/40 px-6 py-3 bg-secondary/15 flex-shrink-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-foreground truncate">
                        {presets.find((p) => p.id === activePresetId)?.title}
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
                        {presets.find((p) => p.id === activePresetId)?.description}
                      </p>
                    </div>
                    <div className="flex gap-3 text-xs flex-shrink-0 ml-4">
                      <div className="text-center">
                        <div className="font-medium text-foreground">
                          {Math.round(
                            (presets.find((p) => p.id === activePresetId)
                              ?.targetDurationMs ?? 0) / 1000,
                          )}s
                        </div>
                        <div className="text-muted-foreground text-[10px]">
                          Duration
                        </div>
                      </div>
                      <div className="text-center">
                        <div className="font-medium text-foreground">
                          {presets.find((p) => p.id === activePresetId)
                            ?.aspectRatio}
                        </div>
                        <div className="text-muted-foreground text-[10px]">
                          Aspect
                        </div>
                      </div>
                      <div className="text-center">
                        <div className="font-medium text-foreground">
                          {presets.find((p) => p.id === activePresetId)?.segments
                            .length}
                        </div>
                        <div className="text-muted-foreground text-[10px]">
                          Segments
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <DialogFooter className="px-6 py-3 border-t border-border/40 flex-shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenChange(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      const preset = presets.find(
                        (p) => p.id === activePresetId,
                      );
                      if (!preset) return;
                      const initialSlots: Record<string, string> = {};
                      for (const slot of preset.slots) {
                        initialSlots[slot.key] = slot.defaultValue || '';
                      }
                      setSlots(initialSlots);
                      setSelectedVideoIds(
                        Array.from({ length: preset.requiredRecordings }).map(
                          () => '',
                        ),
                      );
                      setStep('customize');
                    }}
                  >
                    Use this template
                  </Button>
                </DialogFooter>
              </>
            )}
          </>
        ) : (
          <>
            <DialogHeader className="px-6 py-3 border-b border-border/40 flex-shrink-0">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setStep('browse')}
                  className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
                  title="Back"
                >
                  <ChevronLeftIcon className="size-4" />
                </button>
                <div className="min-w-0 flex-1">
                  <DialogTitle className="text-base font-semibold truncate">
                    {presets.find((p) => p.id === activePresetId)?.title}
                  </DialogTitle>
                  <DialogDescription className="text-xs mt-0.5">
                    Customize your content and select recordings
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <ScrollArea className="flex-1 overflow-hidden">
              <div className="px-6 py-4 space-y-5 pr-4">
                {/* Slots customization */}
                {presets
                  .find((p) => p.id === activePresetId)
                  ?.slots.length && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-foreground uppercase tracking-wide">
                      Customize Text
                    </h3>
                    <div className="grid grid-cols-2 gap-3">
                      {presets
                        .find((p) => p.id === activePresetId)
                        ?.slots.map((slot) => (
                          <div key={slot.key}>
                            <Label
                              htmlFor={`slot-${slot.key}`}
                              className="text-xs font-medium"
                            >
                              {slot.label}
                              {slot.required && (
                                <span className="text-destructive ml-1">*</span>
                              )}
                            </Label>
                            <Input
                              id={`slot-${slot.key}`}
                              value={slots[slot.key] || ''}
                              onChange={(e) =>
                                setSlots((prev) => ({
                                  ...prev,
                                  [slot.key]: e.target.value,
                                }))
                              }
                              placeholder={
                                slot.example
                                  ? `e.g., ${slot.example}`
                                  : slot.defaultValue || ''
                              }
                              className="text-xs h-8 mt-1"
                              disabled={isApplying}
                            />
                            {slot.description && (
                              <p className="text-[10px] text-muted-foreground mt-0.5">
                                {slot.description}
                              </p>
                            )}
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {/* Recordings selection */}
                {selectedVideoIds.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-foreground uppercase tracking-wide">
                      Select Video Media
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {presets.find((p) => p.id === activePresetId)
                        ?.requiredRecordings === 1
                        ? 'Choose one video'
                        : `Choose ${presets.find((p) => p.id === activePresetId)?.requiredRecordings} videos in order`}
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      {selectedVideoIds.map((_, index) => (
                        <div key={index}>
                          <Label
                            htmlFor={`video-${index}`}
                            className="text-xs font-medium"
                          >
                            Video {index + 1}
                          </Label>
                          <select
                            id={`video-${index}`}
                            value={selectedVideoIds[index] || ''}
                            onChange={(e) => {
                              setSelectedVideoIds((prev) => {
                                const next = [...prev];
                                next[index] = e.target.value;
                                return next;
                              });
                            }}
                            className={cn(
                              'w-full h-8 px-2 text-xs rounded-md border border-input mt-1',
                              'bg-background text-foreground placeholder-muted-foreground',
                              'focus:outline-none focus:ring-1 focus:ring-ring',
                              'disabled:cursor-not-allowed disabled:opacity-50',
                            )}
                            disabled={isApplying || videoMedia.length === 0}
                          >
                            <option value="">
                              {videoMedia.length === 0
                                ? 'No video media available'
                                : 'Select a video…'}
                            </option>
                            {videoMedia.map((media) => (
                              <option key={media.id} value={media.id}>
                                {media.name} ({Math.round(media.durationMs / 1000)}s)
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                    {videoMedia.length === 0 && (
                      <div className="flex gap-2 items-start rounded-md bg-amber-500/10 border border-amber-500/20 p-2">
                        <AlertCircleIcon className="size-3 text-amber-600 shrink-0 mt-0.5" />
                        <p className="text-xs text-amber-700">
                          No video media in your media pool. Import videos or use the AI Director to record a demo.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </ScrollArea>

            <DialogFooter className="px-6 py-3 border-t border-border/40 flex-shrink-0">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setStep('browse')}
                disabled={isApplying}
              >
                Back
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isApplying}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={async () => {
                  if (!activePresetId || !onApply) return;
                  const unselectedVideos = selectedVideoIds.filter(
                    (id) => !id,
                  );
                  if (unselectedVideos.length > 0) {
                    toast.error(
                      'Please select video media for each slot',
                    );
                    return;
                  }
                  try {
                    await onApply({
                      presetId: activePresetId,
                      slots,
                      videoMediaIds: selectedVideoIds.map((assetId) => ({ assetId })),
                    });
                    onOpenChange(false);
                    setStep('browse');
                    setSlots({});
                    setSelectedVideoIds([]);
                  } catch (error) {
                    console.error('Failed to apply preset', error);
                  }
                }}
                disabled={
                  isApplying ||
                  !activePresetId ||
                  selectedVideoIds.some((id) => !id)
                }
              >
                {isApplying ? 'Applying…' : 'Apply Template'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Preset card for the browse grid
 */
function PresetCard({
  preset,
  isActive,
  onSelect,
}: {
  preset: ShowcasePresetSummary;
  isActive: boolean;
  onSelect: () => void;
}) {
  const categoryColor: Record<string, string> = {
    product: 'bg-blue-500/10 text-blue-700 border-blue-500/20',
    launch: 'bg-green-500/10 text-green-700 border-green-500/20',
    mobile: 'bg-purple-500/10 text-purple-700 border-purple-500/20',
    social: 'bg-pink-500/10 text-pink-700 border-pink-500/20',
    tutorial: 'bg-amber-500/10 text-amber-700 border-amber-500/20',
    brand: 'bg-indigo-500/10 text-indigo-700 border-indigo-500/20',
  };

  return (
    <button
      onClick={onSelect}
      className={cn(
        'p-4 rounded-lg border-2 transition-all duration-200',
        'text-left hover:shadow-md focus:outline-none focus:ring-2 focus:ring-offset-2',
        isActive
          ? 'border-primary bg-primary/5 shadow-sm'
          : 'border-border/60 bg-card hover:border-border/80 hover:bg-secondary/20',
      )}
    >
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <h4 className="font-semibold text-sm text-foreground leading-tight">
            {preset.title}
          </h4>
          <span
            className={cn(
              'text-xs px-2 py-1 rounded border whitespace-nowrap shrink-0',
              categoryColor[preset.category] ||
                'bg-slate-500/10 text-slate-700 border-slate-500/20',
            )}
          >
            {preset.category}
          </span>
        </div>

        <p className="text-xs text-muted-foreground line-clamp-2">
          {preset.description}
        </p>

        <div className="flex flex-wrap gap-1">
          {preset.tags.slice(0, 3).map((tag) => (
            <span
              key={tag}
              className="text-[10px] px-2 py-0.5 rounded bg-muted text-muted-foreground"
            >
              {tag}
            </span>
          ))}
          {preset.tags.length > 3 && (
            <span className="text-[10px] px-2 py-0.5 text-muted-foreground">
              +{preset.tags.length - 3} more
            </span>
          )}
        </div>

        <div className="pt-2 grid grid-cols-3 gap-1 text-[11px] text-muted-foreground border-t border-border/40 pt-2">
          <div>
            <span className="font-medium text-foreground">
              {Math.round(preset.targetDurationMs / 1000)}s
            </span>
          </div>
          <div>
            <span className="font-medium text-foreground">
              {preset.aspectRatio}
            </span>
          </div>
          <div className="text-right">
            <span className="font-medium text-foreground">
              {preset.requiredRecordings}
              {preset.requiredRecordings === 1 ? ' rec' : ' recs'}
            </span>
          </div>
        </div>
      </div>
    </button>
  );
}
