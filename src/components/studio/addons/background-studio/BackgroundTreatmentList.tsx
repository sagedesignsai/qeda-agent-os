import { CheckIcon, DicesIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Switch } from '@/components/ui/switch';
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

export interface BackgroundTreatmentListProps {
  mode: 'generative' | 'classic';
  genConfig: GenerativeBackgroundConfig;
  currentSerializedGen: string;
  classicBackground: string;
  onSelectGenerativePreset: (config: GenerativeBackgroundConfig) => void;
  onSelectClassicPreset: (value: string) => void;
  onToggleAnimated: (animated: boolean) => void;
  onRandomize: () => void;
}

export function BackgroundTreatmentList({
  mode,
  genConfig,
  currentSerializedGen,
  classicBackground,
  onSelectGenerativePreset,
  onSelectClassicPreset,
  onToggleAnimated,
  onRandomize,
}: BackgroundTreatmentListProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {mode === 'generative' ? (
        <div className="flex shrink-0 items-center justify-between gap-2">
          <label
            htmlFor="studio-addon-animate-bg"
            className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"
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
                className="h-8 gap-1.5 px-3 text-xs"
              >
                <DicesIcon className="size-3.5" />
                Shuffle
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              Change the pattern seed while keeping this style and palette
            </TooltipContent>
          </Tooltip>
        </div>
      ) : null}

      <ScrollArea className="min-h-0 flex-1 pr-2">
        <div className="space-y-5">
          <section aria-labelledby="background-procedural-treatments">
            <h3
              id="background-procedural-treatments"
              className="mb-2 text-[11px] font-medium text-foreground/80"
            >
              Procedural treatments
            </h3>
            <ul
              aria-label="Procedural treatments"
              className="flex flex-col gap-2"
            >
              {GENERATIVE_BACKGROUND_PRESETS.map((preset) => {
                const presetValue = serializeGenerativeBackground(
                  preset.config,
                );
                const isSelected =
                  mode === 'generative' &&
                  currentSerializedGen === presetValue;
                return (
                  <li key={preset.id}>
                    <TreatmentRow
                      name={preset.name}
                      description={preset.description}
                      background={getBackgroundPreviewCss(presetValue)}
                      colors={preset.config.colors}
                      selected={isSelected}
                      onClick={() =>
                        onSelectGenerativePreset({
                          ...preset.config,
                          colors: [...preset.config.colors],
                        })
                      }
                    />
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="background-color-treatments">
            <h3
              id="background-color-treatments"
              className="mb-2 text-[11px] font-medium text-foreground/80"
            >
              Gradients and solids
            </h3>
            <ul
              aria-label="Gradient and solid treatments"
              className="flex flex-col gap-2"
            >
              {CLASSIC_BACKGROUND_PRESETS.map((preset) => {
                const isSelected =
                  mode === 'classic' && classicBackground === preset.value;
                return (
                  <li key={preset.name}>
                    <TreatmentRow
                      name={preset.name}
                      description={
                        preset.value.startsWith('linear-gradient')
                          ? 'Gradient'
                          : 'Solid color'
                      }
                      background={preset.value}
                      selected={isSelected}
                      onClick={() => onSelectClassicPreset(preset.value)}
                    />
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </ScrollArea>
    </div>
  );
}

function TreatmentRow({
  name,
  description,
  background,
  colors = [],
  selected,
  onClick,
}: {
  name: string;
  description: string;
  background: string;
  colors?: readonly string[];
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={name}
      aria-pressed={selected}
      title={description}
      onClick={onClick}
      className={`group flex w-full cursor-pointer items-center gap-3 rounded-lg border p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
        selected
          ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
          : 'border-border/50 bg-card/25 hover:border-border hover:bg-card/60'
      }`}
    >
      <div
        className="relative h-12 w-[5.25rem] shrink-0 overflow-hidden rounded-md border border-white/10"
        style={{ background }}
      >
        {colors.length > 0 ? (
          <div className="absolute bottom-1 left-1 flex gap-0.5">
            {colors.slice(0, 4).map((hex, index) => (
              <span
                key={`${name}-${index}`}
                className="size-2 rounded-full border border-black/30"
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-medium text-foreground">
          {name}
        </span>
        <span className="mt-0.5 block line-clamp-2 text-[10px] leading-relaxed text-muted-foreground">
          {description}
        </span>
      </div>
      {selected ? (
        <CheckIcon
          className="size-4 shrink-0 text-primary"
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}
