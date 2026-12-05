/**
 * components/studio/voiceover/VoiceoverDraftPopover.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * AI script drafting stays available without taking over the page: a brief,
 * style and target length live behind one button, and the resulting script is
 * sent back through the existing voiceover copilot transport.
 */

import { useState } from 'react';
import { Loader2Icon, SparklesIcon, WandSparklesIcon } from 'lucide-react';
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
import { Textarea } from '@/components/ui/textarea';

export type VoiceoverScriptStyle =
  'narrative' | 'instructional' | 'promotional' | 'conversational';

export interface VoiceoverDraftPopoverProps {
  brief: string;
  onBriefChange: (brief: string) => void;
  scriptStyle: VoiceoverScriptStyle;
  onScriptStyleChange: (style: VoiceoverScriptStyle) => void;
  targetDuration: number;
  onTargetDurationChange: (seconds: number) => void;
  onDraft: () => void;
  drafting: boolean;
  disabled: boolean;
  trackContext: string;
  error: string | null;
}

export function VoiceoverDraftPopover({
  brief,
  onBriefChange,
  scriptStyle,
  onScriptStyleChange,
  targetDuration,
  onTargetDurationChange,
  onDraft,
  drafting,
  disabled,
  trackContext,
  error,
}: VoiceoverDraftPopoverProps) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 border-border/60 bg-card/40 text-xs"
          disabled={drafting}
        >
          {drafting ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            <WandSparklesIcon className="size-3.5 text-primary" />
          )}
          {drafting ? 'Drafting…' : 'Draft with AI'}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem]">
        <div className="space-y-0.5">
          <p className="text-sm font-medium">Draft a script</p>
          <p className="text-xs text-muted-foreground">
            {trackContext ||
              'Describe the message, audience and delivery. The draft replaces the current script.'}
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="voiceover-brief"
            className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
          >
            Brief
          </label>
          <Textarea
            id="voiceover-brief"
            value={brief}
            onChange={(event) => onBriefChange(event.target.value)}
            placeholder="A 20 second launch intro for a calm, confident product demo…"
            className="min-h-24 resize-y text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              Style
            </label>
            <Select
              value={scriptStyle}
              onValueChange={(value) =>
                onScriptStyleChange(value as VoiceoverScriptStyle)
              }
            >
              <SelectTrigger aria-label="Script style" className="h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="narrative">Narrative</SelectItem>
                <SelectItem value="instructional">Instructional</SelectItem>
                <SelectItem value="promotional">Promotional</SelectItem>
                <SelectItem value="conversational">Conversational</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="voiceover-target-duration"
              className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-muted-foreground"
            >
              Length
              <span className="normal-case tracking-normal text-foreground">
                {targetDuration}s
              </span>
            </label>
            <input
              id="voiceover-target-duration"
              type="range"
              min={5}
              max={90}
              step={5}
              value={targetDuration}
              onChange={(event) =>
                onTargetDurationChange(Number(event.target.value))
              }
              className="mt-2 w-full accent-primary"
            />
          </div>
        </div>

        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}

        <Button
          type="button"
          size="sm"
          className="w-full gap-1.5"
          onClick={() => {
            setOpen(false);
            onDraft();
          }}
          disabled={!brief.trim() || drafting || disabled}
        >
          {drafting ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            <SparklesIcon className="size-3.5" />
          )}
          {drafting ? 'Drafting script…' : 'Generate draft'}
        </Button>
        <p className="text-[10px] leading-relaxed text-muted-foreground">
          Section tags like [Intro] are visual only — they organise the timeline
          but are never spoken.
        </p>
      </PopoverContent>
    </Popover>
  );
}
