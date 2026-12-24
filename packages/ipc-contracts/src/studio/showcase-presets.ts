/**
 * IPC-facing Showcase preset contracts.
 * Runtime preset application stays in @qeda/system-studio.
 */
import type { StudioAspectRatio } from './types.js';

export type ShowcasePresetCategory =
  | 'product'
  | 'launch'
  | 'mobile'
  | 'social'
  | 'tutorial'
  | 'brand';

export interface ShowcasePresetSlot {
  key: string;
  label: string;
  description?: string;
  required: boolean;
  defaultValue?: string;
  example?: string;
}

export interface ShowcasePresetSegment {
  id: string;
  role: 'title' | 'recording' | 'outro';
  durationMs: number;
  text?: string;
  recordingIndex?: number;
  sourceOffsetMs?: number;
}

export interface ShowcasePresetVariant {
  id: string;
  label: string;
  aspectRatio: '16:9' | '9:16' | '1:1' | '4:3';
  maxDurationMs?: number;
  note?: string;
}

export interface ShowcasePresetSummary {
  id: string;
  title: string;
  description: string;
  category: ShowcasePresetCategory;
  tags: string[];
  requiredRecordings: number;
  aspectRatio: StudioAspectRatio;
  targetDurationMs: number;
  slots: ShowcasePresetSlot[];
  segments: Array<{
    id: string;
    role: ShowcasePresetSegment['role'];
    durationMs: number;
    text?: string;
    recordingIndex?: number;
    sourceOffsetMs?: number;
  }>;
  variants: ShowcasePresetVariant[];
}

export interface ShowcasePresetRecordingInput {
  assetId?: string;
  path?: string;
  name?: string;
  durationMs?: number;
}

export interface ApplyShowcasePresetInput {
  presetId: string;
  slots?: Record<string, string>;
  videos?: ShowcasePresetRecordingInput[];
  recordings?: ShowcasePresetRecordingInput[];
}

export interface AppliedShowcasePreset {
  presetId: string;
  title: string;
  durationMs: number;
  aspectRatio: StudioAspectRatio;
  trackIds: string[];
  videoClipIds: string[];
  captionClipIds: string[];
  recordings: Array<{ assetId: string; name: string; durationMs: number }>;
  slots: Record<string, string>;
  variants: ShowcasePresetVariant[];
  warnings: string[];
}
