/**
 * Compact inspector row: swatch opens the picker, the text input accepts any
 * CSS color (or gradient when enabled).
 */

import { useMemo, useState } from 'react';

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';

import { ColorPicker } from './color-picker';
import { isColorValue, isGradientValue, parseColor } from './color';

const FALLBACK_SWATCH =
  'linear-gradient(135deg, #38bdf8 25%, #0ea5e9 25% 50%, #38bdf8 50% 75%, #0ea5e9 75%)';

const CHECKERBOARD = 'repeating-conic-gradient(#d4d4d8 0% 25%, #fafafa 0% 50%)';

export interface ColorPickerFieldProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onChangeEnd?: (value: string) => void;
  disabled?: boolean;
  allowGradient?: boolean;
  allowAlpha?: boolean;
  className?: string;
  solidPresets?: readonly string[];
  gradientPresets?: readonly string[];
}

export function ColorPickerField({
  id,
  label,
  value,
  onChange,
  onChangeEnd,
  disabled = false,
  allowGradient = true,
  allowAlpha = true,
  className,
  solidPresets,
  gradientPresets,
}: ColorPickerFieldProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [lastValue, setLastValue] = useState(value);

  if (value !== lastValue) {
    setLastValue(value);
    setDraft(value);
  }

  const parsed = useMemo(() => parseColor(value), [value]);
  const showsGradient = isGradientValue(value);
  const preview = showsGradient || parsed ? value : FALLBACK_SWATCH;

  const commit = () => {
    const next = draft.trim();
    if (!next) {
      setDraft(value);
      return;
    }
    if (next === value) return;

    // Accept any gradient syntax when gradients are enabled: the picker shows a
    // warning for gradients it cannot model, and the raw value round-trips.
    const isValid =
      allowGradient && isGradientValue(next) ? true : isColorValue(next);

    if (isValid) onChange(next);
    else setDraft(value);
  };

  return (
    <div
      className={cn(
        'flex h-7 min-w-0 items-center gap-1 rounded-md border border-input bg-muted/20 pl-1 pr-0.5 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25',
        disabled && 'pointer-events-none opacity-50',
        className,
      )}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label={`${label} color picker`}
            title={`${label} color picker`}
            className="relative size-4 shrink-0 overflow-hidden rounded-[3px] outline-none ring-1 ring-black/20 ring-inset focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                backgroundImage: CHECKERBOARD,
                backgroundSize: '6px 6px',
              }}
            />
            <span
              aria-hidden="true"
              className="absolute inset-0"
              style={{ background: preview }}
            />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-2">
          <ColorPicker
            value={value}
            onChange={(next) => {
              setDraft(next);
              onChange(next);
            }}
            onChangeEnd={onChangeEnd}
            allowGradient={allowGradient}
            allowAlpha={allowAlpha}
            solidPresets={solidPresets}
            gradientPresets={gradientPresets}
          />
        </PopoverContent>
      </Popover>

      <input
        id={id}
        value={draft}
        disabled={disabled}
        aria-label={`${label} value`}
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setDraft(value);
            event.currentTarget.blur();
          }
        }}
        placeholder="#rrggbb"
        className="h-full min-w-0 flex-1 bg-transparent px-1 font-mono text-[11px] text-foreground outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}
