/**
 * components/studio/StudioSourcePicker.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Floating capture toolbar for selecting a display or app window, enabling
 * camera/microphone capture, and starting a Showcase recording.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useEffect, useRef, useState } from 'react';
import {
  MonitorIcon,
  AppWindowIcon,
  MicIcon,
  MicOffIcon,
  CameraIcon,
  CircleIcon,
  Loader2Icon,
  PauseIcon,
  PlayIcon,
  SquareIcon,
  CheckIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { CaptureSource } from '@/hooks/use-studio';

interface StudioSourcePickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPreviewSource: (source: {
    sourceId: string;
    sourceName: string;
    cameraStream: MediaStream | null;
  }) => void | Promise<unknown>;
  onStartCapture: (source: {
    sourceId: string;
    sourceName: string;
    includeMic: boolean;
    includeCamera: boolean;
    cameraStream: MediaStream | null;
  }) => void;
  onStopCapture: () => void;
  onPauseCapture: () => void;
  onResumeCapture: () => void;
  onDeactivate: () => void | Promise<unknown>;
  isRecording: boolean;
  isPaused: boolean;
  captureFinalized: boolean;
  recordingSeconds: number;
  onListSources: () => Promise<CaptureSource[]>;
}

export function StudioSourcePicker({
  open,
  onOpenChange,
  onPreviewSource,
  onStartCapture,
  onStopCapture,
  onPauseCapture,
  onResumeCapture,
  onDeactivate,
  isRecording,
  isPaused,
  captureFinalized,
  recordingSeconds,
  onListSources,
}: StudioSourcePickerProps) {
  const [sources, setSources] = useState<CaptureSource[]>([]);
  const [loading, setLoading] = useState(false);
  const [includeMic, setIncludeMic] = useState(true);
  const [includeCamera, setIncludeCamera] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraStatus, setCameraStatus] = useState<'off' | 'loading' | 'ready' | 'error'>('off');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [activeTab, setActiveTab] = useState('screens');
  const [selectedSource, setSelectedSource] = useState<CaptureSource | null>(
    null,
  );
  const [countdown, setCountdown] = useState<number | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cameraRequestRef = useRef(0);
  const cameraTransferredRef = useRef(false);
  const previewPendingRef = useRef<Promise<unknown> | null>(null);

  const stopCameraPreview = () => {
    cameraRequestRef.current += 1;
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    cameraStreamRef.current = null;
    cameraTransferredRef.current = false;
    setCameraStream(null);
  };

  const requestCamera = async (deviceId?: string) => {
    const requestId = ++cameraRequestRef.current;
    setCameraStatus('loading');
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 60 },
        },
      });
      if (requestId !== cameraRequestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = stream;
      setCameraStream(stream);
      setCameraStatus('ready');
      const cameras = (await navigator.mediaDevices.enumerateDevices()).filter(
        (device) => device.kind === 'videoinput',
      );
      setCameraDevices(cameras);
      setSelectedCameraId(stream.getVideoTracks()[0]?.getSettings().deviceId ?? deviceId ?? '');
    } catch (error) {
      if (requestId !== cameraRequestRef.current) return;
      setCameraStatus('error');
      setCameraError(error instanceof Error ? error.message : 'Camera could not be opened.');
      setIncludeCamera(false);
    }
  };

  const handleCameraToggle = (checked: boolean) => {
    setIncludeCamera(checked);
    if (checked) {
      void requestCamera(selectedCameraId || undefined);
    } else {
      stopCameraPreview();
      setCameraStatus('off');
      setCameraError(null);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
      setCountdown(null);
      void (async () => {
        await previewPendingRef.current?.catch(() => {});
        await onDeactivate();
        if (!cameraTransferredRef.current) stopCameraPreview();
        setIncludeCamera(false);
        setCameraStatus('off');
        onOpenChange(false);
      })();
      return;
    } else {
      setIncludeCamera(false);
      setCameraStatus('off');
      setCameraError(null);
      setSelectedCameraId('');
      stopCameraPreview();
    }
    onOpenChange(nextOpen);
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    void (async () => {
      setSelectedSource(null);
      setCountdown(null);
      setLoading(true);

      try {
        const res = await onListSources();
        if (!cancelled) {
          setSources(res || []);
          if (res && res.length > 0) {
            setSelectedSource(res[0]);
            setActiveTab(res[0].id.startsWith('screen:') ? 'screens' : 'windows');
          }
        }
      } catch {
        if (!cancelled) {
          setSources([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, onListSources]);

  const screens = sources.filter((s) => s.id.startsWith('screen:'));
  const windows = sources.filter((s) => !s.id.startsWith('screen:'));

  useEffect(() => {
    if (!open || !selectedSource) return;
    const pending = Promise.resolve(onPreviewSource({
      sourceId: selectedSource.id,
      sourceName: selectedSource.name,
      cameraStream: includeCamera ? cameraStream : null,
    }));
    previewPendingRef.current = pending;
    void pending.then(() => {
      cameraTransferredRef.current = Boolean(includeCamera && cameraStream);
    }).finally(() => {
      if (previewPendingRef.current === pending) previewPendingRef.current = null;
    });
  }, [open, selectedSource, includeCamera, cameraStream, onPreviewSource]);

  useEffect(() => {
    const video = cameraVideoRef.current;
    if (!video) return;
    if (cameraStream) {
      video.srcObject = cameraStream;
      void video.play().catch(() => {});
    } else if (video.srcObject) {
      video.pause();
      video.srcObject = null;
    }
  }, [cameraStream, includeCamera, loading]);

  useEffect(() => () => {
    cameraRequestRef.current += 1;
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    if (!cameraTransferredRef.current) {
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    }
  }, []);

  const handleStartWithCountdown = () => {
    if (!selectedSource) return;

    setCountdown(3);
    countdownTimerRef.current = setInterval(() => {
      setCountdown((prev) => {
        if (prev === null || prev <= 1) {
          if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
          onStartCapture({
            sourceId: selectedSource.id,
            sourceName: selectedSource.name,
            includeMic,
            includeCamera,
            cameraStream: includeCamera ? cameraStreamRef.current : null,
          });
          return null;
        }
        return prev - 1;
      });
    }, 1000);
  };

  return (
    !open ? null : (
      <div className="fixed inset-x-0 bottom-5 z-[70] flex justify-center px-3 pointer-events-none">
        <div className="pointer-events-auto relative flex max-w-full flex-col items-stretch gap-2">
          {countdown !== null && (
            <div className="self-center rounded-full border border-rose-400/30 bg-background/95 px-4 py-2 text-sm font-medium text-foreground shadow-xl backdrop-blur-xl">
              Starting capture in <span className="font-mono text-rose-400">{countdown}</span>
            </div>
          )}
          {includeCamera && !captureFinalized && (
            <div className="absolute bottom-[calc(100%+12px)] right-14 w-52 overflow-hidden rounded-xl border border-white/15 bg-black shadow-2xl">
              <div className="relative aspect-video">
                {cameraStatus === 'ready' ? (
                  <video ref={cameraVideoRef} muted autoPlay playsInline className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-muted-foreground">
                    {cameraStatus === 'loading' ? <Loader2Icon className="size-5 animate-spin" /> : <CameraIcon className="size-5" />}
                  </div>
                )}
                <span className="absolute bottom-2 left-2 rounded bg-black/65 px-2 py-1 text-[10px] font-medium text-white">Camera preview</span>
              </div>
            </div>
          )}

          <div role="toolbar" aria-label="Recording setup" className="flex max-w-full items-center gap-1.5 overflow-x-auto rounded-2xl border border-white/15 bg-[#202329]/95 px-2 py-2 text-white shadow-[0_18px_60px_-20px_rgba(0,0,0,.8)] backdrop-blur-2xl">
            <button type="button" aria-label="Close recording setup" onClick={() => handleOpenChange(false)} className="mr-1 grid size-9 shrink-0 place-items-center rounded-full text-white/75 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
              <span className="text-lg leading-none">×</span>
            </button>
            <div className="flex shrink-0 items-center rounded-xl bg-black/25 p-1" aria-label="Capture type">
              <button type="button" disabled={isRecording || captureFinalized} onClick={() => { setActiveTab('screens'); setSelectedSource(screens[0] ?? null); }} className={`flex h-10 min-w-16 flex-col items-center justify-center rounded-lg px-2 text-[10px] transition disabled:opacity-40 ${activeTab === 'screens' ? 'bg-white/14 text-white' : 'text-white/60 hover:text-white'}`}>
                <MonitorIcon className="size-4" />Display
              </button>
              <button type="button" disabled={isRecording || captureFinalized} onClick={() => { setActiveTab('windows'); setSelectedSource(windows[0] ?? null); }} className={`flex h-10 min-w-16 flex-col items-center justify-center rounded-lg px-2 text-[10px] transition disabled:opacity-40 ${activeTab === 'windows' ? 'bg-white/14 text-white' : 'text-white/60 hover:text-white'}`}>
                <AppWindowIcon className="size-4" />Window
              </button>
            </div>
            <div className="flex min-w-44 max-w-56 flex-1 items-center border-l border-white/10 pl-2">
              {loading ? <Loader2Icon className="mr-2 size-4 animate-spin text-white/60" /> : null}
              <select aria-label="Capture source" value={selectedSource?.id ?? ''} onChange={(event) => setSelectedSource((activeTab === 'screens' ? screens : windows).find((source) => source.id === event.target.value) ?? null)} disabled={loading || isRecording || captureFinalized || (activeTab === 'screens' ? screens : windows).length === 0} className="h-9 w-full min-w-0 bg-transparent pr-2 text-xs text-white outline-none disabled:text-white/40">
                {(activeTab === 'screens' ? screens : windows).length === 0 ? <option value="">No sources available</option> : null}
                {(activeTab === 'screens' ? screens : windows).map((source) => <option key={source.id} value={source.id} className="bg-[#202329] text-white">{source.name}</option>)}
              </select>
            </div>
            <div className="mx-1 h-8 w-px shrink-0 bg-white/10" />
            <button type="button" disabled={isRecording || captureFinalized} aria-pressed={includeCamera} onClick={() => handleCameraToggle(!includeCamera)} className={`flex h-10 shrink-0 items-center gap-2 rounded-xl px-2.5 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-40 ${includeCamera ? 'bg-emerald-400/15 text-emerald-200' : 'text-white/65 hover:bg-white/8 hover:text-white'}`}>
              <CameraIcon className="size-4" />
              <span>{includeCamera ? 'Camera on' : 'No camera'}</span>
              {cameraStatus === 'loading' && <Loader2Icon className="size-3.5 animate-spin" />}
            </button>
            <button type="button" disabled={isRecording || captureFinalized} aria-pressed={includeMic} onClick={() => setIncludeMic((enabled) => !enabled)} className={`flex h-10 shrink-0 items-center gap-2 rounded-xl px-2.5 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-40 ${includeMic ? 'text-white/85 hover:bg-white/8' : 'text-white/50 hover:bg-white/8 hover:text-white'}`}>
              {includeMic ? <MicIcon className="size-4" /> : <MicOffIcon className="size-4" />}
              {includeMic ? 'Microphone' : 'No microphone'}
            </button>
            {includeCamera && cameraDevices.length > 1 && (
              <select aria-label="Camera device" disabled={isRecording || captureFinalized} value={selectedCameraId} onChange={(event) => { setSelectedCameraId(event.target.value); void requestCamera(event.target.value); }} className="h-9 max-w-36 shrink-0 rounded-lg border border-white/10 bg-black/20 px-2 text-[11px] text-white outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-40">
                {cameraDevices.map((device, index) => <option key={device.deviceId} value={device.deviceId} className="bg-[#202329]">{device.label || `Camera ${index + 1}`}</option>)}
              </select>
            )}
            {cameraError && <span role="status" className="max-w-40 shrink-0 text-[10px] text-rose-300">Camera unavailable</span>}
            {isRecording ? (
              <>
                <span className="flex shrink-0 items-center gap-2 px-2 font-mono text-xs tabular-nums text-rose-200">
                  <span className={`size-2 rounded-full bg-rose-400 ${isPaused ? '' : 'animate-pulse'}`} />
                  {String(Math.floor(recordingSeconds / 60)).padStart(2, '0')}:{String(recordingSeconds % 60).padStart(2, '0')}
                </span>
                <Button onClick={isPaused ? onResumeCapture : onPauseCapture} className="ml-1 h-10 shrink-0 gap-2 rounded-xl bg-white/10 px-3 text-xs font-semibold text-white hover:bg-white/15">
                  {isPaused ? <PlayIcon className="size-3.5 fill-current" /> : <PauseIcon className="size-3.5 fill-current" />}
                  {isPaused ? 'Resume' : 'Pause'}
                </Button>
                <Button onClick={onStopCapture} className="h-10 shrink-0 gap-2 rounded-xl bg-rose-500 px-4 text-xs font-semibold text-white shadow-lg shadow-rose-950/30 hover:bg-rose-400">
                  <SquareIcon className="size-3.5 fill-current" />Stop
                </Button>
              </>
            ) : captureFinalized ? (
              <span className="ml-1 flex h-10 shrink-0 items-center gap-2 rounded-xl bg-emerald-400/12 px-3 text-xs font-medium text-emerald-200">
                <CheckIcon className="size-4" />Saved
              </span>
            ) : (
              <Button onClick={handleStartWithCountdown} disabled={!selectedSource || loading || (includeCamera && cameraStatus !== 'ready') || countdown !== null} className="ml-1 h-10 shrink-0 gap-2 rounded-xl bg-rose-500 px-4 text-xs font-semibold text-white shadow-lg shadow-rose-950/30 hover:bg-rose-400 disabled:opacity-45">
                <CircleIcon className="size-3.5 fill-current" />Start capture
              </Button>
            )}
          </div>
          {cameraError && <p className="self-end rounded-lg bg-background/95 px-3 py-2 text-xs text-rose-400 shadow-lg">Allow camera access in system settings, then try again.</p>}
        </div>
      </div>
    )
  );
}
