/**
 * Showcase Studio voiceover writer and speech generator.
 *
 * The dialog is a compact studio in its own right: a large editable script with
 * section-aware dimming, a real take history with decoded waveforms, and one
 * transport that drives the script playhead and the section timeline. TTS
 * generation, drafting, favourites, export and timeline insertion are all wired
 * to the existing persistence and IPC surfaces.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioLinesIcon, Clock3Icon, Mic2Icon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { timelineStore } from '@/hooks/use-timeline-store';
import { useVoiceoverCopilotChat } from '@/hooks/use-voiceover-copilot-chat';
import { useVoiceoverTransport } from '@/hooks/use-voiceover-transport';
import { ttsClient } from '@/lib/tts';
import {
  DEFAULT_TTS_VOICE,
  type TtsAsset,
  type TtsCapabilities,
  type TtsProgress,
  type TtsVoice,
} from '@/lib/tts/types';
import type { StudioMediaAsset } from '@/lib/studio/types';
import {
  readFavoriteVoiceoverIds,
  writeFavoriteVoiceoverIds,
} from '@/lib/studio/voiceover/history';
import {
  analyseVoiceoverScript,
  formatSecondsLabel,
  timeVoiceoverSections,
  voiceoverSectionAtTime,
} from '@/lib/studio/voiceover/script';
import { toast } from 'sonner';
import { VoiceoverDraftPopover } from './VoiceoverDraftPopover';
import type { VoiceoverScriptStyle } from './VoiceoverDraftPopover';
import { VoiceoverGenerateBar } from './VoiceoverGenerateBar';
import { VoiceoverHistoryPanel } from './VoiceoverHistoryPanel';
import { VoiceoverScriptStage } from './VoiceoverScriptStage';
import { VoiceoverTransportBar } from './VoiceoverTransportBar';
import { VoiceoverVoicePopover } from './VoiceoverVoicePopover';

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

interface AssistantMessageLike {
  id?: string;
  role: string;
  parts?: unknown[];
}

function latestAssistantMessage(
  messages: AssistantMessageLike[],
): AssistantMessageLike | null {
  return (
    [...messages].reverse().find((message) => message.role === 'assistant') ??
    null
  );
}

function assistantText(messages: AssistantMessageLike[]): string {
  const latest = latestAssistantMessage(messages);
  if (!latest) return '';
  return (latest.parts ?? [])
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
  const [scriptStyle, setScriptStyle] =
    useState<VoiceoverScriptStyle>('narrative');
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
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() =>
    readFavoriteVoiceoverIds(projectId),
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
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
  const draftBaselineRef = useRef<string | null>(null);
  const activeRequestRef = useRef<string | null>(null);
  const autoplayAssetRef = useRef<string | null>(null);
  const transport = useVoiceoverTransport();

  const trackNotes = useMemo(() => {
    if (!selectedTrackId) return '';
    return timelineStore.getTrackNotes(selectedTrackId) || '';
  }, [selectedTrackId]);

  const {
    messages,
    status,
    error: copilotError,
    sendMessage,
  } = useVoiceoverCopilotChat({ projectId, trackNotes });

  const selectedVoice =
    voices.find((voice) => voice.id === voiceId) ?? voices[0];
  const activeAsset =
    assets.find((asset) => asset.id === activeAssetId) ?? assets[0];
  const speed = capabilities?.speed;

  const analysis = useMemo(() => analyseVoiceoverScript(script), [script]);
  const timedSections = useMemo(
    () =>
      timeVoiceoverSections(
        analysis.sections,
        transport.durationMs || activeAsset?.durationMs || 0,
        analysis.estimatedDurationMs,
      ),
    [
      analysis.sections,
      analysis.estimatedDurationMs,
      transport.durationMs,
      activeAsset?.durationMs,
    ],
  );
  const activeSectionIndex = useMemo(
    () =>
      activeAsset
        ? voiceoverSectionAtTime(timedSections, transport.currentMs)
        : -1,
    [timedSections, transport.currentMs, activeAsset],
  );

  const refreshHistory = useCallback(async () => {
    setIsHistoryLoading(true);
    setHistoryError(null);
    try {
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
    } catch (cause) {
      setHistoryError(
        cause instanceof Error
          ? cause.message
          : 'Could not load voiceover history.',
      );
    } finally {
      setIsHistoryLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setFavoriteIds(readFavoriteVoiceoverIds(projectId));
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

    void refreshHistory();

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
    if (!open) {
      transport.pause();
      pendingDraftRef.current = false;
      setIsDrafting(false);
    }
  }, [open, transport.pause]);

  useEffect(() => {
    const shouldAutoplay = activeAsset
      ? autoplayAssetRef.current === activeAsset.id
      : false;
    autoplayAssetRef.current = null;
    transport.load(activeAsset ?? null, { autoplay: shouldAutoplay });
  }, [activeAsset?.id, activeAsset?.url, transport.load]);

  useEffect(() => {
    if (!pendingDraftRef.current) return;
    if (status === 'error') {
      pendingDraftRef.current = false;
      setIsDrafting(false);
      return;
    }
    if (status !== 'ready') return;
    const latest = latestAssistantMessage(messages);
    // Ignore the previous answer: only a new assistant turn is the draft for
    // this brief. Without this, a fast send could apply the prior script.
    if (!latest || latest.id === draftBaselineRef.current) return;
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
    draftBaselineRef.current = latestAssistantMessage(messages)?.id ?? null;
    const notesContext = trackNotes ? `\nTrack notes:\n${trackNotes}` : '';
    sendMessage(
      `Write a ${scriptStyle} voiceover script for this brief. Target about ${targetDuration} seconds. Return only the spoken script, with no heading or commentary. You may use whole-line section tags such as [Intro] or [Verse 1] to organise it. Do not generate audio.\n\nBrief: ${brief.trim()}${notesContext}`,
    );
  };

  const handleGenerateVoiceover = async () => {
    const text = analysis.plainText.trim();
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

  const handleToggleFavorite = useCallback(
    (assetId: string) => {
      setFavoriteIds((current) => {
        const next = new Set(current);
        if (next.has(assetId)) next.delete(assetId);
        else next.add(assetId);
        writeFavoriteVoiceoverIds(projectId, next);
        return next;
      });
    },
    [projectId],
  );

  const handlePlayAsset = useCallback(
    (asset: TtsAsset) => {
      if (activeAsset?.id === asset.id) {
        transport.toggle();
        return;
      }
      autoplayAssetRef.current = asset.id;
      setActiveAssetId(asset.id);
    },
    [activeAsset?.id, transport.toggle],
  );

  const progressPercent = progress?.charsTotal
    ? Math.min(
        100,
        Math.round(((progress.charsDone ?? 0) / progress.charsTotal) * 100),
      )
    : 0;
  const markerCount = analysis.sections.filter((section) => section.tag).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[94vh] max-h-[70rem] w-[min(96vw,90rem)] max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden rounded-xl border border-border/50 bg-popover p-0 shadow-2xl sm:max-w-[90rem]"
      >
        <DialogHeader className="shrink-0 flex-row items-center gap-3 border-b border-border/50 px-5 py-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Mic2Icon className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-sm font-semibold tracking-tight">
              Voiceover Studio
            </DialogTitle>
            <DialogDescription className="mt-0.5 truncate text-[11px]">
              Shape the script, generate real speech, and build the section
              timeline for this project.
            </DialogDescription>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-border/50 bg-card/40 px-2.5 py-1 text-[10px] font-medium text-muted-foreground md:flex">
              <AudioLinesIcon className="size-3 text-primary" />
              {assets.length} take{assets.length === 1 ? '' : 's'}
            </span>
            <VoiceoverVoicePopover
              voices={voices}
              selectedVoice={selectedVoice}
              voiceId={voiceId}
              onVoiceIdChange={setVoiceId}
              isLoading={isLoading}
              error={voiceCatalogError}
              speed={speed}
              speedValue={speedValue}
              onSpeedChange={setSpeedValue}
            />
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 text-muted-foreground hover:text-foreground"
                aria-label="Close Voiceover Studio"
              >
                <XIcon className="size-4" />
              </Button>
            </DialogClose>
          </div>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_17rem] lg:grid-cols-[minmax(0,1fr)_23rem] lg:grid-rows-1">
          <section className="flex min-h-0 min-w-0 flex-col bg-background/20">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/50 px-5 py-2.5 md:px-6">
              <div className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
                <span className="font-medium uppercase tracking-[0.14em] text-foreground/80">
                  Script
                </span>
                <span className="h-3 w-px bg-border/70" />
                <span>{analysis.wordCount} words</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock3Icon className="size-3" />
                  {formatSecondsLabel(analysis.estimatedDurationMs)} read
                </span>
                {markerCount > 0 ? (
                  <>
                    <span>·</span>
                    <span title="Section tags are not spoken">
                      {markerCount} section{markerCount === 1 ? '' : 's'}
                    </span>
                  </>
                ) : null}
              </div>
              <VoiceoverDraftPopover
                brief={brief}
                onBriefChange={setBrief}
                scriptStyle={scriptStyle}
                onScriptStyleChange={setScriptStyle}
                targetDuration={targetDuration}
                onTargetDurationChange={setTargetDuration}
                onDraft={handleDraftScript}
                drafting={isDrafting || status === 'streaming'}
                disabled={isDrafting || status === 'streaming'}
                trackContext={
                  trackNotes
                    ? 'The selected track notes are included as context.'
                    : ''
                }
                error={copilotError?.message ?? null}
              />
            </div>

            {copilotError && !isDrafting ? (
              <p
                role="alert"
                className="shrink-0 border-b border-destructive/20 bg-destructive/10 px-5 py-1.5 text-[11px] text-destructive md:px-6"
              >
                {copilotError.message}
              </p>
            ) : null}

            <VoiceoverScriptStage
              script={script}
              analysis={analysis}
              activeSectionIndex={activeSectionIndex}
              onScriptChange={setScript}
            />

            <VoiceoverGenerateBar
              label={label}
              onLabelChange={setLabel}
              canGenerate={Boolean(analysis.plainText.trim())}
              isGenerating={isGenerating}
              isBusy={isLoading}
              progressPercent={progressPercent}
              progressPhase={progress?.phase ?? null}
              error={error}
              onGenerate={() => void handleGenerateVoiceover()}
              onCancel={() => void handleCancelGeneration()}
            />
          </section>

          <VoiceoverHistoryPanel
            assets={assets}
            favoriteIds={favoriteIds}
            activeAssetId={activeAsset?.id ?? null}
            currentMs={transport.currentMs}
            durationMs={transport.durationMs}
            isPlaying={transport.isPlaying}
            loading={isHistoryLoading}
            error={historyError}
            insertingAssetId={insertingAssetId}
            onToggleFavorite={handleToggleFavorite}
            onToggleAsset={handlePlayAsset}
            onSeekActive={transport.seekRatio}
            onInsertAsset={(asset) => void handleInsert(asset)}
            onExportAsset={(asset) => void handleExport(asset)}
          />
        </div>

        <VoiceoverTransportBar
          asset={activeAsset ?? null}
          sections={timedSections}
          currentMs={transport.currentMs}
          durationMs={transport.durationMs}
          isPlaying={transport.isPlaying}
          isLoading={transport.isLoading}
          volume={transport.volume}
          muted={transport.muted}
          favorite={Boolean(activeAsset && favoriteIds.has(activeAsset.id))}
          inserting={Boolean(
            activeAsset && insertingAssetId === activeAsset.id,
          )}
          error={transport.error}
          onTogglePlay={transport.toggle}
          onSeekRatio={transport.seekRatio}
          onVolumeChange={transport.setVolume}
          onToggleMute={transport.toggleMuted}
          onToggleFavorite={() => {
            if (activeAsset) handleToggleFavorite(activeAsset.id);
          }}
          onExport={() => {
            if (activeAsset) void handleExport(activeAsset);
          }}
          onInsert={() => {
            if (activeAsset) void handleInsert(activeAsset);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
