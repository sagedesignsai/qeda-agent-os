import type { GenerativeBackgroundStyle } from '@/lib/studio/render/background-generator';

export type BackgroundTreatmentStyle =
  | GenerativeBackgroundStyle
  | 'gradient'
  | 'solid';
