import { cn } from '@/lib/utils';

import { clamp, hsvaToHslString, round, type HsvaColor } from './color';
import { Interactive, type Interaction } from './interactive';
import { Pointer } from './pointer';

export interface SaturationProps {
  hsva: HsvaColor;
  onChange: (next: Pick<HsvaColor, 's' | 'v'>) => void;
  onChangeEnd?: () => void;
  className?: string;
}

export function Saturation({
  hsva,
  onChange,
  onChangeEnd,
  className,
}: SaturationProps) {
  const handleMove = (interaction: Interaction) => {
    onChange({
      s: interaction.left * 100,
      v: 100 - interaction.top * 100,
    });
  };

  const handleKey = (offset: Interaction) => {
    onChange({
      s: clamp(hsva.s + offset.left * 100, 0, 100),
      v: clamp(hsva.v - offset.top * 100, 0, 100),
    });
  };

  return (
    <div
      className={cn(
        'relative h-32 w-full overflow-hidden rounded-md ring-1 ring-black/10 ring-inset',
        className,
      )}
      style={{ backgroundColor: hsvaToHslString({ ...hsva, s: 100, v: 100 }) }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, rgba(255,255,255,0))',
        }}
      />
      <Interactive
        onMove={handleMove}
        onKey={handleKey}
        onEnd={onChangeEnd}
        aria-label="Saturation and brightness"
        aria-valuetext={`Saturation ${round(hsva.s)}%, brightness ${round(hsva.v)}%`}
        aria-valuenow={round(hsva.s)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <Pointer
          left={hsva.s / 100}
          top={1 - hsva.v / 100}
          color={hsvaToHslString(hsva)}
        />
      </Interactive>
    </div>
  );
}
