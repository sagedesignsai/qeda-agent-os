/**
 * components/studio/content/primitives/ProceduralScoreControl.tsx
 * Collapsible control that scores the open take with offline procedural audio.
 * Rendering happens in the main process. Nothing is fetched on mount.
 */

import { useId, useRef, useState } from 'react';
import { ChevronDownIcon, MusicIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useIpcInvoke } from '@/hooks/use-ipc';
import {
  MUSIC_MOODS,
  SFX_KINDS,
  type MusicMood,
  type SfxKind,
} from '@/lib/studio/audio/procedural/synth';

const MAX_CUES = 32;
const MIN_DURATION_SEC = 1;
const MAX_DURATION_SEC = 600;

const MOOD_LABELS: Record<MusicMood, string> = {
  calm: 'Calm',
  driving: 'Driving',
  tense: 'Tense',
};

const SFX_LABELS: Record<SfxKind, string> = {
  click: 'Click',
  tick: 'Tick',
  pop: 'Pop',
  chime: 'Chime',
  whoosh: 'Whoosh',
};

interface CueDraft {
  key: number;
  sfx: SfxKind;
  atSec: number;
}

type ScoreAddResult =
  | { success: true; measuredLufs: number; targetReached: boolean }
  | { success: false; error: string };

export function ProceduralScoreControl({ takeId }: { takeId: string | null }) {
  const invoke = useIpcInvoke();
  const idPrefix = useId();
  const nextCueKey = useRef(0);
  const [open, setOpen] = useState(false);
  const [mood, setMood] = useState<MusicMood>('calm');
  const [durationSec, setDurationSec] = useState(30);
  const [cues, setCues] = useState<CueDraft[]>([]);
  const [busy, setBusy] = useState(false);

  const durationValid =
    Number.isFinite(durationSec) &&
    durationSec >= MIN_DURATION_SEC &&
    durationSec <= MAX_DURATION_SEC;
  const cuesValid = cues.every(
    (cue) =>
      Number.isFinite(cue.atSec) && cue.atSec >= 0 && cue.atSec < durationSec,
  );
  const canSubmit = Boolean(takeId) && durationValid && cuesValid && !busy;

  const addCue = () => {
    const key = nextCueKey.current;
    nextCueKey.current += 1;
    setCues((current) => [...current, { key, sfx: 'chime', atSec: 0 }]);
  };

  const updateCue = (key: number, patch: Partial<Omit<CueDraft, 'key'>>) => {
    setCues((current) =>
      current.map((cue) => (cue.key === key ? { ...cue, ...patch } : cue)),
    );
  };

  const removeCue = (key: number) => {
    setCues((current) => current.filter((cue) => cue.key !== key));
  };

  const addScore = async () => {
    if (!takeId || !canSubmit) return;
    setBusy(true);
    try {
      const result = await invoke<ScoreAddResult>(
        'studio:procedural-score-add',
        {
          takeId,
          mood,
          durationMs: Math.round(durationSec * 1000),
          cues: cues.map(({ sfx, atSec }) => ({
            sfx,
            atMs: Math.round(atSec * 1000),
          })),
        },
      );
      if (result.success) {
        toast.success(
          result.targetReached
            ? 'Score added to the audio lane at -15 LUFS'
            : 'Score added; the peak limit kept it short of -15 LUFS',
        );
      } else {
        toast.error('Score was not added', { description: result.error });
      }
    } catch (error) {
      toast.error('Score was not added', {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const panelId = `${idPrefix}-panel`;
  const lengthId = `${idPrefix}-length`;

  return (
    <section
      aria-label="Procedural score"
      className="shrink-0 rounded-md border border-border/40 bg-muted/20"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-[11px] font-semibold text-foreground"
      >
        <span className="flex items-center gap-1.5">
          <MusicIcon className="size-3.5" aria-hidden="true" />
          Procedural score
        </span>
        <ChevronDownIcon
          className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={panelId}
          className="flex flex-col gap-3 border-t border-border/40 p-2"
        >
          {!takeId && (
            <p className="text-[11px] text-muted-foreground">
              Open a project to score it.
            </p>
          )}

          <fieldset className="flex flex-col gap-1.5">
            <legend className="text-[11px] font-medium text-foreground">
              Mood
            </legend>
            <div className="grid grid-cols-3 gap-1">
              {MUSIC_MOODS.map((option) => (
                <Button
                  key={option}
                  type="button"
                  size="sm"
                  variant={mood === option ? 'default' : 'outline'}
                  aria-pressed={mood === option}
                  onClick={() => setMood(option)}
                >
                  {MOOD_LABELS[option]}
                </Button>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={lengthId}
              className="text-[11px] font-medium text-foreground"
            >
              Length (seconds)
            </label>
            <Input
              id={lengthId}
              type="number"
              min={MIN_DURATION_SEC}
              max={MAX_DURATION_SEC}
              step={1}
              value={durationSec}
              onChange={(event) => setDurationSec(Number(event.target.value))}
              className="h-8 text-xs"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-foreground">
              Cues
            </span>
            {cues.length === 0 && (
              <p className="text-[11px] text-muted-foreground">
                The score plays without cues until you add one.
              </p>
            )}
            <ul className="flex flex-col gap-1.5">
              {cues.map((cue, index) => {
                const number = index + 1;
                return (
                  <li key={cue.key} className="flex items-center gap-1.5">
                    <select
                      aria-label={`Cue ${number} sound`}
                      value={cue.sfx}
                      onChange={(event) =>
                        updateCue(cue.key, {
                          sfx: event.target.value as SfxKind,
                        })
                      }
                      className="h-8 flex-1 rounded-md border border-border/40 bg-background px-1.5 text-xs text-foreground"
                    >
                      {SFX_KINDS.map((option) => (
                        <option key={option} value={option}>
                          {SFX_LABELS[option]}
                        </option>
                      ))}
                    </select>
                    <Input
                      aria-label={`Cue ${number} start (seconds)`}
                      type="number"
                      min={0}
                      step={0.1}
                      value={cue.atSec}
                      onChange={(event) =>
                        updateCue(cue.key, {
                          atSec: Number(event.target.value),
                        })
                      }
                      className="h-8 w-20 text-xs"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove cue ${number}`}
                      onClick={() => removeCue(cue.key)}
                    >
                      <Trash2Icon className="size-3.5" aria-hidden="true" />
                    </Button>
                  </li>
                );
              })}
            </ul>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={cues.length >= MAX_CUES}
              onClick={addCue}
            >
              <PlusIcon className="size-3.5" aria-hidden="true" />
              Add cue
            </Button>
            {!cuesValid && (
              <p role="alert" className="text-[11px] text-destructive">
                Every cue must start inside the score.
              </p>
            )}
          </div>

          <Button
            type="button"
            size="sm"
            disabled={!canSubmit}
            onClick={() => void addScore()}
          >
            Add score to timeline
          </Button>
        </div>
      )}
    </section>
  );
}
