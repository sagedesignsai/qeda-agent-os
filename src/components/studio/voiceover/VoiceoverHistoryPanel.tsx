/**
 * components/studio/voiceover/VoiceoverHistoryPanel.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The right-hand take history. Takes are real persisted TTS assets grouped into
 * generation batches; favourites are locally persisted; each row decodes its own
 * audio for the waveform and plays through the studio's single transport.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLinesIcon,
  DownloadIcon,
  Loader2Icon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  StarIcon,
} from 'lucide-react';
import { cn } from 'cn';
import { Button } from '@/components/ui/button';
import { useAudioPeaks } from '@/hooks/use-audio-peaks';
import type { TtsAsset } from '@/lib/tts/types';
import {
  favoriteVoiceoverAssets,
  groupVoiceoverAssets,
  voiceoverAssetLabel,
} from '@/lib/studio/voiceover/history';
import { formatClock, formatRelativeTime } from '@/lib/studio/voiceover/script';
import { VoiceoverWaveform } from './VoiceoverWaveform';

type HistoryTab = 'history' | 'favorites';

export interface VoiceoverHistoryPanelProps {
  assets: TtsAsset[];
  favoriteIds: ReadonlySet<string>;
  activeAssetId: string | null;
  currentMs: number;
  durationMs: number;
  isPlaying: boolean;
  loading: boolean;
  error: string | null;
  insertingAssetId: string | null;
  onToggleFavorite: (assetId: string) => void;
  onToggleAsset: (asset: TtsAsset) => void;
  onSeekActive: (ratio: number) => void;
  onInsertAsset: (asset: TtsAsset) => void;
  onExportAsset: (asset: TtsAsset) => void;
}

export function VoiceoverHistoryPanel({
  assets,
  favoriteIds,
  activeAssetId,
  currentMs,
  durationMs,
  isPlaying,
  loading,
  error,
  insertingAssetId,
  onToggleFavorite,
  onToggleAsset,
  onSeekActive,
  onInsertAsset,
  onExportAsset,
}: VoiceoverHistoryPanelProps) {
  const [tab, setTab] = useState<HistoryTab>('history');
  const groups = useMemo(() => groupVoiceoverAssets(assets), [assets]);
  const favorites = useMemo(
    () => favoriteVoiceoverAssets(assets, favoriteIds),
    [assets, favoriteIds],
  );

  return (
    <aside className="flex min-h-0 flex-col border-t border-border/50 bg-card/25 lg:border-t-0 lg:border-l">
      <div
        role="tablist"
        aria-label="Voiceover takes"
        className="flex shrink-0 items-center gap-6 border-b border-border/50 px-5"
      >
        <TabButton
          active={tab === 'history'}
          onClick={() => setTab('history')}
          label="History"
          count={assets.length}
        />
        <TabButton
          active={tab === 'favorites'}
          onClick={() => setTab('favorites')}
          label="Favorites"
          count={favorites.length}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        {error ? (
          <p
            role="alert"
            className="mb-3 rounded-md bg-destructive/10 p-2 text-xs text-destructive"
          >
            {error}
          </p>
        ) : null}

        {tab === 'history' ? (
          loading && assets.length === 0 ? (
            <HistorySkeleton />
          ) : groups.length === 0 ? (
            <EmptyHistory />
          ) : (
            <div className="space-y-6">
              {groups.map((group) => (
                <section key={group.id} aria-label={group.label}>
                  <div className="px-1">
                    <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground/70">
                      {formatRelativeTime(group.createdAt)}
                    </p>
                    <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-muted-foreground">
                      {group.text}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground/60">
                      {voiceoverAssetLabel(
                        group.assets[group.assets.length - 1],
                      )}
                      {group.assets[group.assets.length - 1]?.voiceName
                        ? ` · ${group.assets[group.assets.length - 1].voiceName}`
                        : ''}
                    </p>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {group.assets.map((asset, index) => (
                      <TakeRow
                        key={asset.id}
                        asset={asset}
                        caption={`Variation ${index + 1}`}
                        isActive={asset.id === activeAssetId}
                        isPlaying={isPlaying}
                        currentMs={currentMs}
                        durationMs={durationMs}
                        favorite={favoriteIds.has(asset.id)}
                        inserting={insertingAssetId === asset.id}
                        onToggleFavorite={onToggleFavorite}
                        onToggleAsset={onToggleAsset}
                        onSeekActive={onSeekActive}
                        onInsert={onInsertAsset}
                        onExport={onExportAsset}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )
        ) : favorites.length === 0 ? (
          <EmptyFavorites />
        ) : (
          <div className="space-y-2">
            {favorites.map((asset) => (
              <TakeRow
                key={asset.id}
                asset={asset}
                caption={formatRelativeTime(asset.createdAt)}
                isActive={asset.id === activeAssetId}
                isPlaying={isPlaying}
                currentMs={currentMs}
                durationMs={durationMs}
                favorite
                inserting={insertingAssetId === asset.id}
                onToggleFavorite={onToggleFavorite}
                onToggleAsset={onToggleAsset}
                onSeekActive={onSeekActive}
                onInsert={onInsertAsset}
                onExport={onExportAsset}
              />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

function TabButton({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'relative flex h-11 items-center gap-1.5 text-xs font-medium transition-colors',
        active
          ? 'text-foreground'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      {label}
      {count > 0 ? (
        <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
          {count}
        </span>
      ) : null}
      {active ? (
        <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-primary" />
      ) : null}
    </button>
  );
}

interface TakeRowProps {
  asset: TtsAsset;
  caption: string;
  isActive: boolean;
  isPlaying: boolean;
  currentMs: number;
  durationMs: number;
  favorite: boolean;
  inserting: boolean;
  onToggleFavorite: (assetId: string) => void;
  onToggleAsset: (asset: TtsAsset) => void;
  onSeekActive: (ratio: number) => void;
  onInsert: (asset: TtsAsset) => void;
  onExport: (asset: TtsAsset) => void;
}

function TakeRow({
  asset,
  caption,
  isActive,
  isPlaying,
  currentMs,
  durationMs,
  favorite,
  inserting,
  onToggleFavorite,
  onToggleAsset,
  onSeekActive,
  onInsert,
  onExport,
}: TakeRowProps) {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = rowRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '120px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const { peaks, loading } = useAudioPeaks(asset.url, visible || isActive);
  const progress =
    isActive && durationMs > 0
      ? Math.max(0, Math.min(1, currentMs / durationMs))
      : 0;

  return (
    <div
      ref={rowRef}
      className={cn(
        'group flex items-center gap-2.5 rounded-lg border px-2.5 py-2 transition-colors',
        isActive
          ? 'border-primary/40 bg-primary/10'
          : 'border-transparent hover:border-border/50 hover:bg-secondary/30',
      )}
    >
      <button
        type="button"
        onClick={() => onToggleAsset(asset)}
        aria-label={
          isActive && isPlaying
            ? `Pause ${voiceoverAssetLabel(asset)}`
            : `Play ${voiceoverAssetLabel(asset)}`
        }
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-transform hover:scale-105 active:scale-95"
      >
        {isActive && isPlaying ? (
          <PauseIcon className="size-3.5 fill-current" />
        ) : (
          <PlayIcon className="size-3.5 translate-x-px fill-current" />
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[10px] font-medium uppercase tracking-[0.1em] text-muted-foreground/80">
            {caption}
          </span>
          <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground/70">
            {asset.durationMs ? formatClock(asset.durationMs) : '—'}
          </span>
        </div>
        <VoiceoverWaveform
          peaks={peaks}
          loading={loading}
          progress={progress}
          variant="row"
          height={26}
          className="mt-0.5"
          ariaLabel={`${voiceoverAssetLabel(asset)} waveform`}
          onSeek={(ratio) => {
            if (isActive) onSeekActive(ratio);
            else onToggleAsset(asset);
          }}
        />
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(
            'size-7 text-muted-foreground hover:text-foreground',
            favorite && 'text-amber-300 hover:text-amber-200',
          )}
          aria-label={favorite ? 'Remove from favorites' : 'Add to favorites'}
          aria-pressed={favorite}
          title={favorite ? 'Remove from favorites' : 'Add to favorites'}
          onClick={() => onToggleFavorite(asset.id)}
        >
          <StarIcon className={cn('size-3.5', favorite && 'fill-current')} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground hover:text-foreground"
          aria-label="Add take to timeline"
          title="Add to timeline"
          disabled={inserting}
          onClick={() => onInsert(asset)}
        >
          {inserting ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : (
            <PlusIcon className="size-3.5" />
          )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground hover:text-foreground"
          aria-label="Download take"
          title="Download take"
          onClick={() => onExport(asset)}
        >
          <DownloadIcon className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}

function EmptyHistory() {
  return (
    <div className="flex h-full min-h-64 flex-col items-center justify-center gap-2 px-6 text-center">
      <AudioLinesIcon className="size-7 text-muted-foreground/50" />
      <p className="text-xs font-medium text-foreground">No takes yet</p>
      <p className="max-w-52 text-[11px] leading-relaxed text-muted-foreground">
        Generate your script and every take will appear here, with a real
        waveform you can scrub.
      </p>
    </div>
  );
}

function EmptyFavorites() {
  return (
    <div className="flex h-full min-h-64 flex-col items-center justify-center gap-2 px-6 text-center">
      <StarIcon className="size-7 text-muted-foreground/50" />
      <p className="text-xs font-medium text-foreground">No favorites yet</p>
      <p className="max-w-52 text-[11px] leading-relaxed text-muted-foreground">
        Star a take to keep it pinned here. Favorites persist with this project.
      </p>
    </div>
  );
}

function HistorySkeleton() {
  return (
    <div className="animate-pulse space-y-5" aria-label="Loading history">
      {[0, 1].map((group) => (
        <div key={group} className="space-y-2">
          <div className="h-2.5 w-20 rounded bg-secondary" />
          <div className="h-2 w-full rounded bg-secondary/70" />
          <div className="h-2 w-4/5 rounded bg-secondary/60" />
          <div className="h-12 rounded-lg bg-secondary/40" />
        </div>
      ))}
    </div>
  );
}
