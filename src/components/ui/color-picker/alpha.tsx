import { cn } from '@/lib/utils';

import { clamp, hsvaToHslaString, round, type HsvaColor } from './color';
import { Interactive, type Interaction } from './interactive';
import { Pointer } from './pointer';

export interface AlphaProps {
  hsva: HsvaColor;
  onChange: (next: Pick<HsvaColor, 'a'>) => void;
  onChangeEnd?: () => void;
  className?: string;
}

export function Alpha({ hsva, onChange, onChangeEnd, className }: AlphaProps) {
  const handleMove = (interaction: Interaction) => {
    onChange({ a: interaction.left });
  };

  const handleKey = (offset: Interaction) => {
    onChange({ a: clamp(hsva.a + offset.left) });
  };

  const from = hsvaToHslaString({ ...hsva, a: 0 });
  const to = hsvaToHslaString({ ...hsva, a: 1 });
  const value = round(hsva.a * 100);

  return (
    <div
      className={cn(
        'relative h-3 w-full overflow-hidden rounded-full ring-1 ring-black/10 ring-inset',
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          backgroundImage:
            'repeating-conic-gradient(#d4d4d8 0% 25%, #fafafa 0% 50%)',
          backgroundSize: '8px 8px',
        }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{ backgroundImage: `linear-gradient(90deg, ${from}, ${to})` }}
      />
      <Interactive
        onMove={handleMove}
        onKey={handleKey}
        onEnd={onChangeEnd}
        aria-label="Alpha"
        aria-valuetext={`${value}%`}
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <Pointer left={hsva.a} color={hsvaToHslaString(hsva)} />
      </Interactive>
    </div>
  );
}
