import { CheckIcon, DicesIcon, WavesIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  CLASSIC_BACKGROUND_PRESETS,
  GENERATIVE_BACKGROUND_PRESETS,
  getBackgroundPreviewCss,
  serializeGenerativeBackground,
  type GenerativeBackgroundConfig,
} from '@/lib/studio/render/background-generator';

export interface BackgroundPresetsGalleryProps {
  mode: 'generative' | 'classic';
  onModeChange: (mode: 'generative' | 'classic') => void;
  genConfig: GenerativeBackgroundConfig;
  currentSerializedGen: string;
  classicBackground: string;
  onSelectGenerativePreset: (config: GenerativeBackgroundConfig) => void;
  onSelectClassicPreset: (value: string) => void;
  onToggleAnimated: (animated: boolean) => void;
  onRandomize: () => void;
}

export function BackgroundPresetsGallery({
  mode,
  onModeChange,
  genConfig,
  currentSerializedGen,
  classicBackground,
  onSelectGenerativePreset,
  onSelectClassicPreset,
  onToggleAnimated,
  onRandomize,
}: BackgroundPresetsGalleryProps) {
  return (
    <Tabs
      value={mode}
      onValueChange={(value) => onModeChange(value as 'generative' | 'classic')}
      className="flex min-h-0 flex-1 flex-col gap-3"
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <TabsList className="h-9 w-fit bg-secondary/60 p-1">
          <TabsTrigger
            value="generative"
            className="h-7 gap-1.5 px-2.5 text-[11px] data-[state=active]:shadow-sm"
          >
            <WavesIcon className="size-3.5" />
            Generator
          </TabsTrigger>
          <TabsTrigger
            value="classic"
            className="h-7 px-2.5 text-[11px] data-[state=active]:shadow-sm"
          >
            Gradients &amp; Solids
          </TabsTrigger>
        </TabsList>

        {mode === 'generative' && (
          <div className="flex items-center gap-2.5">
            <label
              htmlFor="studio-addon-animate-bg"
              className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground"
            >
              <Switch
                id="studio-addon-animate-bg"
                size="sm"
                checked={genConfig.animated}
                onCheckedChange={onToggleAnimated}
                aria-label="Animate background"
              />
              <span>Animate</span>
            </label>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={onRandomize}
                  className="h-8 gap-1 px-2.5 text-[11px]"
                >
                  <DicesIcon className="size-3.5" />
                  Shuffle
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                Randomize seed, layout, and palette
              </TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>

      <TabsContent
        value="generative"
        className="mt-0 flex min-h-0 flex-1 flex-col"
      >
        <ScrollArea className="min-h-0 flex-1 pr-2">
          <ul
            aria-label="Background treatments"
            className="flex flex-col gap-2"
          >
            {GENERATIVE_BACKGROUND_PRESETS.map((preset) => {
              const presetValue = serializeGenerativeBackground(preset.config);
              const isSelected = currentSerializedGen === presetValue;
              return (
                <li key={preset.id}>
                  <button
                    type="button"
                    aria-label={preset.name}
                    aria-pressed={isSelected}
                    title={preset.description}
                    onClick={() =>
                      onSelectGenerativePreset({
                        ...preset.config,
                        colors: [...preset.config.colors],
                      })
                    }
                    className={`group flex w-full cursor-pointer items-center gap-3 rounded-lg border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                      isSelected
                        ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
                        : 'border-border/50 bg-card/25 hover:border-border hover:bg-card/60'
                    }`}
                  >
                    <div
                      className="relative h-12 w-[5.25rem] shrink-0 overflow-hidden rounded-md border border-white/10"
                      style={{
                        background: getBackgroundPreviewCss(presetValue),
                      }}
                    >
                      <div className="absolute bottom-1 left-1 flex gap-0.5">
                        {preset.config.colors.slice(0, 4).map((hex, idx) => (
                          <span
                            key={`${preset.id}-${idx}`}
                            className="size-2 rounded-full border border-black/30"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] font-medium text-foreground">
                        {preset.name}
                      </span>
                      <span className="mt-0.5 block line-clamp-2 text-[10px] leading-relaxed text-muted-foreground">
                        {preset.description}
                      </span>
                    </div>
                    {isSelected && (
                      <CheckIcon
                        className="size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </ScrollArea>
      </TabsContent>

      <TabsContent
        value="classic"
        className="mt-0 flex min-h-0 flex-1 flex-col"
      >
        <ScrollArea className="min-h-0 flex-1 pr-2">
          <ul aria-label="Classic backgrounds" className="flex flex-col gap-2">
            {CLASSIC_BACKGROUND_PRESETS.map((preset) => {
              const isSelected = classicBackground === preset.value;
              return (
                <li key={preset.name}>
                  <button
                    type="button"
                    title={preset.name}
                    aria-label={preset.name}
                    aria-pressed={isSelected}
                    onClick={() => onSelectClassicPreset(preset.value)}
                    className={`group flex w-full cursor-pointer items-center gap-3 rounded-lg border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                      isSelected
                        ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
                        : 'border-border/50 bg-card/25 hover:border-border hover:bg-card/60'
                    }`}
                  >
                    <div
                      className="relative h-12 w-[5.25rem] shrink-0 rounded-md border border-white/10"
                      style={{ background: preset.value }}
                    />
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] font-medium text-foreground">
                        {preset.name}
                      </span>
                      <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                        {preset.value.startsWith('linear-gradient')
                          ? 'Gradient'
                          : 'Solid color'}
                      </span>
                    </div>
                    {isSelected && (
                      <CheckIcon
                        className="size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </ScrollArea>
      </TabsContent>
    </Tabs>
  );
}
