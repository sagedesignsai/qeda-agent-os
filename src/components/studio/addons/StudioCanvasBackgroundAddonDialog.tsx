import { useEffect, useState } from 'react';
import { PaletteIcon, XIcon } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  BACKGROUND_PALETTES,
  CLASSIC_BACKGROUND_PRESETS,
  DEFAULT_GENERATIVE_BACKGROUND,
  parseGenerativeBackground,
  randomizeGenerativeConfig,
  serializeGenerativeBackground,
  type GenerativeBackgroundConfig,
} from '@/lib/studio/render/background-generator';
import type { StudioCanvasAddonDialogProps } from './StudioAddonRegistry';
import { BackgroundInspectorSidebar } from './background-studio/BackgroundInspectorSidebar';
import { BackgroundTreatmentList } from './background-studio/BackgroundTreatmentList';
import { BackgroundPreviewStage } from './background-studio/BackgroundPreviewStage';
import type { BackgroundTreatmentStyle } from './background-studio/types';

type BackgroundEditorMode = 'generative' | 'classic';

export function StudioCanvasBackgroundAddonDialog({
  open,
  styling,
  onOpenChange,
  onApply,
}: StudioCanvasAddonDialogProps) {
  const initialGen = parseGenerativeBackground(styling.background);
  const [mode, setMode] = useState<BackgroundEditorMode>(
    initialGen ? 'generative' : 'classic',
  );
  const [genConfig, setGenConfig] = useState<GenerativeBackgroundConfig>(
    initialGen ?? DEFAULT_GENERATIVE_BACKGROUND,
  );
  const [classicBackground, setClassicBackground] = useState(
    initialGen ? CLASSIC_BACKGROUND_PRESETS[0].value : styling.background,
  );

  useEffect(() => {
    if (!open) return;
    const parsed = parseGenerativeBackground(styling.background);
    if (parsed) {
      setMode('generative');
      setGenConfig(parsed);
    } else {
      setMode('classic');
      setClassicBackground(styling.background);
    }
  }, [open, styling.background]);

  const colorValue = /^#[\da-f]{6}$/i.test(classicBackground)
    ? classicBackground
    : '#1e1b4b';
  const currentSerializedGen = serializeGenerativeBackground(genConfig);
  const activeClassicCss = classicBackground.trim() || '#090a0f';
  const selectedStyle: BackgroundTreatmentStyle =
    mode === 'generative'
      ? genConfig.style
      : /gradient\s*\(/i.test(classicBackground)
        ? 'gradient'
        : 'solid';

  const handleSelectStyle = (style: BackgroundTreatmentStyle) => {
    if (style === 'gradient' || style === 'solid') {
      setMode('classic');
      setClassicBackground((current) => {
        const currentIsGradient = /gradient\s*\(/i.test(current);
        const wantsGradient = style === 'gradient';
        if (currentIsGradient === wantsGradient) return current;
        return (
          CLASSIC_BACKGROUND_PRESETS.find((preset) =>
            wantsGradient
              ? /gradient\s*\(/i.test(preset.value)
              : !/gradient\s*\(/i.test(preset.value),
          )?.value ?? current
        );
      });
      return;
    }

    setMode('generative');
    setGenConfig((current) => ({
      ...current,
      style,
      density:
        style === 'plasma' || style === 'terrain'
          ? Math.max(8, current.density)
          : Math.min(8, current.density),
    }));
  };

  const handleApply = () => {
    if (mode === 'generative') {
      onApply(currentSerializedGen);
      onOpenChange(false);
      return;
    }
    const value = classicBackground.trim();
    if (!value) return;
    onApply(value);
    onOpenChange(false);
  };

  const applyPalette = (paletteId: string) => {
    const palette = BACKGROUND_PALETTES.find((p) => p.id === paletteId);
    if (!palette) return;
    setMode('generative');
    setGenConfig((current) => ({
      ...current,
      paletteId: palette.id,
      baseColor: palette.baseColor,
      colors: [...palette.colors],
    }));
  };

  const updatePaletteColor = (index: number, hex: string) => {
    setGenConfig((current) => {
      const nextColors = [...current.colors];
      nextColors[index] = hex;
      return {
        ...current,
        paletteId: 'custom',
        colors: nextColors,
      };
    });
  };

  const canApply = mode === 'generative' || classicBackground.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[94vh] max-h-[70rem] w-[min(96vw,90rem)] max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden rounded-xl border border-border/50 bg-popover p-0 shadow-2xl sm:max-w-[90rem]"
      >
        <DialogHeader className="shrink-0 flex-row items-center gap-3 border-b border-border/50 px-5 py-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <PaletteIcon className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-sm font-semibold tracking-tight">
              Background Studio
            </DialogTitle>
            <DialogDescription className="mt-0.5 truncate text-[11px]">
              Shape the canvas with animated treatments, color, and motion.
            </DialogDescription>
          </div>
          <Badge
            variant="secondary"
            className="hidden text-[10px] font-medium sm:inline-flex"
          >
            Canvas
          </Badge>
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 text-muted-foreground hover:text-foreground"
              aria-label="Close Background Studio"
            >
              <XIcon className="size-4" />
            </Button>
          </DialogClose>
        </DialogHeader>

        <TooltipProvider delayDuration={250}>
          <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(15rem,40vh)] lg:grid-cols-[minmax(0,1fr)_23rem] lg:grid-rows-1">
            <section className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto bg-background/20 p-5 md:px-6">
              <BackgroundPreviewStage
                open={open}
                mode={mode}
                genConfig={genConfig}
                classicCss={activeClassicCss}
              />
            </section>

            <BackgroundInspectorSidebar
              mode={mode}
              style={selectedStyle}
              genConfig={genConfig}
              classicBackground={classicBackground}
              classicColorValue={colorValue}
              onUpdateGenConfig={setGenConfig}
              onApplyPalette={applyPalette}
              onUpdatePaletteColor={updatePaletteColor}
              onClassicChange={setClassicBackground}
              onSelectStyle={handleSelectStyle}
              treatments={
                <BackgroundTreatmentList
                  mode={mode}
                  genConfig={genConfig}
                  currentSerializedGen={currentSerializedGen}
                  classicBackground={classicBackground}
                  onSelectGenerativePreset={(config) => {
                    setMode('generative');
                    setGenConfig(config);
                  }}
                  onSelectClassicPreset={(value) => {
                    setMode('classic');
                    setClassicBackground(value);
                  }}
                  onToggleAnimated={(animated) =>
                    setGenConfig((current) => ({ ...current, animated }))
                  }
                  onRandomize={() =>
                    setGenConfig((current) =>
                      randomizeGenerativeConfig(current),
                    )
                  }
                />
              }
            />
          </div>
        </TooltipProvider>

        <DialogFooter className="shrink-0 border-t border-border/50 bg-card/20 px-5 py-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleApply}
            disabled={!canApply}
            className="min-w-36 shadow-sm"
          >
            Apply background
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
