import { cn } from '@/lib/utils';

import { clamp, hsvaToHslString, round, type HsvaColor } from './color';
import { Interactive, type Interaction } from './interactive';
import { Pointer } from './pointer';

export interface HueProps {
  hue: number;
  onChange: (next: Pick<HsvaColor, 'h'>) => void;
  onChangeEnd?: () => void;
  className?: string;
}

export function Hue({ hue, onChange, onChangeEnd, className }: HueProps) {
  const handleMove = (interaction: Interaction) => {
    onChange({ h: 360 * interaction.left });
  };

  const handleKey = (offset: Interaction) => {
    onChange({ h: clamp(hue + offset.left * 360, 0, 360) });
  };

  return (
    <div
      className={cn(
        'relative h-3 w-full rounded-full ring-1 ring-black/10 ring-inset',
        className,
      )}
      style={{
        background:
          'linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)',
      }}
    >
      <Interactive
        onMove={handleMove}
        onKey={handleKey}
        onEnd={onChangeEnd}
        aria-label="Hue"
        aria-valuenow={round(hue)}
        aria-valuemin={0}
        aria-valuemax={360}
      >
        <Pointer
          left={hue / 360}
          color={hsvaToHslString({ h: hue, s: 100, v: 100, a: 1 })}
        />
      </Interactive>
    </div>
  );
}
