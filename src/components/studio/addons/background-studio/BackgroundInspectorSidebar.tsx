import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import {
  ColorPickerField,
  isGradientValue,
  parseGradient,
} from '@/components/ui/color-picker';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  BACKGROUND_PALETTES,
  CLASSIC_BACKGROUND_PRESETS,
  type BauhausShapeMode,
  type GenerativeBackgroundConfig,
  type GenerativeBackgroundStyle,
} from '@/lib/studio/render/background-generator';
import type { BackgroundTreatmentStyle } from './types';

const BACKGROUND_STYLE_OPTIONS: Array<{
  value: BackgroundTreatmentStyle;
  label: string;
}> = [
  { value: 'bauhaus', label: 'Bauhaus Tiles' },
  { value: 'waves', label: 'Color Waves' },
  { value: 'plasma', label: 'Plasma Shader' },
  { value: 'aurora', label: 'Aurora Mesh' },
  { value: 'terrain', label: 'Dot Terrain' },
  { value: 'orbits', label: 'Orbital Rings' },
  { value: 'trails', label: 'Silk Trails' },
  { value: 'contours', label: 'Topographic Contours' },
  { value: 'prism', label: 'Prismatic Cells' },
  { value: 'moire', label: 'Moiré Loom' },
  { value: 'gradient', label: 'Gradient' },
  { value: 'solid', label: 'Solid' },
];

function isBackgroundTreatmentStyle(
  value: string,
): value is BackgroundTreatmentStyle {
  return BACKGROUND_STYLE_OPTIONS.some((option) => option.value === value);
}

const BAUHAUS_SHAPE_OPTIONS: Array<{
  value: BauhausShapeMode;
  label: string;
}> = [
  { value: 'mixed', label: 'Mixed Geometry' },
  { value: 'quarters', label: 'Quarter Circles' },
  { value: 'petals', label: 'Petals & Leaves' },
  { value: 'circles', label: 'Circles & Arches' },
];

const CLASSIC_GRADIENT_PRESETS = CLASSIC_BACKGROUND_PRESETS.filter((preset) =>
  preset.value.includes('gradient'),
).map((preset) => preset.value);

function densityLabelForStyle(style: GenerativeBackgroundStyle): string {
  if (style === 'bauhaus') return 'Rows';
  if (style === 'waves') return 'Wave bands';
  if (style === 'plasma') return 'Plasma lines';
  if (style === 'terrain') return 'Grid density';
  if (style === 'orbits') return 'Orbital rings';
  if (style === 'trails') return 'Light streams';
  if (style === 'contours') return 'Contour bands';
  if (style === 'prism') return 'Cell count';
  if (style === 'moire') return 'Ring detail';
  return 'Mesh orbs';
}

function intensityLabelForStyle(style: GenerativeBackgroundStyle): string {
  if (style === 'bauhaus') return 'Tile gap';
  if (style === 'waves') return 'Wave curve';
  if (style === 'plasma') return 'Warp amount';
  if (style === 'terrain') return 'Wave height';
  if (style === 'orbits') return 'Trail length';
  if (style === 'trails') return 'Path curve';
  if (style === 'contours') return 'Field relief';
  if (style === 'prism') return 'Cell spacing';
  if (style === 'moire') return 'Petal depth';
  return 'Drift range';
}

export interface BackgroundInspectorSidebarProps {
  mode: 'generative' | 'classic';
  style: BackgroundTreatmentStyle;
  genConfig: GenerativeBackgroundConfig;
  classicBackground: string;
  onUpdateGenConfig: (
    updater: (
      current: GenerativeBackgroundConfig,
    ) => GenerativeBackgroundConfig,
  ) => void;
  onApplyPalette: (paletteId: string) => void;
  onUpdatePaletteColor: (index: number, hex: string) => void;
  onClassicChange: (value: string) => void;
  onSelectStyle: (style: BackgroundTreatmentStyle) => void;
  treatments: ReactNode;
}

export function BackgroundInspectorSidebar({
  mode,
  style,
  genConfig,
  classicBackground,
  onUpdateGenConfig,
  onApplyPalette,
  onUpdatePaletteColor,
  onClassicChange,
  onSelectStyle,
  treatments,
}: BackgroundInspectorSidebarProps) {
  return (
    <div className="flex min-h-0 flex-col border-t border-border/50 bg-card/25 lg:border-l lg:border-t-0">
      <Tabs defaultValue="adjust" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="mx-4 mt-4 grid h-9 shrink-0 grid-cols-2 bg-secondary/60">
          <TabsTrigger value="adjust" className="text-xs">
            Adjust
          </TabsTrigger>
          <TabsTrigger value="treatments" className="text-xs">
            Treatments
          </TabsTrigger>
        </TabsList>

        <TabsContent
          value="adjust"
          className="mt-0 min-h-0 flex-1 overflow-hidden"
        >
          <ScrollArea className="h-full">
            <div className="p-5">
              <FieldGroup className="gap-4">
                <Field>
                  <FieldLabel htmlFor="studio-addon-bg-style">
                    Background style
                  </FieldLabel>
                  <Select
                    value={style}
                    onValueChange={(value) => {
                      if (isBackgroundTreatmentStyle(value)) {
                        onSelectStyle(value);
                      }
                    }}
                  >
                    <SelectTrigger
                      id="studio-addon-bg-style"
                      className="h-9 w-full text-xs"
                    >
                      <SelectValue placeholder="Choose a style" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {BACKGROUND_STYLE_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </FieldGroup>

              <div className="mt-5">
                {mode === 'generative' ? (
                  <FieldGroup className="gap-4">
                    {genConfig.style === 'bauhaus' && (
                      <Field>
                        <FieldLabel htmlFor="studio-addon-bg-shape">
                          Tile geometry
                        </FieldLabel>
                        <Select
                          value={genConfig.shapeMode}
                          onValueChange={(value: BauhausShapeMode) =>
                            onUpdateGenConfig((current) => ({
                              ...current,
                              shapeMode: value,
                            }))
                          }
                        >
                          <SelectTrigger
                            id="studio-addon-bg-shape"
                            className="h-8 w-full text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              {BAUHAUS_SHAPE_OPTIONS.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                  {opt.label}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                    )}

                    <Separator />

                    <div className="text-[11px] font-medium text-foreground/80">
                      Layout and motion
                    </div>

                    <Field>
                      <div className="flex items-center justify-between">
                        <FieldLabel>
                          {densityLabelForStyle(genConfig.style)}
                        </FieldLabel>
                        <span className="font-mono text-xs text-muted-foreground">
                          {genConfig.density}
                        </span>
                      </div>
                      <Slider
                        min={genConfig.style === 'plasma' ? 6 : 2}
                        max={genConfig.style === 'plasma' ? 24 : 16}
                        step={1}
                        value={[genConfig.density]}
                        onValueChange={([value]) =>
                          onUpdateGenConfig((current) => ({
                            ...current,
                            density: value ?? current.density,
                          }))
                        }
                      />
                    </Field>

                    <Field>
                      <div className="flex items-center justify-between">
                        <FieldLabel>
                          {intensityLabelForStyle(genConfig.style)}
                        </FieldLabel>
                        <span className="font-mono text-xs text-muted-foreground">
                          {genConfig.intensity}%
                        </span>
                      </div>
                      <Slider
                        min={0}
                        max={100}
                        step={5}
                        value={[genConfig.intensity]}
                        onValueChange={([value]) =>
                          onUpdateGenConfig((current) => ({
                            ...current,
                            intensity: value ?? current.intensity,
                          }))
                        }
                      />
                    </Field>

                    {genConfig.style === 'plasma' && (
                      <Field>
                        <FieldLabel className="w-full cursor-pointer items-center justify-between gap-2 text-xs">
                          React to audio
                          <Checkbox
                            aria-label="React to audio"
                            checked={Boolean(genConfig.audioReactive)}
                            onCheckedChange={(checked) =>
                              onUpdateGenConfig((current) => ({
                                ...current,
                                audioReactive: checked === true,
                              }))
                            }
                          />
                        </FieldLabel>
                      </Field>
                    )}

                    {(genConfig.style === 'waves' ||
                      genConfig.style === 'trails') && (
                      <Field>
                        <div className="flex items-center justify-between">
                          <FieldLabel>
                            {genConfig.style === 'trails'
                              ? 'Stream angle'
                              : 'Wave angle'}
                          </FieldLabel>
                          <span className="font-mono text-xs text-muted-foreground">
                            {genConfig.angle}°
                          </span>
                        </div>
                        <Slider
                          min={-45}
                          max={45}
                          step={2}
                          value={[genConfig.angle]}
                          onValueChange={([value]) =>
                            onUpdateGenConfig((current) => ({
                              ...current,
                              angle: value ?? current.angle,
                            }))
                          }
                        />
                      </Field>
                    )}

                    {genConfig.animated && (
                      <Field>
                        <div className="flex items-center justify-between">
                          <FieldLabel>Animation speed</FieldLabel>
                          <span className="font-mono text-xs text-muted-foreground">
                            {genConfig.speed.toFixed(2)}x
                          </span>
                        </div>
                        <Slider
                          min={0.25}
                          max={2.5}
                          step={0.25}
                          value={[genConfig.speed]}
                          onValueChange={([value]) =>
                            onUpdateGenConfig((current) => ({
                              ...current,
                              speed: value ?? current.speed,
                            }))
                          }
                        />
                      </Field>
                    )}

                    <Separator />

                    <div className="text-[11px] font-medium text-foreground/80">
                      Palette
                    </div>

                    <Field>
                      <FieldLabel htmlFor="studio-addon-bg-palette">
                        Color palette
                      </FieldLabel>
                      <Select
                        value={genConfig.paletteId}
                        onValueChange={onApplyPalette}
                      >
                        <SelectTrigger
                          id="studio-addon-bg-palette"
                          className="h-8 w-full text-xs"
                        >
                          <SelectValue placeholder="Custom palette" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {BACKGROUND_PALETTES.map((palette) => (
                              <SelectItem key={palette.id} value={palette.id}>
                                {palette.name}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </Field>

                    <Field>
                      <div className="flex items-center justify-between gap-2">
                        <FieldLabel htmlFor="studio-addon-bg-base-color">
                          Base &amp; swatches
                        </FieldLabel>
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px] font-normal"
                        >
                          Seed #{genConfig.seed}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Input
                          id="studio-addon-bg-base-color"
                          type="color"
                          title="Base background color"
                          aria-label="Base background color"
                          value={genConfig.baseColor}
                          onChange={(event) =>
                            onUpdateGenConfig((current) => ({
                              ...current,
                              baseColor: event.target.value,
                            }))
                          }
                          className="h-8 w-10 shrink-0 cursor-pointer p-0.5"
                        />
                        <div className="flex flex-1 items-center gap-1 rounded-md border border-border/60 bg-background/60 p-1">
                          {genConfig.colors.map((hex, idx) => (
                            <input
                              key={`swatch-${idx}`}
                              type="color"
                              aria-label={`Palette color ${idx + 1}`}
                              value={hex}
                              onChange={(event) =>
                                onUpdatePaletteColor(idx, event.target.value)
                              }
                              className="h-6 w-full min-w-0 cursor-pointer rounded border-0 bg-transparent p-0"
                            />
                          ))}
                        </div>
                      </div>
                    </Field>
                  </FieldGroup>
                ) : (
                  <FieldGroup className="gap-4">
                    <div className="text-[11px] font-medium text-foreground/80">
                      Color and gradient
                    </div>
                    <Field>
                      <FieldLabel htmlFor="studio-addon-canvas-background-color">
                        Background
                      </FieldLabel>
                      <ColorPickerField
                        id="studio-addon-canvas-background-color"
                        label="Background"
                        value={classicBackground}
                        onChange={onClassicChange}
                        allowGradient
                        allowAlpha
                        gradientPresets={CLASSIC_GRADIENT_PRESETS}
                      />
                    </Field>
                    {isGradientValue(classicBackground) &&
                    !parseGradient(classicBackground) ? (
                      <Field>
                        <FieldLabel htmlFor="studio-addon-canvas-background-css">
                          Raw CSS value
                        </FieldLabel>
                        <Input
                          id="studio-addon-canvas-background-css"
                          value={classicBackground}
                          onChange={(event) =>
                            onClassicChange(event.target.value)
                          }
                          placeholder="#101827 or linear-gradient(...)"
                        />
                        <p className="text-[10px] leading-snug text-muted-foreground">
                          This gradient uses syntax the visual editor
                          doesn&apos;t understand yet. Edit it here, or use the
                          picker to replace it.
                        </p>
                      </Field>
                    ) : null}
                  </FieldGroup>
                )}
              </div>
            </div>
          </ScrollArea>
        </TabsContent>

        <TabsContent
          value="treatments"
          className="mt-0 flex min-h-0 flex-1 flex-col overflow-hidden p-4"
        >
          {treatments}
        </TabsContent>
      </Tabs>
    </div>
  );
}
