/**
 * components/studio/voiceover/VoiceoverGenerateBar.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The take-name field and the primary generate action. Generation progress is
 * shown inline so the script and timeline stay visible while speech is being
 * synthesised.
 */

import { AudioLinesIcon, Loader2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from 'cn';

export interface VoiceoverGenerateBarProps {
  label: string;
  onLabelChange: (label: string) => void;
  canGenerate: boolean;
  isGenerating: boolean;
  isBusy: boolean;
  progressPercent: number;
  progressPhase: 'chunk' | 'resolving' | 'stitch' | 'saving' | null;
  error: string | null;
  onGenerate: () => void;
  onCancel: () => void;
  className?: string;
}

export function VoiceoverGenerateBar({
  label,
  onLabelChange,
  canGenerate,
  isGenerating,
  isBusy,
  progressPercent,
  progressPhase,
  error,
  onGenerate,
  onCancel,
  className,
}: VoiceoverGenerateBarProps) {
  return (
    <div
      className={cn(
        'shrink-0 border-t border-border/50 bg-card/20 px-5 py-3.5 md:px-6',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Take
          </span>
          <Input
            aria-label="Voiceover name"
            value={label}
            onChange={(event) => onLabelChange(event.target.value)}
            placeholder="Name this take"
            className="h-8 max-w-md border-border/50 bg-background/40 text-xs"
          />
        </div>

        {isGenerating ? (
          <div className="flex items-center gap-3">
            <div className="w-36 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Loader2Icon className="size-3 animate-spin" />
                {progressPhase === 'chunk'
                  ? 'Synthesising speech'
                  : progressPhase === 'stitch'
                    ? 'Stitching audio'
                    : progressPhase === 'saving'
                      ? 'Saving take'
                      : 'Preparing voiceover'}
                {progressPercent > 0 ? <span>{progressPercent}%</span> : null}
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full bg-primary transition-[width] duration-300"
                  style={{ width: `${Math.max(4, progressPercent)}%` }}
                />
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onCancel}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            size="sm"
            className="h-9 gap-2 px-4 shadow-sm"
            disabled={!canGenerate || isBusy}
            onClick={onGenerate}
          >
            <AudioLinesIcon className="size-4" />
            Generate voiceover
          </Button>
        )}
      </div>
      {error ? (
        <p role="alert" className="mt-2 truncate text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
