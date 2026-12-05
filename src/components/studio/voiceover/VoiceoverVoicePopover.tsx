/**
 * components/studio/voiceover/VoiceoverVoicePopover.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Voice catalogue, audition and delivery settings. Kept in a popover so the
 * studio surface stays focused on the script and the generated takes.
 */

import {
  ChevronDownIcon,
  Loader2Icon,
  Mic2Icon,
  Volume2Icon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { TtsVoice } from '@/lib/tts/types';

export interface VoiceoverVoicePopoverProps {
  voices: TtsVoice[];
  selectedVoice: TtsVoice | undefined;
  voiceId: string;
  onVoiceIdChange: (id: string) => void;
  isLoading: boolean;
  error: string | null;
  speed: { min: number; max: number; step: number } | undefined;
  speedValue: number;
  onSpeedChange: (value: number) => void;
}

export function VoiceoverVoicePopover({
  voices,
  selectedVoice,
  voiceId,
  onVoiceIdChange,
  isLoading,
  error,
  speed,
  speedValue,
  onSpeedChange,
}: VoiceoverVoicePopoverProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 max-w-[15rem] gap-1.5 border-border/60 bg-card/40 px-2.5 text-xs font-medium"
        >
          <Mic2Icon className="size-3.5 text-primary" />
          <span className="truncate">
            {isLoading ? 'Loading voices…' : selectedVoice?.name || 'Voice'}
          </span>
          <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <div className="space-y-0.5">
          <p className="text-sm font-medium">Voice &amp; delivery</p>
          <p className="text-xs text-muted-foreground">
            Audition the catalog before sending the script.
          </p>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Voice
          </label>
          <Select
            value={selectedVoice?.id ?? voiceId}
            onValueChange={onVoiceIdChange}
            disabled={isLoading || voices.length === 0}
          >
            <SelectTrigger aria-label="Voice" className="h-9">
              <SelectValue
                placeholder={isLoading ? 'Loading voices…' : 'Choose a voice'}
              />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {voices.map((voice) => (
                <SelectItem key={voice.id} value={voice.id}>
                  {voice.name} · {voice.locale}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selectedVoice ? (
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {[selectedVoice.accent, selectedVoice.gender, selectedVoice.age]
                .filter(Boolean)
                .join(' · ') || selectedVoice.family}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5 border-t border-border/50 pt-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium">Sample</span>
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              {selectedVoice?.provider ?? 'TTS'}
            </span>
          </div>
          {selectedVoice?.previewUrl ? (
            <audio
              aria-label={`${selectedVoice.name} voice sample`}
              controls
              preload="none"
              src={selectedVoice.previewUrl}
              className="h-9 w-full"
            />
          ) : (
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <Volume2Icon className="size-3.5" /> No preview for this voice
            </div>
          )}
        </div>

        {speed ? (
          <div className="space-y-1.5 border-t border-border/50 pt-2.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="voiceover-speed" className="font-medium">
                Speaking speed
              </label>
              <span className="tabular-nums text-muted-foreground">
                {speedValue.toFixed(2).replace(/0$/, '')}×
              </span>
            </div>
            <input
              id="voiceover-speed"
              type="range"
              min={speed.min}
              max={speed.max}
              step={speed.step}
              value={speedValue}
              onChange={(event) => onSpeedChange(Number(event.target.value))}
              className="mt-1 w-full accent-primary"
            />
          </div>
        ) : null}

        {isLoading ? (
          <div className="flex items-center gap-2 border-t border-border/50 pt-2.5 text-[11px] text-muted-foreground">
            <Loader2Icon className="size-3 animate-spin" /> Refreshing voice
            catalog…
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
