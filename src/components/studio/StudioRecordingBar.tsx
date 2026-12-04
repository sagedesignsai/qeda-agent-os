/**
 * components/studio/StudioRecordingBar.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Floating recording indicator pill displayed during an active showcase take.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { CameraIcon, MonitorIcon, SquareIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface StudioRecordingBarProps {
  seconds: number;
  /** Manual takes use MediaRecorder; agent takes are captured by ffmpeg in main. */
  mode?: 'manual' | 'agent';
  /** What the agent is recording, e.g. "Qeda Builder". */
  sourceName?: string;
  /** Project that will own the capture's files. */
  projectName?: string;
  cameraActive?: boolean;
  /** Whether the frame is the whole screen, a single window, or a region. */
  captureKind?: 'display' | 'window' | 'region';
  highlightCount?: number;
  onStop: () => void;
}

const CAPTURE_KIND_LABEL = {
  display: 'Screen',
  window: 'Window',
  region: 'Region',
} as const;

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

export function StudioRecordingBar({
  seconds,
  mode = 'manual',
  sourceName,
  projectName,
  cameraActive = false,
  captureKind = 'display',
  highlightCount,
  onStop,
}: StudioRecordingBarProps) {
  return (
    <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 animate-in slide-in-from-top-4 duration-300">
      <div className="flex items-center gap-3 bg-card/95 backdrop-blur-xl border border-rose-500/40 px-4 py-2 rounded-full shadow-[0_10px_35px_-5px_rgba(244,63,94,0.35)] select-none">
        {/* Pulsing Red Dot */}
        <div className="flex items-center gap-2">
          <span className="relative flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500" />
          </span>
          <span className="text-xs font-mono font-bold tracking-wider text-rose-300">
            REC
          </span>
        </div>

        {/* Live Timer */}
        <span className="font-mono text-xs font-medium text-foreground min-w-[42px]">
          {formatTimer(seconds)}
        </span>

        {mode === 'agent' && (
          <>
            <div className="w-[1px] h-4 bg-border/60" />
            <span
              className="max-w-[220px] truncate text-[10px] font-medium text-muted-foreground"
              title={sourceName}
            >
              Agent · {CAPTURE_KIND_LABEL[captureKind]}
              {sourceName ? ` · ${sourceName}` : ''}
              {highlightCount
                ? ` · ${highlightCount} highlight${highlightCount === 1 ? '' : 's'}`
                : ''}
            </span>
          </>
        )}

        {mode === 'manual' && (
          <>
            <div className="w-[1px] h-4 bg-border/60" />
            <span className="flex max-w-[220px] items-center gap-1.5 truncate text-[10px] font-medium text-muted-foreground" title={sourceName}>
              <MonitorIcon className="size-3.5 shrink-0" />
              {sourceName || 'Screen capture'}
            </span>
            {cameraActive && (
              <span className="flex items-center gap-1 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-1 text-[10px] font-medium text-emerald-300">
                <CameraIcon className="size-3" /> Camera
              </span>
            )}
            {projectName && (
              <span
                className="max-w-[180px] truncate text-[10px] text-muted-foreground/70"
                title={`Recording saves to ${projectName}`}
              >
                Saving to {projectName}
              </span>
            )}
          </>
        )}

        <div className="w-[1px] h-4 bg-border/60" />

        {/* Finish Take Button */}
        <Button
          variant="destructive"
          size="sm"
          className="h-7 px-3 text-xs gap-1.5 rounded-full font-medium shadow-sm hover:scale-105 transition-transform"
          onClick={onStop}
        >
          <SquareIcon className="w-3 h-3 fill-current" />
          {mode === 'agent' ? 'Stop & Save' : 'Finish Take'}
        </Button>
      </div>
    </div>
  );
}
