/**
 * components/studio/inspector/components/StudioColorField.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Compact color swatch + development value for the Studio inspector.
 *
 * Thin wrapper over the shared ColorPickerField: the swatch opens the picker,
 * the row keeps the original hex/CSS text input contract.
 */

import { ColorPickerField } from '@/components/ui/color-picker';

export interface StudioColorFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
}

export function StudioColorField({
  label,
  value,
  onChange,
  className,
}: StudioColorFieldProps) {
  return (
    <ColorPickerField
      label={label}
      value={value}
      onChange={onChange}
      allowGradient={false}
      allowAlpha={false}
      className={className}
    />
  );
}
