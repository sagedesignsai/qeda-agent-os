import { useEffect, useRef, useState } from 'react';
import { PipetteIcon, PlusIcon, Trash2Icon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

import { Alpha } from './alpha';
import {
  clamp,
  colorAtPosition,
  createStopId,
  gradientFromColor,
  hsvaToCss,
  isGradientValue,
  parseColor,
  parseGradient,
  serializeGradient,
  sortStops,
  type ColorGradient,
  type GradientStop,
  type GradientType,
  type HsvaColor,
} from './color';
import { GradientBar } from './gradient-bar';
import { Hue } from './hue';
import { Saturation } from './saturation';

const BLACK: HsvaColor = { h: 0, s: 0, v: 0, a: 1 };

const DEFAULT_SOLID_PRESETS = [
  '#ffffff',
  '#e5e7eb',
  '#9ca3af',
  '#4b5563',
  '#111827',
  '#000000',
  '#5885f7',
  '#22d3ee',
  '#34d399',
  '#fbbf24',
  '#fb7185',
  '#a78bfa',
] as const;

const DEFAULT_GRADIENT_PRESETS = [
  'linear-gradient(135deg, #1e1b4b 0%, #0ea5e9 100%)',
  'linear-gradient(90deg, #0f172a 0%, #4c1d95 50%, #db2777 100%)',
  'linear-gradient(90deg, #f97316 0%, #ec4899 50%, #8b5cf6 100%)',
  'radial-gradient(circle, #38bdf8 0%, #020617 100%)',
] as const;

export type ColorMode = 'solid' | 'gradient';

interface PickerState {
  mode: ColorMode;
  solid: HsvaColor;
  gradient: ColorGradient;
  selectedStopId: string;
  /** Color editor value; keeps hue/alpha stable while dragging through black. */
  active: HsvaColor;
  /** Whether the gradient has user edits worth preserving across mode switches. */
  gradientEdited: boolean;
}

function stateFromValue(value: string, allowGradient: boolean): PickerState {
  const gradient = allowGradient ? parseGradient(value) : null;

  if (gradient) {
    const stop = gradient.stops[0];
    const active = parseColor(stop.color) ?? BLACK;
    return {
      mode: 'gradient',
      solid: active,
      gradient,
      selectedStopId: stop.id,
      active,
      gradientEdited: true,
    };
  }

  const solid = parseColor(value) ?? BLACK;
  const seeded = gradientFromColor(solid);

  return {
    mode: 'solid',
    solid,
    gradient: seeded,
    selectedStopId: seeded.stops[0].id,
    active: solid,
    gradientEdited: false,
  };
}

function serializeState(state: PickerState): string {
  return state.mode === 'gradient'
    ? serializeGradient(state.gradient)
    : hsvaToCss(state.solid);
}

interface ModeButtonProps {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

function ModeButton({ active, onClick, children }: ModeButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'h-6 flex-1 rounded px-2 text-[11px] font-medium transition-colors',
        active
          ? 'bg-background text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

export interface ColorPickerProps {
  /** A CSS color or a simple linear/radial CSS gradient. */
  value: string;
  onChange: (value: string) => void;
  onChangeEnd?: (value: string) => void;
  allowGradient?: boolean;
  allowAlpha?: boolean;
  className?: string;
  solidPresets?: readonly string[];
  gradientPresets?: readonly string[];
}

export function ColorPicker({
  value,
  onChange,
  onChangeEnd,
  allowGradient = true,
  allowAlpha = true,
  className,
  solidPresets = DEFAULT_SOLID_PRESETS,
  gradientPresets = DEFAULT_GRADIENT_PRESETS,
}: ColorPickerProps) {
  const [state, setState] = useState<PickerState>(() =>
    stateFromValue(value, allowGradient),
  );
  const stateRef = useRef(state);
  const emitted = useRef(value);
  const lastAllowGradient = useRef(allowGradient);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    if (
      value === emitted.current &&
      allowGradient === lastAllowGradient.current
    ) {
      return;
    }

    emitted.current = value;
    lastAllowGradient.current = allowGradient;
    setState(stateFromValue(value, allowGradient));
  }, [value, allowGradient]);

  const commit = (next: PickerState, end = false) => {
    const serialized = serializeState(next);
    stateRef.current = next;
    setState(next);

    if (serialized !== emitted.current) {
      emitted.current = serialized;
      onChange(serialized);
    }

    if (end) onChangeEnd?.(serialized);
  };

  const endChange = () => {
    onChangeEnd?.(serializeState(stateRef.current));
  };

  const updateActive = (partial: Partial<HsvaColor>, end = false) => {
    const current = stateRef.current;
    const nextHsva: HsvaColor = {
      ...current.active,
      ...partial,
      a: allowAlpha ? (partial.a ?? current.active.a) : 1,
    };

    if (current.mode === 'solid') {
      commit({ ...current, solid: nextHsva, active: nextHsva }, end);
      return;
    }

    const stops = current.gradient.stops.map((stop) =>
      stop.id === current.selectedStopId
        ? { ...stop, color: hsvaToCss(nextHsva) }
        : stop,
    );

    commit(
      {
        ...current,
        active: nextHsva,
        gradient: { ...current.gradient, stops },
        gradientEdited: true,
      },
      end,
    );
  };

  const updateGradient = (
    mutate: (gradient: ColorGradient) => ColorGradient,
    end = false,
  ) => {
    const current = stateRef.current;
    const mutated = mutate(current.gradient);
    const gradient = { ...mutated, stops: sortStops(mutated.stops) };

    let selectedStopId = current.selectedStopId;
    let active = current.active;

    if (!gradient.stops.some((stop) => stop.id === selectedStopId)) {
      const fallback = gradient.stops[0];
      selectedStopId = fallback.id;
      active = parseColor(fallback.color) ?? active;
    }

    commit(
      { ...current, gradient, selectedStopId, active, gradientEdited: true },
      end,
    );
  };

  const selectStop = (id: string) => {
    const current = stateRef.current;
    const stop = current.gradient.stops.find((item) => item.id === id);
    if (!stop || stop.id === current.selectedStopId) return;

    commit({
      ...current,
      selectedStopId: id,
      active: parseColor(stop.color) ?? current.active,
    });
  };

  const switchMode = (mode: ColorMode) => {
    const current = stateRef.current;
    if (mode === current.mode) return;

    if (mode === 'gradient') {
      if (current.gradientEdited) {
        const stop =
          current.gradient.stops.find(
            (item) => item.id === current.selectedStopId,
          ) ?? current.gradient.stops[0];

        commit({
          ...current,
          mode,
          selectedStopId: stop.id,
          active: parseColor(stop.color) ?? current.solid,
        });
        return;
      }

      const gradient = gradientFromColor(current.solid);
      commit({
        ...current,
        mode,
        gradient,
        selectedStopId: gradient.stops[0].id,
        active: current.solid,
        gradientEdited: false,
      });
      return;
    }

    const stop =
      current.gradient.stops.find(
        (item) => item.id === current.selectedStopId,
      ) ?? current.gradient.stops[0];
    const solid = parseColor(stop.color) ?? current.solid;

    commit({ ...current, mode, solid, active: solid });
  };

  const addStop = () => {
    const current = stateRef.current;
    const stops = sortStops(current.gradient.stops);
    let position = 50;
    let bestGap = -1;

    for (let index = 0; index < stops.length - 1; index += 1) {
      const gap = stops[index + 1].position - stops[index].position;
      if (gap > bestGap) {
        bestGap = gap;
        position = (stops[index].position + stops[index + 1].position) / 2;
      }
    }

    const stop: GradientStop = {
      id: createStopId(),
      color: colorAtPosition(stops, position),
      position,
    };

    commit({
      ...current,
      gradient: {
        ...current.gradient,
        stops: sortStops([...stops, stop]),
      },
      selectedStopId: stop.id,
      active: parseColor(stop.color) ?? current.active,
      gradientEdited: true,
    });
  };

  const addStopFromBar = (stop: GradientStop) => {
    const current = stateRef.current;
    commit({
      ...current,
      gradient: {
        ...current.gradient,
        stops: sortStops([...current.gradient.stops, stop]),
      },
      selectedStopId: stop.id,
      active: parseColor(stop.color) ?? current.active,
      gradientEdited: true,
    });
  };

  const removeStop = (id: string) => {
    const current = stateRef.current;
    const stops = sortStops(current.gradient.stops);
    if (stops.length <= 2) return;

    const index = stops.findIndex((stop) => stop.id === id);
    if (index === -1) return;

    const remaining = stops.filter((stop) => stop.id !== id);
    const nextSelected = remaining[Math.max(0, index - 1)];

    commit({
      ...current,
      gradient: { ...current.gradient, stops: remaining },
      selectedStopId: nextSelected.id,
      active: parseColor(nextSelected.color) ?? current.active,
      gradientEdited: true,
    });
  };

  const setGradientType = (type: GradientType) => {
    updateGradient((gradient) => ({ ...gradient, type }));
  };

  const setAngle = (angle: number) => {
    updateGradient((gradient) => ({ ...gradient, angle }));
  };

  const setSelectedStopPosition = (position: number) => {
    const current = stateRef.current;
    updateGradient((gradient) => ({
      ...gradient,
      stops: gradient.stops.map((stop) =>
        stop.id === current.selectedStopId
          ? { ...stop, position: clamp(position, 0, 100) }
          : stop,
      ),
    }));
  };

  const applySolidPreset = (preset: string) => {
    const parsed = parseColor(preset);
    if (parsed) updateActive(parsed, true);
  };

  const applyGradientPreset = (preset: string) => {
    const gradient = parseGradient(preset);
    if (!gradient) return;

    const current = stateRef.current;
    const stop = gradient.stops[0];

    commit({
      ...current,
      mode: 'gradient',
      gradient,
      selectedStopId: stop.id,
      active: parseColor(stop.color) ?? current.active,
      gradientEdited: true,
    });
  };

  const selectedStop =
    state.gradient.stops.find((stop) => stop.id === state.selectedStopId) ??
    state.gradient.stops[0];

  const activeCss =
    state.mode === 'solid' ? hsvaToCss(state.solid) : selectedStop.color;

  const [hexDraft, setHexDraft] = useState(activeCss);
  const [lastCss, setLastCss] = useState(activeCss);

  if (activeCss !== lastCss) {
    setLastCss(activeCss);
    setHexDraft(activeCss);
  }

  const commitHex = () => {
    const parsed = parseColor(hexDraft.trim());
    if (parsed) {
      updateActive(parsed, true);
      return;
    }
    setHexDraft(activeCss);
  };

  interface EyeDropperInstance {
    open: () => Promise<{ sRGBHex: string }>;
  }

  const EyeDropperConstructor =
    typeof window === 'undefined'
      ? undefined
      : (
          window as unknown as {
            EyeDropper?: new () => EyeDropperInstance;
          }
        ).EyeDropper;

  const pickScreenColor = async () => {
    if (!EyeDropperConstructor) return;

    try {
      const result = await new EyeDropperConstructor().open();
      const parsed = parseColor(result.sRGBHex);
      if (parsed) updateActive(parsed, true);
    } catch {
      // The user cancelled the eyedropper.
    }
  };

  const unsupportedGradient =
    allowGradient && isGradientValue(value) && !parseGradient(value);

  return (
    <div className={cn('w-[17.5rem] select-none space-y-2.5', className)}>
      {allowGradient ? (
        <div
          role="group"
          aria-label="Color mode"
          className="grid grid-cols-2 gap-0.5 rounded-md bg-muted/50 p-0.5"
        >
          <ModeButton
            active={state.mode === 'solid'}
            onClick={() => switchMode('solid')}
          >
            Solid
          </ModeButton>
          <ModeButton
            active={state.mode === 'gradient'}
            onClick={() => switchMode('gradient')}
          >
            Gradient
          </ModeButton>
        </div>
      ) : null}

      {state.mode === 'gradient' ? (
        <>
          <GradientBar
            stops={state.gradient.stops}
            selectedId={state.selectedStopId}
            onSelect={selectStop}
            onChange={(stops) => {
              updateGradient((gradient) => ({ ...gradient, stops }));
            }}
            onAdd={addStopFromBar}
            onRemove={removeStop}
            onDragEnd={endChange}
          />

          <div className="flex items-center gap-1.5">
            <div
              role="group"
              aria-label="Gradient type"
              className="flex flex-1 gap-0.5 rounded-md bg-muted/50 p-0.5"
            >
              <ModeButton
                active={state.gradient.type === 'linear'}
                onClick={() => setGradientType('linear')}
              >
                Linear
              </ModeButton>
              <ModeButton
                active={state.gradient.type === 'radial'}
                onClick={() => setGradientType('radial')}
              >
                Radial
              </ModeButton>
            </div>

            {state.gradient.type === 'linear' ? (
              <div className="flex items-center gap-0.5">
                <Input
                  type="number"
                  min={0}
                  max={360}
                  step={1}
                  value={Math.round(state.gradient.angle)}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    if (Number.isFinite(next)) {
                      setAngle(clamp(next, 0, 360));
                    }
                  }}
                  aria-label="Gradient angle"
                  className="h-6 w-12 px-1 text-right text-[11px]"
                />
                <span className="text-[11px] text-muted-foreground">°</span>
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
              Stop
            </span>
            <Input
              type="number"
              min={0}
              max={100}
              step={1}
              value={Math.round(selectedStop.position)}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (Number.isFinite(next)) setSelectedStopPosition(next);
              }}
              aria-label="Stop position"
              className="h-6 w-14 px-1 text-right text-[11px]"
            />
            <span className="text-[11px] text-muted-foreground">%</span>

            <div className="ml-auto flex items-center gap-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => removeStop(selectedStop.id)}
                disabled={state.gradient.stops.length <= 2}
                aria-label="Remove gradient stop"
                title="Remove stop"
                className="size-6"
              >
                <Trash2Icon className="size-3.5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={addStop}
                aria-label="Add gradient stop"
                title="Add stop"
                className="size-6"
              >
                <PlusIcon className="size-3.5" />
              </Button>
            </div>
          </div>
        </>
      ) : null}

      <Saturation
        hsva={state.active}
        onChange={(next) => updateActive(next)}
        onChangeEnd={endChange}
      />

      <Hue
        hue={state.active.h}
        onChange={(next) => updateActive(next)}
        onChangeEnd={endChange}
      />

      {allowAlpha ? (
        <Alpha
          hsva={state.active}
          onChange={(next) => updateActive(next)}
          onChangeEnd={endChange}
        />
      ) : null}

      <div className="flex items-center gap-1.5">
        <span className="relative size-4 shrink-0 overflow-hidden rounded-[3px] ring-1 ring-black/20 ring-inset">
          <span
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              backgroundImage:
                'repeating-conic-gradient(#d4d4d8 0% 25%, #fafafa 0% 50%)',
              backgroundSize: '6px 6px',
            }}
          />
          <span
            aria-hidden="true"
            className="absolute inset-0"
            style={{ backgroundColor: activeCss }}
          />
        </span>

        <Input
          value={hexDraft}
          onChange={(event) => setHexDraft(event.target.value)}
          onBlur={commitHex}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              setHexDraft(activeCss);
              event.currentTarget.blur();
            }
          }}
          aria-label="Color value"
          spellCheck={false}
          className="h-7 flex-1 font-mono text-[11px] uppercase"
        />

        {allowAlpha ? (
          <div className="flex items-center gap-0.5">
            <Input
              type="number"
              min={0}
              max={100}
              step={1}
              value={Math.round(state.active.a * 100)}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (Number.isFinite(next)) {
                  updateActive({ a: clamp(next / 100) });
                }
              }}
              aria-label="Alpha"
              className="h-7 w-11 px-1 text-right font-mono text-[11px]"
            />
            <span className="text-[11px] text-muted-foreground">%</span>
          </div>
        ) : null}

        {EyeDropperConstructor ? (
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => pickScreenColor()}
            aria-label="Pick a color from the screen"
            title="Pick from screen"
            className="size-7 shrink-0"
          >
            <PipetteIcon className="size-3.5" />
          </Button>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1">
        {state.mode === 'solid'
          ? solidPresets.map((preset) => (
              <button
                key={preset}
                type="button"
                aria-label={`Preset ${preset}`}
                aria-pressed={activeCss.toLowerCase() === preset.toLowerCase()}
                title={preset}
                onClick={() => applySolidPreset(preset)}
                className="size-5 rounded border border-border/60 outline-none ring-offset-2 ring-offset-popover hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-ring"
                style={{ backgroundColor: preset }}
              />
            ))
          : gradientPresets.map((preset) => (
              <button
                key={preset}
                type="button"
                aria-label={`Gradient preset ${preset}`}
                title={preset}
                onClick={() => applyGradientPreset(preset)}
                className="h-5 w-10 rounded border border-border/60 outline-none ring-offset-2 ring-offset-popover hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring"
                style={{ backgroundImage: preset }}
              />
            ))}
      </div>

      {unsupportedGradient ? (
        <p className="text-[10px] leading-snug text-muted-foreground">
          This gradient uses CSS the visual editor can&apos;t parse. Editing
          above will replace it.
        </p>
      ) : null}
    </div>
  );
}
