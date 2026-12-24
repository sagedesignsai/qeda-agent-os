/**
 * Showcase Studio voiceover writer and speech generator.
 *
 * The script editor and real TTS controls are the primary workflow. The
 * project-scoped copilot remains available for drafting, while generated audio
 * is persisted by the TTS service and can be copied into the project timeline.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLinesIcon,
  Clock3Icon,
  DownloadIcon,
  Loader2Icon,
  Mic2Icon,
  PlusIcon,
  SparklesIcon,
  Volume2Icon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { timelineStore } from '@/hooks/use-timeline-store';
import { useVoiceoverCopilotChat } from '@/hooks/use-voiceover-copilot-chat';
import { CopilotShell } from '@qeda/copilot-ui';
import { ttsClient } from '@/lib/tts';
import {
  DEFAULT_TTS_VOICE,
  type TtsAsset,
  type TtsCapabilities,
  type TtsProgress,
  type TtsVoice,
} from '@/lib/tts/types';
import type { StudioMediaAsset } from '@/lib/studio/types';
import { toast } from 'sonner';

export interface VoiceoverCopilotDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedTrackId?: string;
  projectId?: string;
  mediaAssets?: StudioMediaAsset[];
  onInsertToTimeline: (
    ttsAsset: TtsAsset,
    mediaAsset: StudioMediaAsset,
  ) => Promise<boolean>;
}

type ScriptStyle =
  'narrative' | 'instructional' | 'promotional' | 'conversational';

function assistantText(
  messages: Array<{ role: string; parts: unknown[] }>,
): string {
  const latest = [...messages]
    .reverse()
    .find((message) => message.role === 'assistant');
  if (!latest) return '';
  return latest.parts
    .filter((part): part is { type: 'text'; text: string } => {
      return (
        Boolean(part) &&
        typeof part === 'object' &&
        (part as { type?: unknown }).type === 'text' &&
        typeof (part as { text?: unknown }).text === 'string'
      );
    })
    .map((part) => part.text)
    .join('')
    .trim();
}

function formatDuration(durationMs: number | null): string {
  if (!durationMs || durationMs <= 0) return 'Duration unavailable';
  const seconds = Math.round(durationMs / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function VoiceoverCopilotDialog({
  open,
  onOpenChange,
  selectedTrackId,
  projectId,
  mediaAssets = [],
  onInsertToTimeline,
}: VoiceoverCopilotDialogProps) {
  const [script, setScript] = useState('');
  const [brief, setBrief] = useState('');
  const [scriptStyle, setScriptStyle] = useState<ScriptStyle>('narrative');
  const [targetDuration, setTargetDuration] = useState(20);
  const [label, setLabel] = useState('Voiceover');
  const [voices, setVoices] = useState<TtsVoice[]>([]);
  const [voiceId, setVoiceId] = useState(DEFAULT_TTS_VOICE.deepgram);
  const [speedValue, setSpeedValue] = useState(1);
  const [capabilities, setCapabilities] = useState<TtsCapabilities | null>(
    null,
  );
  const [assets, setAssets] = useState<TtsAsset[]>([]);
  const [activeAssetId, setActiveAssetId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isDrafting, setIsDrafting] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [insertingAssetId, setInsertingAssetId] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [progress, setProgress] = useState<TtsProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceCatalogError, setVoiceCatalogError] = useState<string | null>(
    null,
  );
  const pendingDraftRef = useRef(false);
  const activeRequestRef = useRef<string | null>(null);

  const trackNotes = useMemo(() => {
    if (!selectedTrackId) return '';
    return timelineStore.getTrackNotes(selectedTrackId) || '';
  }, [selectedTrackId]);

  const voiceoverChat = useVoiceoverCopilotChat({ projectId, trackNotes });
  const {
    messages,
    status,
    error: copilotError,
    sendMessage,
  } = voiceoverChat;

  const selectedVoice =
    voices.find((voice) => voice.id === voiceId) ?? voices[0];
  const activeAsset =
    assets.find((asset) => asset.id === activeAssetId) ?? assets[0];
  const wordCount = script.trim() ? script.trim().split(/\s+/).length : 0;
  const estimatedSeconds = Math.round(wordCount / 2.5);
  const speed = capabilities?.speed;

  const refreshHistory = useCallback(async () => {
    const page = await ttsClient.list({
      ...(projectId ? { projectId } : {}),
      origin: 'studio',
      limit: 50,
    });
    const voiceovers = page.assets.filter(
      (asset) => asset.originId === 'voiceover-copilot',
    );
    setAssets(voiceovers);
    setActiveAssetId((current) =>
      current && voiceovers.some((asset) => asset.id === current)
        ? current
        : (voiceovers[0]?.id ?? null),
    );
  }, [projectId]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setIsLoading(true);
    setVoiceCatalogError(null);
    setError(null);

    void Promise.all([
      ttsClient.voices({ provider: 'deepgram' }),
      ttsClient.capabilities(),
    ])
      .then(([voiceResult, capabilityResult]) => {
        if (cancelled) return;
        if (voiceResult.ok) {
          setVoices(voiceResult.value.voices);
          setVoiceId((current) =>
            voiceResult.value.voices.some((voice) => voice.id === current)
              ? current
              : (voiceResult.value.voices.find(
                  (voice) => voice.id === DEFAULT_TTS_VOICE.deepgram,
                )?.id ??
                voiceResult.value.voices[0]?.id ??
                current),
          );
        } else {
          setVoiceCatalogError(voiceResult.error);
        }
        if (capabilityResult.ok) {
          setCapabilities(
            capabilityResult.value.find(
              (entry) => entry.provider === 'deepgram',
            ) ?? null,
          );
        }
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setVoiceCatalogError(
            cause instanceof Error ? cause.message : 'Could not load voices.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    void refreshHistory().catch((cause: unknown) => {
      if (!cancelled) {
        setError(
          cause instanceof Error
            ? cause.message
            : 'Could not load voiceover history.',
        );
      }
    });

    return () => {
      cancelled = true;
    };
  }, [open, refreshHistory]);

  useEffect(
    () =>
      ttsClient.onProgress((next) => {
        if (next.requestId === activeRequestRef.current) setProgress(next);
      }),
    [],
  );

  useEffect(() => {
    if (!pendingDraftRef.current) return;
    if (status === 'error') {
      pendingDraftRef.current = false;
      setIsDrafting(false);
      return;
    }
    if (status !== 'ready') return;
    const nextScript = assistantText(messages);
    if (nextScript) {
      setScript(nextScript);
    }
    pendingDraftRef.current = false;
    setIsDrafting(false);
  }, [messages, status]);

  const handleDraftScript = () => {
    if (!brief.trim() || status === 'streaming') return;
    setError(null);
    setIsDrafting(true);
    pendingDraftRef.current = true;
    const notesContext = trackNotes ? `\nTrack notes:\n${trackNotes}` : '';
    sendMessage(
      `Write a ${scriptStyle} voiceover script for this brief. Target about ${targetDuration} seconds. Return only the spoken script, with no heading or commentary. Do not generate audio.\n\nBrief: ${brief.trim()}${notesContext}`,
    );
  };

  const handleGenerateVoiceover = async () => {
    const text = script.trim();
    if (!text || isGenerating) return;

    const nextRequestId = crypto.randomUUID();
    activeRequestRef.current = nextRequestId;
    setRequestId(nextRequestId);
    setProgress(null);
    setError(null);
    setIsGenerating(true);
    try {
      const result = await ttsClient.generate({
        requestId: nextRequestId,
        provider: 'deepgram',
        voiceId: selectedVoice?.id ?? voiceId,
        text,
        speed: speed
          ? Math.min(speed.max, Math.max(speed.min, speedValue))
          : speedValue,
        label: label.trim() || 'Voiceover',
        projectId: projectId ?? null,
        origin: 'studio',
        originId: 'voiceover-copilot',
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setAssets((current) => [
        result.value,
        ...current.filter((asset) => asset.id !== result.value.id),
      ]);
      setActiveAssetId(result.value.id);
      toast.success('Voiceover generated');
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Voiceover generation failed.',
      );
    } finally {
      activeRequestRef.current = null;
      setRequestId(null);
      setProgress(null);
      setIsGenerating(false);
    }
  };

  const handleCancelGeneration = async () => {
    if (!requestId) return;
    try {
      await ttsClient.cancel(requestId);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Could not cancel generation.',
      );
    }
  };

  const handleInsert = async (asset: TtsAsset) => {
    setInsertingAssetId(asset.id);
    setError(null);
    try {
      const mediaAssetId = `tts-${asset.id}`;
      const mediaAsset =
        mediaAssets.find((candidate) => candidate.id === mediaAssetId) ??
        (await window.electron.ipc.invoke<StudioMediaAsset>(
          'studio:import-tts-asset',
          { assetId: asset.id, projectId: projectId ?? null },
        ));
      const inserted = await onInsertToTimeline(asset, mediaAsset);
      if (inserted) toast.success('Voiceover added to the timeline');
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not add voiceover to the timeline.',
      );
    } finally {
      setInsertingAssetId(null);
    }
  };

  const handleExport = async (asset: TtsAsset) => {
    try {
      const result = await ttsClient.exportAsset({
        id: asset.id,
        filename: asset.label ?? undefined,
      });
      if (result.saved) toast.success('Voiceover saved');
      else if (result.error) setError(result.error);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : 'Could not save voiceover.',
      );
    }
  };

  const progressPercent = progress?.charsTotal
    ? Math.min(
        100,
        Math.round(((progress.charsDone ?? 0) / progress.charsTotal) * 100),
      )
    : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[88vh] max-h-[52rem] w-[min(96vw,72rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-6xl">
        <DialogHeader className="shrink-0 border-b border-border/50 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Mic2Icon className="size-4" />
            </div>
            <div>
              <DialogTitle>Voiceover Studio</DialogTitle>
              <DialogDescription className="mt-1">
                Shape the script, choose a voice, and generate speech for this
                project.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(14rem,18rem)] md:grid-cols-[minmax(0,1fr)_20rem] md:grid-rows-1">
          <section className="flex min-h-0 flex-col border-b border-border/50 md:border-b-0 md:border-r">
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5 md:p-6">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
                <div className="space-y-1.5">
                  <label
                    htmlFor="voiceover-brief"
                    className="text-xs font-medium text-foreground"
                  >
                    What should the voiceover say?
                  </label>
                  <Textarea
                    id="voiceover-brief"
                    value={brief}
                    onChange={(event) => setBrief(event.target.value)}
                    placeholder="Describe the message, audience, and delivery…"
                    className="min-h-20 resize-y text-sm"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Script style
                  </label>
                  <Select
                    value={scriptStyle}
                    onValueChange={(value) =>
                      setScriptStyle(value as ScriptStyle)
                    }
                  >
                    <SelectTrigger aria-label="Script style">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="narrative">Narrative</SelectItem>
                      <SelectItem value="instructional">
                        Instructional
                      </SelectItem>
                      <SelectItem value="promotional">Promotional</SelectItem>
                      <SelectItem value="conversational">
                        Conversational
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <label
                    htmlFor="voiceover-duration"
                    className="block pt-1 text-xs text-muted-foreground"
                  >
                    Target length · {targetDuration}s
                  </label>
                  <input
                    id="voiceover-duration"
                    type="range"
                    min={5}
                    max={60}
                    step={5}
                    value={targetDuration}
                    onChange={(event) =>
                      setTargetDuration(Number(event.target.value))
                    }
                    className="w-full accent-primary"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
                  <SparklesIcon className="size-3.5 shrink-0 text-primary" />
                  {trackNotes
                    ? 'Selected track notes will guide the draft'
                    : 'AI can draft a script from your brief'}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="shrink-0 gap-1.5"
                  disabled={
                    !brief.trim() || isDrafting || status === 'streaming'
                  }
                  onClick={handleDraftScript}
                >
                  {isDrafting || status === 'streaming' ? (
                    <Loader2Icon className="size-3.5 animate-spin" />
                  ) : (
                    <SparklesIcon className="size-3.5" />
                  )}
                  Draft with AI
                </Button>
              </div>

              {copilotError && (
                <p role="alert" className="text-xs text-destructive">
                  {copilotError.message}
                </p>
              )}

              <div className="min-h-40 overflow-hidden rounded-lg border border-border/50">
                <CopilotShell
                  containerType="panel"
                  title="Voiceover Copilot"
                  description="Draft or revise the spoken script. The editor below stays the source of truth for TTS."
                  placeholder="Ask the voiceover copilot to revise the script…"
                  hookState={voiceoverChat}
                />
              </div>

              <div className="flex min-h-0 flex-1 flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="voiceover-script"
                    className="text-xs font-medium text-foreground"
                  >
                    Script
                  </label>
                  <Input
                    aria-label="Voiceover name"
                    value={label}
                    onChange={(event) => setLabel(event.target.value)}
                    className="h-7 max-w-52 text-xs"
                  />
                </div>
                <Textarea
                  id="voiceover-script"
                  value={script}
                  onChange={(event) => setScript(event.target.value)}
                  placeholder="Your editable voiceover script will appear here…"
                  className="min-h-48 flex-1 resize-y border-border/50 bg-background/50 p-4 text-base leading-7 focus-visible:ring-primary/30"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>
                    {wordCount} words · {script.length} characters
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock3Icon className="size-3" />
                    {estimatedSeconds}s estimated read
                  </span>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border/50 px-5 py-4 md:px-6">
              <div className="min-w-0 flex-1">
                {error && (
                  <p role="alert" className="truncate text-xs text-destructive">
                    {error}
                  </p>
                )}
                {isGenerating && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2Icon className="size-3.5 animate-spin" />
                      {progress?.phase === 'chunk'
                        ? 'Synthesizing speech'
                        : 'Preparing voiceover'}
                      {progressPercent > 0 && <span>{progressPercent}%</span>}
                    </div>
                    <div className="h-1 overflow-hidden rounded bg-secondary">
                      <div
                        className="h-full bg-primary transition-[width]"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>
              {isGenerating ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleCancelGeneration()}
                >
                  Cancel generation
                </Button>
              ) : (
                <Button
                  type="button"
                  className="gap-2"
                  disabled={!script.trim() || isLoading}
                  onClick={() => void handleGenerateVoiceover()}
                >
                  <AudioLinesIcon className="size-4" />
                  Generate voiceover
                </Button>
              )}
            </div>
          </section>

          <aside className="flex min-h-0 flex-col overflow-hidden bg-secondary/10">
            <div className="shrink-0 space-y-4 border-b border-border/50 p-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold">Voice</h3>
                  <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                    Deepgram Aura
                  </span>
                </div>
                <Select
                  value={selectedVoice?.id ?? voiceId}
                  onValueChange={setVoiceId}
                  disabled={isLoading || voices.length === 0}
                >
                  <SelectTrigger aria-label="Voice">
                    <SelectValue
                      placeholder={
                        isLoading ? 'Loading voices…' : 'Choose a voice'
                      }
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
                {selectedVoice && (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {[
                      selectedVoice.accent,
                      selectedVoice.gender,
                      selectedVoice.age,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                {voiceCatalogError && (
                  <p role="alert" className="text-xs text-destructive">
                    {voiceCatalogError}
                  </p>
                )}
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
                    <Volume2Icon className="size-3.5" /> Voice sample
                    unavailable
                  </div>
                )}
              </div>

              {speed && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="voiceover-speed" className="font-medium">
                      Speaking speed
                    </label>
                    <span className="text-muted-foreground">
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
                    onChange={(event) =>
                      setSpeedValue(Number(event.target.value))
                    }
                    className="w-full accent-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Normal speed
                  </p>
                </div>
              )}
            </div>

            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-5 py-3">
                <h3 className="text-xs font-semibold">Recent voiceovers</h3>
                <span className="text-[10px] text-muted-foreground">
                  {assets.length}
                </span>
              </div>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                {assets.length === 0 ? (
                  <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 px-4 text-center text-muted-foreground">
                    <AudioLinesIcon className="size-6 opacity-60" />
                    <p className="text-xs">
                      Generated takes for this project will appear here.
                    </p>
                  </div>
                ) : (
                  assets.map((asset) => (
                    <article
                      key={asset.id}
                      className={`space-y-2 rounded-lg border p-3 ${asset.id === activeAsset?.id ? 'border-primary/50 bg-primary/5' : 'border-border/50 bg-card/40'}`}
                    >
                      <button
                        type="button"
                        className="block w-full truncate text-left text-xs font-medium hover:text-primary"
                        onClick={() => setActiveAssetId(asset.id)}
                      >
                        {asset.label || 'Voiceover'}
                      </button>
                      <p className="line-clamp-3 text-[11px] leading-relaxed text-muted-foreground">
                        {asset.text}
                      </p>
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span>{asset.voiceName || asset.voiceId}</span>
                        <span>{formatDuration(asset.durationMs)}</span>
                      </div>
                      <audio
                        aria-label={`Preview ${asset.label || 'voiceover'}`}
                        controls
                        preload="none"
                        src={asset.url}
                        className="h-9 w-full"
                      />
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 flex-1 gap-1.5 text-[11px]"
                          onClick={() => void handleInsert(asset)}
                          disabled={insertingAssetId === asset.id}
                        >
                          {insertingAssetId === asset.id ? (
                            <Loader2Icon className="size-3 animate-spin" />
                          ) : (
                            <PlusIcon className="size-3" />
                          )}
                          Add to timeline
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          className="size-7"
                          aria-label="Save voiceover file"
                          title="Save voiceover file"
                          onClick={() => void handleExport(asset)}
                        >
                          <DownloadIcon className="size-3.5" />
                        </Button>
                      </div>
                    </article>
                  ))
                )}
              </div>
            </div>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}
