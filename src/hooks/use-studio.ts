/**
 * hooks/use-studio.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * State and transport hook for Studio: Showcase Video Generator & Recorder.
 *
 * Manages:
 *   - Screen/window capture negotiation via desktopCapturer and getUserMedia
 *   - Synchronized MediaRecorder streaming and chunk dispatching to main process
 *   - Global mouse telemetry tracker coordination
 *   - Showcase takes CRUD and active take playback
 *   - Magic Draft autonomous processing & Social Kit generation
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { nanoid } from 'nanoid';
import { useIpcEvent } from './use-ipc';
import { renderComposedStudioVideo } from '@/lib/studio/render/export-renderer';
import type {
  StudioTake,
  StudioTakeSummary,
  StudioStyling,
  StudioSocialKit,
  StudioZoom,
  StudioCut,
  StudioCaption,
  StudioEffect,
  StudioOverlay,
  StudioRecordingSnapshot,
  StudioTrack,
  StudioMediaAsset,
  StudioScene,
} from '@/main/ipc/channels';
import {
  cloneStudioScene,
  createStudioSceneFromTemplate,
  getActiveStudioScene,
  getStudioScenes,
  projectStudioScene,
  reconcileStudioSequence,
  reorderStudioScenes,
  setStudioSceneDuration,
  setStudioSceneTransition,
  updateStudioScene,
  type StudioSceneContentPatch,
  type StudioSceneTemplateId,
} from '@/lib/studio/scenes';
import { DEFAULT_STUDIO_STYLING } from '@/main/ipc/channels';
import {
  replaceProgramPinInTake,
  type StudioProgramKind,
  type StudioProgramPinRef,
  type StudioProgramSnapshot,
} from '@/lib/studio/programs';

const STUDIO_TAKE_PAGE_SIZE = 50;

export interface CaptureSource {
  id: string;
  name: string;
  thumbnailDataUrl: string;
  displayId?: string;
  appIcon?: string;
}

export function useStudio(
  activeTakeId?: string | null,
  projectId?: string | null,
) {
  const [takes, setTakes] = useState<StudioTakeSummary[]>([]);
  const [hasMoreTakes, setHasMoreTakes] = useState(false);
  const [loadingMoreTakes, setLoadingMoreTakes] = useState(false);
  const [activeTake, setActiveTake] = useState<StudioTake | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isProcessingDraft, setIsProcessingDraft] = useState<boolean>(false);
  const [isGeneratingSocialKit, setIsGeneratingSocialKit] =
    useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<{
    isExporting: boolean;
    progress: number;
    statusText: string;
  } | null>(null);

  // Media preparation progress (probe, optimize, filmstrip, waveform)
  const [mediaPrepProgress, setMediaPrepProgress] = useState<{
    takeId: string;
    stage:
      | 'probing'
      | 'optimizing'
      | 'filmstrip'
      | 'waveform'
      | 'ready'
      | 'error';
    message?: string;
  } | null>(null);

  // Recording state
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState(false);
  const [captureFinalized, setCaptureFinalized] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  // Agent-driven capture lives in main; this is its renderer-side mirror.
  const [agentRecording, setAgentRecording] =
    useState<StudioRecordingSnapshot | null>(null);
  const [agentRecordingSeconds, setAgentRecordingSeconds] = useState<number>(0);
  const [activeRecordingTakeId, setActiveRecordingTakeId] = useState<
    string | null
  >(null);
  const [liveScreenStream, setLiveScreenStream] = useState<MediaStream | null>(null);
  const [liveCameraStream, setLiveCameraStream] = useState<MediaStream | null>(null);
  const [liveCameraAssetId, setLiveCameraAssetId] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const cameraRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingTimerRef = useRef<NodeJS.Timeout | null>(null);
  const recordingElapsedRef = useRef({ startedAt: 0, accumulatedMs: 0, pausedAt: 0 });
  const totalPausedMsRef = useRef(0);  // FIX: Track total pause duration for mouse timestamp adjustment
  const recordedStreamRef = useRef<MediaStream | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const liveScreenStreamRef = useRef<MediaStream | null>(null);
  const liveCameraStreamRef = useRef<MediaStream | null>(null);
  const liveCameraAssetIdRef = useRef<string | null>(null);
  const captureSessionRef = useRef<{
    takeId: string;
    sourceId: string;
    sourceName: string;
    cameraAssetId: string | null;
  } | null>(null);
  const pendingRecordingWritesRef = useRef<Promise<unknown>[]>([]);
  const recordingWriteErrorRef = useRef<unknown>(null);

  // ── Load Takes List ───────────────────────────────────────────────────────

  const refreshTakes = useCallback(async () => {
    try {
      const list = await window.electron.ipc.invoke<StudioTakeSummary[]>(
        'studio:list-takes',
        { projectId, limit: STUDIO_TAKE_PAGE_SIZE, offset: 0 },
      );
      setTakes(list || []);
      setHasMoreTakes((list?.length ?? 0) === STUDIO_TAKE_PAGE_SIZE);
      return list;
    } catch (err) {
      console.error('Failed to list studio takes:', err);
      return [];
    }
  }, [projectId]);

  const loadMoreTakes = useCallback(async () => {
    if (loadingMoreTakes || !hasMoreTakes) return;
    setLoadingMoreTakes(true);
    try {
      const page = await window.electron.ipc.invoke<StudioTakeSummary[]>(
        'studio:list-takes',
        {
          projectId,
          limit: STUDIO_TAKE_PAGE_SIZE,
          offset: takes.length,
        },
      );
      const nextPage = page || [];
      setTakes((current) => [...current, ...nextPage]);
      setHasMoreTakes(nextPage.length === STUDIO_TAKE_PAGE_SIZE);
    } catch (err) {
      console.error('Failed to load more studio takes:', err);
    } finally {
      setLoadingMoreTakes(false);
    }
  }, [hasMoreTakes, loadingMoreTakes, projectId, takes.length]);

  // ── Load Active Take ──────────────────────────────────────────────────────

  const loadTake = useCallback(async (id: string) => {
    try {
      setLoading(true);
      const take = await window.electron.ipc.invoke<StudioTake | null>(
        'studio:get-take',
        { id },
      );
      const projected = take?.scenes?.length
        ? projectStudioScene(take, getActiveStudioScene(take))
        : take;
      setActiveTake(projected);
      return projected;
    } catch (err) {
      console.error(`Failed to load take ${id}:`, err);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const list = await refreshTakes();
      if (cancelled) return;

      const targetId = activeTakeId || list[0]?.id;
      if (targetId) {
        await loadTake(targetId);
      } else {
        setActiveTake(null);
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeTakeId, refreshTakes, loadTake]);

  // Restore an in-flight agent capture after a renderer reload.
  useEffect(() => {
    let cancelled = false;
    window.electron.ipc
      .invoke<{ active: StudioRecordingSnapshot | null }>(
        'studio:get-active-recording',
      )
      .then((res) => {
        if (!cancelled) setAgentRecording(res?.active ?? null);
        return undefined;
      })
      .catch(() => {
        // The recorder event below still drives the pill if this is unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Live agent-capture state: started, each highlight, and stop.
  useIpcEvent('studio:recording-state', (payload) => {
    const state = payload as { active: StudioRecordingSnapshot | null } | null;
    setAgentRecording(state?.active ?? null);
  });

  // Derive elapsed time locally; the recorder only sends state transitions.
  useEffect(() => {
    if (!agentRecording) {
      setAgentRecordingSeconds(0);
      return;
    }
    const update = () =>
      setAgentRecordingSeconds(
        Math.max(0, Math.floor((Date.now() - agentRecording.startedAt) / 1000)),
      );
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [agentRecording]);

  // Listen for studio:changed events
  useIpcEvent(
    'studio:changed',
    (payload) => {
      refreshTakes();
      const changed = payload as { takeId?: string } | undefined;
      // A named take was just recorded; the Studio page navigates to it, which
      // reloads it through the route. Otherwise refresh the open take.
      if (!changed?.takeId && activeTake?.id) {
        loadTake(activeTake.id);
      }
    },
    [activeTake?.id, refreshTakes, loadTake],  // FIX: Added refreshTakes and loadTake to deps
  );  // to prevent stale closure from loading wrong take when project changes

  // Listen for native media prep progress events
  useIpcEvent('studio:media-progress', (payload: unknown) => {
    const data = payload as { takeId: string; stage: string; error?: string };
    if (!data?.takeId || !data.stage) return;
    setMediaPrepProgress({
      takeId: data.takeId,
      stage: data.stage as
        'probing' | 'optimizing' | 'filmstrip' | 'waveform' | 'ready' | 'error',
      message: data.error,
    });
    // Auto-clear on ready/error after a short delay
    if (data.stage === 'ready' || data.stage === 'error') {
      setTimeout(() => {
        setMediaPrepProgress((prev) =>
          prev?.takeId === data.takeId ? null : prev,
        );
      }, 2000);
    }
  });

  // ── List Capture Sources ──────────────────────────────────────────────────

  const listSources = useCallback(
    async (
      types: ('screen' | 'window')[] = ['screen', 'window'],
    ): Promise<CaptureSource[]> => {
      try {
        return await window.electron.ipc.invoke<CaptureSource[]>(
          'studio:list-sources',
          { types },
        );
      } catch (err) {
        toast.error('Failed to enumerate screen sources');
        console.error(err);
        return [];
      }
    },
    [],
  );

  const prepareCaptureSource = useCallback(
    async ({
      sourceId,
      sourceName,
      cameraStream,
      takeProjectId,
    }: {
      sourceId: string;
      sourceName: string;
      cameraStream: MediaStream | null;
      takeProjectId?: string | null;
    }) => {
      try {
        let screenStream = liveScreenStreamRef.current;
        if (!screenStream || captureSessionRef.current?.sourceId !== sourceId) {
          screenStream?.getTracks().forEach((track) => track.stop());
          screenStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              // @ts-expect-error chromeMediaSource is standard in Electron Chromium
              mandatory: {
                chromeMediaSource: 'desktop',
                chromeMediaSourceId: sourceId,
                minWidth: 1280,
                maxWidth: 3840,
                minHeight: 720,
                maxHeight: 2160,
                maxFrameRate: 60,
              },
            },
          });
          liveScreenStreamRef.current = screenStream;
          setLiveScreenStream(screenStream);
        }

        if (liveCameraStreamRef.current !== cameraStream) {
          const previous = liveCameraStreamRef.current;
          if (previous && previous !== cameraStream) {
            previous.getTracks().forEach((track) => track.stop());
          }
          liveCameraStreamRef.current = cameraStream;
          cameraStreamRef.current = cameraStream;
          setLiveCameraStream(cameraStream);
        }

        const previousSession = captureSessionRef.current;
        const takeId = previousSession?.takeId ?? nanoid();
        const cameraAssetId = cameraStream
          ? previousSession?.cameraAssetId ?? `camera-asset-${nanoid(8)}`
          : null;
        captureSessionRef.current = { takeId, sourceId, sourceName, cameraAssetId };
        liveCameraAssetIdRef.current = cameraAssetId;
        setLiveCameraAssetId(cameraAssetId);
        setCaptureFinalized(false);

        const existing = await window.electron.ipc.invoke<StudioTake | null>(
          'studio:get-take',
          { id: takeId },
        );
        const tracks = [...(existing?.tracks ?? [])];
        let screenTrack = tracks.find((track) => track.id === 'track-video');
        if (!screenTrack) {
          screenTrack = {
            id: 'track-video', name: 'Screen', type: 'video', locked: false,
            visible: true, clips: [],
          };
          tracks.push(screenTrack);
        }
        const screenClipId = `screen-${takeId}`;
        const screenClip = screenTrack.clips.find((clip) => clip.id === screenClipId);
        screenTrack.clips = screenClip
          ? screenTrack.clips.map((clip) => clip.id === screenClipId
              ? { ...clip, name: sourceName }
              : clip)
          : [...screenTrack.clips, {
              id: screenClipId,
              trackId: screenTrack.id,
              itemType: 'video',
              name: sourceName,
              startMs: 0,
              durationMs: 1,
              sourceInMs: 0,
              sourceDurationMs: 1,
              color: '#0ea5e9',
              payload: {},
            }];

        const cameraTrackId = 'track-video-camera';
        const cameraTrackIndex = tracks.findIndex((track) => track.id === cameraTrackId);
        if (!cameraAssetId) {
          if (cameraTrackIndex !== -1) tracks.splice(cameraTrackIndex, 1);
        } else {
          let cameraTrack = tracks.find((track) => track.id === cameraTrackId);
          if (!cameraTrack) {
            cameraTrack = {
              id: cameraTrackId, name: 'Camera', type: 'video', locked: false,
              visible: true, clips: [],
            };
            tracks.unshift(cameraTrack);
          }
          const cameraClipId = `clip-${cameraAssetId}`;
          if (!cameraTrack.clips.some((clip) => clip.id === cameraClipId)) {
            cameraTrack.clips = [{
              id: cameraClipId,
              trackId: cameraTrackId,
              itemType: 'video',
              name: 'Camera',
              startMs: 0,
              durationMs: 1,
              sourceInMs: 0,
              sourceDurationMs: 1,
              mediaAssetId: cameraAssetId,
              color: '#10b981',
              payload: {
                mediaAssetId: cameraAssetId,
                x: 0.78,
                y: 0.78,
                widthPct: 0.28,
              },
            }];
          }
        }

        await window.electron.ipc.invoke('studio:save-take', {
          id: takeId,
          projectId: takeProjectId !== undefined ? takeProjectId : projectId,
          title: `${sourceName} Showcase`,
          sourceType: sourceId.startsWith('screen:') ? 'screen' : 'window',
          sourceName,
          videoPath: '',
          durationMs: 0,
          styling: existing?.styling ?? DEFAULT_STUDIO_STYLING,
          tracks,
        });
        await loadTake(takeId);
        return takeId;
      } catch (error) {
        toast.error(`Could not preview capture source: ${(error as Error).message}`);
        return null;
      }
    },
    [loadTake, projectId],
  );

  // ── Start Recording ───────────────────────────────────────────────────────

  const startRecording = useCallback(
    async ({
      sourceId,
      sourceName,
      includeMic = true,
      includeCamera = false,
      cameraStream: providedCameraStream = null,
      takeProjectId,
    }: {
      sourceId: string;
      sourceName: string;
      includeMic?: boolean;
      includeCamera?: boolean;
      cameraStream?: MediaStream | null;
      takeProjectId?: string | null;
    }) => {
      let cleanupTakeId: string | null = null;
      let mouseTrackerStarted = false;
      try {
        const preparedSession = captureSessionRef.current;
        const takeId = preparedSession?.takeId ?? nanoid();
        const cameraAssetId = includeCamera
          ? preparedSession?.cameraAssetId ?? `camera-asset-${nanoid(8)}`
          : null;
        cleanupTakeId = takeId;
        captureSessionRef.current = { takeId, sourceId, sourceName, cameraAssetId };
        setActiveRecordingTakeId(takeId);

        // Reuse the preflight streams so the recorded frames match the canvas.
        const videoStream = liveScreenStreamRef.current ?? await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            // @ts-expect-error chromeMediaSource is standard in Electron Chromium
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: sourceId,
              minWidth: 1280,
              maxWidth: 3840,
              minHeight: 720,
              maxHeight: 2160,
              maxFrameRate: 60,
            },
          },
        });
        liveScreenStreamRef.current = videoStream;
        setLiveScreenStream(videoStream);
        recordedStreamRef.current = videoStream;

        // 2. Optionally get user microphone audio
        let combinedStream = videoStream;
        if (includeMic) {
          try {
            const micStream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
              video: false,
            });
            const audioTrack = micStream.getAudioTracks()[0];
            if (audioTrack) {
              combinedStream = new MediaStream([
                ...videoStream.getVideoTracks(),
                audioTrack,
              ]);
            }
          } catch (micErr) {
            console.warn(
              'Microphone access denied or unavailable, recording video only:',
              micErr,
            );
          }
        }

        let cameraStream: MediaStream | null = includeCamera
          ? providedCameraStream ?? liveCameraStreamRef.current
          : null;
        if (includeCamera) {
          cameraStream ??= await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: {
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 30, max: 60 },
              },
            });
        }

        recordedStreamRef.current = combinedStream;
        cameraStreamRef.current = cameraStream;
        liveCameraStreamRef.current = cameraStream;
        pendingRecordingWritesRef.current = [];
        recordingWriteErrorRef.current = null;
        totalPausedMsRef.current = 0;  // FIX: Reset pause tracking for new recording

        // 3. Start main process mouse telemetry tracker
        await window.electron.ipc.invoke('studio:start-mouse-tracker', {
          takeId,
        });
        mouseTrackerStarted = true;

        // 4. Initialize MediaRecorder
        const mimeType = MediaRecorder.isTypeSupported(
          'video/webm;codecs=vp9,opus',
        )
          ? 'video/webm;codecs=vp9,opus'
          : 'video/webm';

        const recorder = new MediaRecorder(combinedStream, {
          mimeType,
          videoBitsPerSecond: 8_000_000, // 8 Mbps high quality
        });

        let isFirstChunk = true;
        const startTime = Date.now();
        let screenWriteQueue = Promise.resolve();

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            const durationMs = Date.now() - startTime;
            const first = isFirstChunk;
            isFirstChunk = false;
            const write = screenWriteQueue.then(async () => {
              const bytes = new Uint8Array(await e.data.arrayBuffer());
              let binary = '';
              for (let i = 0; i < bytes.byteLength; i++) {
                binary += String.fromCharCode(bytes[i]);
              }
              return window.electron.ipc.invoke('studio:save-recording-chunk', {
                takeId,
                chunkBase64: btoa(binary),
                stream: 'screen',
                isFirst: first,
                isLast: false,
                mimeType,
                durationMs,
              });
            });
            screenWriteQueue = write.then(() => undefined, () => undefined);
            pendingRecordingWritesRef.current.push(
              write.catch((error) => {
                recordingWriteErrorRef.current = error;
                console.error('Failed to save screen recording chunk:', error);
              }),
            );
          }
        };

        let cameraRecorder: MediaRecorder | null = null;
        if (cameraStream) {
          const cameraMimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
            ? 'video/webm;codecs=vp9'
            : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
              ? 'video/webm;codecs=vp8'
              : 'video/webm';
          cameraRecorder = new MediaRecorder(cameraStream, {
            mimeType: cameraMimeType,
            videoBitsPerSecond: 4_000_000,
          });
          let isFirstCameraChunk = true;
          let cameraWriteQueue = Promise.resolve();
          cameraRecorder.ondataavailable = (e) => {
            if (!e.data || e.data.size <= 0) return;
            const first = isFirstCameraChunk;
            isFirstCameraChunk = false;
            const write = cameraWriteQueue.then(async () => {
              const bytes = new Uint8Array(await e.data.arrayBuffer());
              let binary = '';
              for (let i = 0; i < bytes.byteLength; i++) {
                binary += String.fromCharCode(bytes[i]);
              }
              return window.electron.ipc.invoke('studio:save-recording-chunk', {
                takeId,
                chunkBase64: btoa(binary),
                stream: 'camera',
                isFirst: first,
                isLast: false,
                mimeType: cameraMimeType,
                durationMs: Date.now() - startTime,
              });
            });
            cameraWriteQueue = write.then(() => undefined, () => undefined);
            pendingRecordingWritesRef.current.push(
              write.catch((error) => {
                recordingWriteErrorRef.current = error;
                console.error('Failed to save camera recording chunk:', error);
              }),
            );
          };
        }

        // Initialize empty take record
        const draft = await window.electron.ipc.invoke<StudioTake | null>(
          'studio:get-take',
          { id: takeId },
        );
        const tracks = [...(draft?.tracks ?? [])];
        let screenTrack = tracks.find((track) => track.id === 'track-video');
        if (!screenTrack) {
          screenTrack = {
            id: 'track-video', name: 'Screen', type: 'video', locked: false,
            visible: true, clips: [],
          };
          tracks.push(screenTrack);
        }
        const screenClipId = `screen-${takeId}`;
        const screenClip = screenTrack.clips.find((clip) => clip.id === screenClipId);
        screenTrack.clips = screenClip
          ? screenTrack.clips.map((clip) => clip.id === screenClipId
              ? { ...clip, name: sourceName, durationMs: 1, sourceDurationMs: 1 }
              : clip)
          : [...screenTrack.clips, {
              id: screenClipId,
              trackId: screenTrack.id,
              itemType: 'video',
              name: sourceName,
              startMs: 0,
              durationMs: 1,
              sourceInMs: 0,
              sourceDurationMs: 1,
              color: '#0ea5e9',
              payload: {},
            }];

        if (cameraAssetId) {
          let cameraTrack = tracks.find((track) => track.id === 'track-video-camera');
          if (!cameraTrack) {
            cameraTrack = {
              id: 'track-video-camera', name: 'Camera', type: 'video', locked: false,
              visible: true, clips: [],
            };
            tracks.unshift(cameraTrack);
          }
          const cameraClipId = `clip-${cameraAssetId}`;
          if (!cameraTrack.clips.some((clip) => clip.id === cameraClipId)) {
            cameraTrack.clips = [...cameraTrack.clips, {
              id: cameraClipId,
              trackId: cameraTrack.id,
              itemType: 'video',
              name: 'Camera',
              startMs: 0,
              durationMs: 1,
              sourceInMs: 0,
              sourceDurationMs: 1,
              mediaAssetId: cameraAssetId,
              color: '#10b981',
              payload: { mediaAssetId: cameraAssetId, x: 0.78, y: 0.78, widthPct: 0.28 },
            }];
          }
        } else {
          const cameraTrackIndex = tracks.findIndex((track) => track.id === 'track-video-camera');
          if (cameraTrackIndex !== -1) tracks.splice(cameraTrackIndex, 1);
        }
        await window.electron.ipc.invoke('studio:save-take', {
          id: takeId,
          projectId: takeProjectId !== undefined ? takeProjectId : projectId,
          title: `${sourceName} Showcase`,
          sourceType: sourceId.startsWith('screen:') ? 'screen' : 'window',
          sourceName,
          videoPath: '',
          durationMs: 0,
          styling: draft?.styling ?? DEFAULT_STUDIO_STYLING,
          tracks,
        });

        recorder.start(1000); // 1-second chunks for resilient streaming
        recordingElapsedRef.current = { startedAt: performance.now(), accumulatedMs: 0, pausedAt: 0 };
        mediaRecorderRef.current = recorder;
        if (cameraRecorder && cameraStream) {
          cameraRecorder.start(1000);
          cameraRecorderRef.current = cameraRecorder;
          setLiveCameraStream(cameraStream);
          setLiveCameraAssetId(cameraAssetId);
          liveCameraAssetIdRef.current = cameraAssetId;
        }
        setLiveScreenStream(videoStream);
        setIsRecording(true);
        setIsPaused(false);
        setRecordingSeconds(0);

        recordingTimerRef.current = setInterval(() => {
          setRecordingSeconds((prev) => prev + 1);
        }, 1000);

        toast.success(`Recording started: ${sourceName}`);
        return takeId;
      } catch (err) {
        console.error('Failed to start recording:', err);
        try {
          if (mediaRecorderRef.current?.state === 'recording') {
            mediaRecorderRef.current.stop();
          }
          if (cameraRecorderRef.current?.state === 'recording') {
            cameraRecorderRef.current.stop();
          }
          if (cleanupTakeId && mouseTrackerStarted) {
            await window.electron.ipc.invoke('studio:stop-mouse-tracker', {
              takeId: cleanupTakeId,
            });
          }
        } catch {
          // The tracker may not have started yet.
        }
        
        // FIX: Ensure screen/camera streams are stopped on error (critical privacy fix)
        // Otherwise the OS continues recording without user awareness
        recordedStreamRef.current?.getTracks().forEach((track) => track.stop());
        cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
        liveScreenStreamRef.current?.getTracks().forEach((track) => track.stop());
        liveCameraStreamRef.current?.getTracks().forEach((track) => track.stop());
        
        recordedStreamRef.current = null;
        cameraStreamRef.current = null;
        liveScreenStreamRef.current = null;
        liveCameraStreamRef.current = null;
        
        setLiveScreenStream(null);
        setLiveCameraStream(null);
        setLiveCameraAssetId(null);
        mediaRecorderRef.current = null;
        cameraRecorderRef.current = null;
        toast.error('Failed to start recording: ' + (err as Error).message);
        setIsRecording(false);
        setActiveRecordingTakeId(null);
        return null;
      }
    },
    [projectId],
  );

  // ── Stop Recording ────────────────────────────────────────────────────────

  const stopRecording = useCallback(async () => {
    if (!mediaRecorderRef.current || !activeRecordingTakeId) return null;

    const takeId = activeRecordingTakeId;
    const elapsed = recordingElapsedRef.current;
    const durationMs = Math.max(1, Math.round(
      elapsed.accumulatedMs + (elapsed.pausedAt ? 0 : performance.now() - elapsed.startedAt),
    ));
    const cameraSettings = cameraStreamRef.current?.getVideoTracks()[0]?.getSettings();
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }

    const stopRecorder = (recorder: MediaRecorder | null) =>
      new Promise<void>((resolve, reject) => {
        if (!recorder || recorder.state === 'inactive') {
          resolve();
          return;
        }
        recorder.addEventListener('stop', () => resolve(), { once: true });
        try {
          recorder.stop();
        } catch (error) {
          reject(error);
        }
      });

    try {
      const cameraRecorder = cameraRecorderRef.current;
      await Promise.all([
        stopRecorder(mediaRecorderRef.current),
        stopRecorder(cameraRecorder),
      ]);
      await Promise.all(pendingRecordingWritesRef.current);
      
      // FIX: Clear the pending writes array after awaiting all chunks
      // Otherwise memory grows linearly with recording duration
      pendingRecordingWritesRef.current = [];
      
      if (recordingWriteErrorRef.current) throw recordingWriteErrorRef.current;

      recordedStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      recordedStreamRef.current = null;
      cameraStreamRef.current = null;
      setLiveScreenStream(null);
      setLiveCameraStream(null);

      // FIX: Pass pause offset to mouse tracker so it can adjust timestamps
      // Mouse events use wall-clock time, but recording duration excludes pauses
      await window.electron.ipc.invoke('studio:stop-mouse-tracker', { 
        takeId,
        pauseOffsetMs: totalPausedMsRef.current,  // Total wall-clock time spent paused
      });

      await window.electron.ipc.invoke('studio:save-recording-chunk', {
        takeId,
        stream: 'screen',
        chunkBase64: '',
        isLast: true,
        durationMs,
      });
      let cameraPath: string | null = null;
      // The stored path is project-relative; probing needs the absolute one.
      let cameraStoredPath: string | null = null;
      let cameraProjectId: string | undefined;
      let cameraDurationMs: number = durationMs;
      if (cameraRecorder) {
        const cameraResult = await window.electron.ipc.invoke<{
          ok: boolean;
          videoPath: string;
          relativePath?: string;
          projectId?: string;
          durationMs: number;
        }>('studio:save-recording-chunk', {
          takeId,
          stream: 'camera',
          chunkBase64: '',
          isLast: true,
          durationMs,
        });
        cameraPath = cameraResult.videoPath;
        cameraStoredPath = cameraResult.relativePath ?? cameraResult.videoPath;
        cameraProjectId = cameraResult.projectId;
        
        // FIX: Probe the camera file to get actual duration instead of using screen duration
        // The encoded camera may have a different duration due to encoding delays
        try {
          const probe = await window.electron.ipc.invoke<{ durationMs: number } | null>(
            'studio:probe-file',
            { filePath: cameraPath },
          );
          if (probe?.durationMs) {
            cameraDurationMs = probe.durationMs;
          }
        } catch (err) {
          console.warn('Failed to probe camera file, using screen duration as fallback:', err);
        }
      }

      toast.info('Autonomous Agent is crafting Magic Draft...');
      setIsProcessingDraft(true);
      const processed = await window.electron.ipc.invoke<StudioTake>(
        'studio:process-draft',
        { takeId },
      );

      const cameraAssetId = liveCameraAssetIdRef.current;
      const tracks = (processed.tracks ?? []).map((track) => ({
        ...track,
        clips: track.clips.map((clip) => {
          if (clip.id === `screen-${takeId}`) {
            return {
              ...clip,
              durationMs: processed.durationMs,
              sourceDurationMs: processed.durationMs,
            };
          }
          if (
            cameraPath && cameraAssetId &&
            (clip.mediaAssetId === cameraAssetId || clip.payload?.mediaAssetId === cameraAssetId)
          ) {
            return {
              ...clip,
              durationMs: processed.durationMs,
              sourceDurationMs: processed.durationMs,
              mediaAssetId: cameraAssetId,
              payload: { ...clip.payload, mediaAssetId: cameraAssetId },
            };
          }
          return clip;
        }),
      }));
      const cameraAsset: StudioMediaAsset | null = cameraPath && cameraAssetId ? {
        id: cameraAssetId,
        name: 'Camera recording',
        path: cameraStoredPath ?? cameraPath,
        projectId: cameraProjectId ?? projectId ?? undefined,
        kind: 'video',
        // FIX: Duration is now probed from actual encoded camera file
        durationMs: cameraDurationMs,
        width: cameraSettings?.width,
        height: cameraSettings?.height,
        probe: {
          // Values are now accurate after probing the encoded file
          durationMs: cameraDurationMs,
          width: cameraSettings?.width ?? 0,
          height: cameraSettings?.height ?? 0,
          fps: cameraSettings?.frameRate ?? 0,
          rotation: 0,
          hasAudio: false,
        },
        addedAt: Date.now(),
      } : null;
      await window.electron.ipc.invoke('studio:save-take', {
        id: takeId,
        tracks,
        ...(cameraAsset ? {
          mediaAssets: [
            ...(processed.mediaAssets ?? []).filter((asset) => asset.id !== cameraAsset.id),
            cameraAsset,
          ],
        } : {}),
      });

      const reloaded = await loadTake(takeId);
      await refreshTakes();
      setCaptureFinalized(true);
      toast.success('Magic Draft ready!');
      return reloaded;
    } catch (err) {
      console.error('Error stopping recording take:', err);
      toast.error('Failed to finalize recording take');
      return null;
    } finally {
      recordedStreamRef.current?.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
      recordedStreamRef.current = null;
      cameraStreamRef.current = null;
      setLiveScreenStream(null);
      setLiveCameraStream(null);
      setLiveCameraAssetId(null);
      liveScreenStreamRef.current = null;
      liveCameraStreamRef.current = null;
      liveCameraAssetIdRef.current = null;
      setIsRecording(false);
      setIsPaused(false);
      setActiveRecordingTakeId(null);
      setIsProcessingDraft(false);
      mediaRecorderRef.current = null;
      cameraRecorderRef.current = null;
      pendingRecordingWritesRef.current = [];
    }
  }, [activeRecordingTakeId, refreshTakes, loadTake]);

  const pauseRecording = useCallback(() => {
    if (!isRecording || isPaused) return;
    if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.pause();
    if (cameraRecorderRef.current?.state === 'recording') cameraRecorderRef.current.pause();
    recordingElapsedRef.current.accumulatedMs += performance.now() - recordingElapsedRef.current.startedAt;
    recordingElapsedRef.current.pausedAt = performance.now();
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    setIsPaused(true);
  }, [isPaused, isRecording]);

  const resumeRecording = useCallback(() => {
    if (!isRecording || !isPaused) return;
    if (mediaRecorderRef.current?.state === 'paused') mediaRecorderRef.current.resume();
    if (cameraRecorderRef.current?.state === 'paused') cameraRecorderRef.current.resume();
    // FIX: Accumulate the pause duration for mouse tracker adjustment
    if (recordingElapsedRef.current.pausedAt > 0) {
      totalPausedMsRef.current += performance.now() - recordingElapsedRef.current.pausedAt;
    }
    recordingElapsedRef.current.startedAt = performance.now();
    recordingElapsedRef.current.pausedAt = 0;
    setIsPaused(false);
    recordingTimerRef.current = setInterval(() => {
      setRecordingSeconds((seconds) => seconds + 1);
    }, 1000);
  }, [isPaused, isRecording]);

  const deactivateCapture = useCallback(async () => {
    let take: StudioTake | null = null;
    let discardedDraft = false;
    if (isRecording) {
      take = await stopRecording();
    } else if (captureSessionRef.current && !captureFinalized) {
      await window.electron.ipc.invoke('studio:delete-take', {
        id: captureSessionRef.current.takeId,
      });
      discardedDraft = true;
    }

    recordedStreamRef.current?.getTracks().forEach((track) => track.stop());
    liveScreenStreamRef.current?.getTracks().forEach((track) => track.stop());
    liveCameraStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordedStreamRef.current = null;
    liveScreenStreamRef.current = null;
    liveCameraStreamRef.current = null;
    cameraStreamRef.current = null;
    liveCameraAssetIdRef.current = null;
    captureSessionRef.current = null;
    setLiveScreenStream(null);
    setLiveCameraStream(null);
    setLiveCameraAssetId(null);
    setActiveRecordingTakeId(null);
    setIsRecording(false);
    setIsPaused(false);
    setCaptureFinalized(false);
    if (discardedDraft) setActiveTake(null);
    return { take, discardedDraft };
  }, [captureFinalized, isRecording, stopRecording]);

  // ── Stop an Agent Capture ─────────────────────────────────────────────────
  // The user can always take the wheel back, instead of waiting for the agent
  // or the five-minute watchdog.

  const stopAgentRecording = useCallback(async () => {
    try {
      const res = await window.electron.ipc.invoke<{
        stopped: boolean;
        sessionId?: string;
        takeId?: string;
        error?: string;
      }>('studio:stop-agent-recording', {});
      if (!res.stopped) {
        toast.error(res.error ?? 'No agent recording is running.');
      }
      return res;
    } catch (err) {
      toast.error('Failed to stop agent recording: ' + (err as Error).message);
      return { stopped: false as const };
    }
  }, []);

  // ── Update Styling / Dials ────────────────────────────────────────────────

  const updateStyling = useCallback(
    async (stylingUpdates: Partial<StudioStyling>) => {
      if (!activeTake) return;
      const updatedStyling: StudioStyling = {
        ...activeTake.styling,
        ...stylingUpdates,
      };

      setActiveTake((prev) =>
        prev ? { ...prev, styling: updatedStyling } : null,
      );

      try {
        await window.electron.ipc.invoke('studio:save-take', {
          id: activeTake.id,
          styling: updatedStyling,
        });
      } catch (err) {
        console.error('Failed to save take styling:', err);
      }
    },
    [activeTake],
  );

  // ── Scene-aware content updates ───────────────────────────────────────────

  type StudioTakeContentPatch = Partial<
    Pick<
      StudioTake,
      'tracks' | 'cuts' | 'zooms' | 'captions' | 'effects' | 'overlays'
    >
  >;

  /**
   * Update the active scene's content together with the take's top-level
   * projection. Legacy single-scene projects keep writing the top-level fields
   * only; the first scene operation materializes the scene array.
   */
  const persistContentPatch = useCallback(
    async (patch: StudioTakeContentPatch) => {
      if (!activeTake) return;
      
      // FIX: Avoid stale closure on rapid successive calls
      // Read the current activeTake from state via useCallback ref to ensure latest
      let currentTake = activeTake;
      let scenesToSave: typeof activeTake.scenes | undefined;
      let sequenceToSave: typeof activeTake.sequence | undefined;

      setActiveTake((prev) => {
        if (!prev) return null;
        currentTake = prev;  // Capture the current state
        const next = { ...prev, ...patch };
        if (!prev.scenes?.length) return next;
        const updated = updateStudioScene(
          prev,
          prev.activeSceneId ?? prev.scenes[0].id,
          patch,
        );
        const reconciled = reconcileStudioSequence({
          ...next,
          scenes: updated.scenes,
        });
        scenesToSave = reconciled.scenes;
        sequenceToSave = reconciled.sequence;
        return reconciled;
      });

      // Use the captured current state, not closure-captured activeTake
      await window.electron.ipc.invoke('studio:save-take', {
        id: currentTake.id,
        ...patch,
        ...(scenesToSave
          ? {
              scenes: scenesToSave,
              sequence: sequenceToSave ?? { items: [] },
            }
          : {}),
      });
    },
    [activeTake],
  );

  const updateZooms = useCallback(
    async (zooms: StudioZoom[]) => {
      await persistContentPatch({ zooms });
    },
    [persistContentPatch],
  );

  const updateCuts = useCallback(
    async (cuts: StudioCut[]) => {
      await persistContentPatch({ cuts });
    },
    [persistContentPatch],
  );

  const updateCaptions = useCallback(
    async (captions: StudioCaption[]) => {
      await persistContentPatch({ captions });
    },
    [persistContentPatch],
  );

  const updateEffects = useCallback(
    async (effects: StudioEffect[]) => {
      await persistContentPatch({ effects });
    },
    [persistContentPatch],
  );

  const updateOverlays = useCallback(
    async (overlays: StudioOverlay[]) => {
      await persistContentPatch({ overlays });
    },
    [persistContentPatch],
  );

  const updateTimelineData = useCallback(
    async (data: {
      zooms: StudioZoom[];
      captions: StudioCaption[];
      cuts: StudioCut[];
      effects: StudioEffect[];
      overlays: StudioOverlay[];
      tracks?: StudioTrack[];
    }) => {
      await persistContentPatch(data);
    },
    [persistContentPatch],
  );

  const updateTracks = useCallback(
    async (tracks: StudioTrack[]) => {
      await persistContentPatch({ tracks });
    },
    [persistContentPatch],
  );

  const updateTracePrograms = useCallback(
    async (tracePrograms: NonNullable<StudioTake['tracePrograms']>) => {
      if (!activeTake) return;
      setActiveTake((prev) => (prev ? { ...prev, tracePrograms } : null));
      await window.electron.ipc.invoke('studio:save-take', {
        id: activeTake.id,
        tracePrograms,
      });
    },
    [activeTake],
  );

  const updateMotionPrograms = useCallback(
    async (motionPrograms: NonNullable<StudioTake['motionPrograms']>) => {
      if (!activeTake) return;
      setActiveTake((prev) => (prev ? { ...prev, motionPrograms } : null));
      await window.electron.ipc.invoke('studio:save-take', {
        id: activeTake.id,
        motionPrograms,
      });
    },
    [activeTake],
  );

  /**
   * Explicitly retarget every clip pinned to one program version. This is the
   * batch-update path; normal source edits never call it implicitly.
   */
  const replaceProgramPin = useCallback(
    async (
      kind: StudioProgramKind,
      previous: StudioProgramPinRef,
      next: StudioProgramSnapshot,
    ): Promise<StudioTake | null> => {
      if (!activeTake) return null;
      const replaced = replaceProgramPinInTake(
        activeTake,
        kind,
        previous,
        next,
      );
      const reconciled = reconcileStudioSequence(replaced);
      const scenes = reconciled.scenes;
      const activeId = reconciled.activeSceneId ?? scenes?.[0]?.id;
      await window.electron.ipc.invoke('studio:save-take', {
        id: activeTake.id,
        ...(scenes
          ? {
              scenes,
              activeSceneId: activeId,
              sequence: reconciled.sequence ?? { items: [] },
              tracks: reconciled.tracks,
            }
          : { tracks: reconciled.tracks }),
        ...(kind === 'trace'
          ? { tracePrograms: reconciled.tracePrograms }
          : { motionPrograms: reconciled.motionPrograms }),
      });
      setActiveTake(reconciled);
      return reconciled;
    },
    [activeTake],
  );

  // ── Scenes ────────────────────────────────────────────────────────────────

  const saveScenes = useCallback(
    async (
      scenes: StudioScene[],
      activeSceneId: string,
      projected: StudioTake,
    ): Promise<StudioTake | null> => {
      if (!activeTake) return null;
      const reconciled = reconcileStudioSequence({
        ...projected,
        scenes,
        activeSceneId,
      });
      const active =
        reconciled.scenes?.find((scene) => scene.id === activeSceneId) ??
        getActiveStudioScene(reconciled);
      const finalProjected = projectStudioScene(reconciled, active);
      await window.electron.ipc.invoke('studio:save-take', {
        id: activeTake.id,
        scenes: reconciled.scenes,
        activeSceneId,
        sequence: reconciled.sequence ?? { items: [] },
        cuts: finalProjected.cuts ?? [],
        zooms: finalProjected.zooms ?? [],
        captions: finalProjected.captions ?? [],
        effects: finalProjected.effects ?? [],
        overlays: finalProjected.overlays ?? [],
        videoCrop: finalProjected.videoCrop,
        tracks: finalProjected.tracks,
      });
      setActiveTake(finalProjected);
      return finalProjected;
    },
    [activeTake],
  );

  /** Switch the editing scope to another scene. */
  const switchScene = useCallback(
    async (
      sceneId: string,
      currentPatch?: StudioTakeContentPatch,
    ): Promise<StudioTake | null> => {
      if (!activeTake) return null;
      const scenes = getStudioScenes(activeTake);
      const currentId = activeTake.activeSceneId ?? scenes[0].id;
      const patched = currentPatch
        ? updateStudioScene(
            { ...activeTake, scenes },
            currentId,
            currentPatch,
          )
        : { ...activeTake, scenes };
      const nextScenes = patched.scenes ?? scenes;
      const target = nextScenes.find((scene) => scene.id === sceneId);
      if (!target) return null;
      const projected = projectStudioScene(
        { ...patched, activeSceneId: sceneId },
        target,
      );
      return await saveScenes(nextScenes, sceneId, projected);
    },
    [activeTake, saveScenes],
  );

  /** Add a scene from a template, or duplicate the current scene. */
  const addScene = useCallback(
    async (options: {
      name: string;
      templateId?: StudioSceneTemplateId;
      duplicateCurrent?: boolean;
      currentPatch?: StudioTakeContentPatch;
    }): Promise<StudioTake | null> => {
      if (!activeTake) return null;
      const scenes = getStudioScenes(activeTake);
      const currentId = activeTake.activeSceneId ?? scenes[0].id;
      const base = options.currentPatch
        ? updateStudioScene(
            { ...activeTake, scenes },
            currentId,
            options.currentPatch,
          )
        : { ...activeTake, scenes };
      const baseScenes = base.scenes ?? scenes;
      const current = baseScenes.find((scene) => scene.id === currentId) ?? baseScenes[0];
      const scene = options.duplicateCurrent
        ? cloneStudioScene(current, options.name)
        : createStudioSceneFromTemplate(
            options.templateId ?? 'blank',
            options.name,
          );
      const nextScenes = [...baseScenes, scene];
      const projected = projectStudioScene(
        { ...base, scenes: nextScenes, activeSceneId: scene.id },
        scene,
      );
      return await saveScenes(nextScenes, scene.id, projected);
    },
    [activeTake, saveScenes],
  );

  const renameScene = useCallback(
    async (sceneId: string, name: string): Promise<boolean> => {
      if (!activeTake) return false;
      const trimmed = name.trim();
      if (!trimmed) return false;
      const scenes = getStudioScenes(activeTake);
      if (!scenes.some((scene) => scene.id === sceneId)) return false;
      const nextScenes = scenes.map((scene) =>
        scene.id === sceneId ? { ...scene, name: trimmed } : scene,
      );
      setActiveTake((prev) => (prev ? { ...prev, scenes: nextScenes } : null));
      await window.electron.ipc.invoke('studio:save-take', {
        id: activeTake.id,
        scenes: nextScenes,
      });
      return true;
    },
    [activeTake],
  );

  const deleteScene = useCallback(
    async (
      sceneId: string,
    ): Promise<{
      take: StudioTake;
      deletedScene: StudioScene;
      index: number;
    } | null> => {
      if (!activeTake) return null;
      const scenes = getStudioScenes(activeTake);
      if (scenes.length <= 1) return null;
      const index = scenes.findIndex((scene) => scene.id === sceneId);
      if (index < 0) return null;
      const deletedScene = scenes[index];
      const nextScenes = scenes.filter((scene) => scene.id !== sceneId);
      const activeId = activeTake.activeSceneId ?? scenes[0].id;
      const nextActiveId =
        activeId === sceneId
          ? nextScenes[Math.min(index, nextScenes.length - 1)].id
          : activeId;
      const target =
        nextScenes.find((scene) => scene.id === nextActiveId) ?? nextScenes[0];
      const projected = projectStudioScene(
        { ...activeTake, scenes: nextScenes, activeSceneId: nextActiveId },
        target,
      );
      const saved = await saveScenes(nextScenes, nextActiveId, projected);
      return saved ? { take: saved, deletedScene, index } : null;
    },
    [activeTake, saveScenes],
  );

  /** Restore a deleted scene (used by the undo toast). */
  const restoreScene = useCallback(
    async (scene: StudioScene, index: number): Promise<StudioTake | null> => {
      if (!activeTake) return null;
      const scenes = getStudioScenes(activeTake).slice();
      const insertAt = Math.max(0, Math.min(index, scenes.length));
      scenes.splice(insertAt, 0, scene);
      const projected = projectStudioScene(
        { ...activeTake, scenes, activeSceneId: scene.id },
        scene,
      );
      return await saveScenes(scenes, scene.id, projected);
    },
    [activeTake, saveScenes],
  );

  const reorderScenes = useCallback(
    async (fromIndex: number, toIndex: number): Promise<boolean> => {
      if (!activeTake) return false;
      const next = reorderStudioScenes(activeTake, fromIndex, toIndex);
      if (next === activeTake) return false;
      setActiveTake(next);
      await window.electron.ipc.invoke('studio:save-take', {
        id: activeTake.id,
        scenes: next.scenes,
        sequence: next.sequence ?? { items: [] },
      });
      return true;
    },
    [activeTake],
  );

  /** Update scene name, hold duration and incoming transition in one save. */
  const updateSceneSettings = useCallback(
    async (
      sceneId: string,
      settings: {
        name?: string;
        durationMs?: number;
        transition?: import('@/lib/studio/types').StudioSequenceTransition;
      },
    ): Promise<boolean> => {
      if (!activeTake) return false;
      let next: StudioTake = {
        ...activeTake,
        scenes: getStudioScenes(activeTake),
      };
      const name = settings.name?.trim();
      if (name) {
        next = {
          ...next,
          scenes: (next.scenes ?? []).map((scene) =>
            scene.id === sceneId ? { ...scene, name } : scene,
          ),
        };
      }
      if (settings.durationMs !== undefined) {
        next = setStudioSceneDuration(next, sceneId, settings.durationMs);
      }
      if (settings.transition) {
        next = setStudioSceneTransition(next, sceneId, settings.transition);
      }
      const reconciled = reconcileStudioSequence(next);
      const scenes = reconciled.scenes ?? getStudioScenes(reconciled);
      const target = scenes.find((scene) => scene.id === sceneId);
      if (!target) return false;
      const projected = projectStudioScene(
        { ...reconciled, activeSceneId: reconciled.activeSceneId ?? target.id },
        getActiveStudioScene(reconciled),
      );
      const saved = await saveScenes(
        scenes,
        projected.activeSceneId ?? target.id,
        projected,
      );
      return Boolean(saved);
    },
    [activeTake, saveScenes],
  );

  const updateMediaAssets = useCallback(
    async (mediaAssets: StudioMediaAsset[]) => {
      if (!activeTake) return;
      setActiveTake((prev) => (prev ? { ...prev, mediaAssets } : null));
      await window.electron.ipc.invoke('studio:save-take', {
        id: activeTake.id,
        mediaAssets,
      });
    },
    [activeTake],
  );

  // ── Re-run Magic Draft ────────────────────────────────────────────────────

  const runMagicDraft = useCallback(async () => {
    if (!activeTake) return;
    try {
      setIsProcessingDraft(true);
      toast.info('Re-running Magic Draft auto-zoom and framing...');
      const processed = await window.electron.ipc.invoke<StudioTake>(
        'studio:process-draft',
        { takeId: activeTake.id, force: true },
      );
      setActiveTake(
        processed.scenes?.length
          ? projectStudioScene(processed, getActiveStudioScene(processed))
          : processed,
      );
      toast.success('Magic Draft updated!');
    } catch (err) {
      toast.error('Magic draft failed: ' + (err as Error).message);
    } finally {
      setIsProcessingDraft(false);
    }
  }, [activeTake]);

  // ── Generate AI Social Release Kit ────────────────────────────────────────

  const generateSocialKit = useCallback(async () => {
    if (!activeTake) return null;
    try {
      setIsGeneratingSocialKit(true);
      toast.info('Generating showcase release kit with AI...');
      const kit = await window.electron.ipc.invoke<StudioSocialKit>(
        'studio:generate-social-kit',
        { takeId: activeTake.id },
      );
      setActiveTake((prev) => (prev ? { ...prev, socialKit: kit } : null));
      toast.success('Showcase Social Kit generated!');
      return kit;
    } catch (err) {
      toast.error('Failed to generate social kit: ' + (err as Error).message);
      return null;
    } finally {
      setIsGeneratingSocialKit(false);
    }
  }, [activeTake]);

  // ── Export Video ──────────────────────────────────────────────────────────

  const exportVideo = useCallback(
    async (
      format: 'mp4' | 'gif' | 'webm' = 'mp4',
      scope: 'story' | 'scene' = 'story',
    ) => {
      if (!activeTake) return;
      try {
        // 1. Prompt user for save destination
        const savePrompt = await window.electron.ipc.invoke<{
          canceled: boolean;
          filePath?: string;
        }>('studio:prompt-save-dialog', {
          takeId: activeTake.id,
          format,
          defaultTitle: activeTake.title,
        });

        if (savePrompt.canceled || !savePrompt.filePath) return;

        // 2. Render complete composition (zooms, captions, framing, motion cards)
        setExportProgress({
          isExporting: true,
          progress: 0.05,
          statusText:
            scope === 'story'
              ? 'Rendering story scenes with camera zooms & subtitles...'
              : 'Rendering the current scene...',
        });

        await renderComposedStudioVideo(activeTake, {
          scope,
          sceneId: activeTake.activeSceneId,
          onProgress: (ratio, text) => {
            setExportProgress({
              isExporting: true,
              progress: Math.min(0.92, Math.max(0.05, ratio * 0.9)),
              statusText: text,
            });
          },
        });

        // 3. Transcode rendered WebM into final container (MP4/GIF/WebM)
        setExportProgress({
          isExporting: true,
          progress: 0.95,
          statusText: `Encoding final ${format.toUpperCase()} video with FFmpeg...`,
        });

        const res = await window.electron.ipc.invoke<{
          ok: boolean;
          filePath?: string;
          error?: string;
        }>('studio:export-video', {
          takeId: activeTake.id,
          format,
          targetPath: savePrompt.filePath,
        });

        if (res.ok && res.filePath) {
          toast.success(`Exported showcase to ${res.filePath}`);
          await window.electron.ipc.invoke('studio:open-path', {
            path: res.filePath,
          });
        } else if (res.error) {
          toast.error(`Export failed: ${res.error}`);
        }
      } catch (err) {
        toast.error(`Export error: ${(err as Error).message}`);
      } finally {
        setExportProgress(null);
      }
    },
    [activeTake],
  );

  // ── Delete Take ───────────────────────────────────────────────────────────

  const deleteTake = useCallback(
    async (id: string) => {
      try {
        const ok = await window.electron.ipc.invoke<boolean>(
          'studio:delete-take',
          {
            id,
          },
        );
        if (ok) {
          toast.success('Take deleted');
          const remaining = await refreshTakes();
          if (activeTake?.id === id) {
            const next = remaining[0]?.id;
            if (next) {
              await loadTake(next);
            } else {
              setActiveTake(null);
            }
          }
        }
      } catch (err) {
        toast.error('Failed to delete take: ' + (err as Error).message);
      }
    },
    [activeTake, refreshTakes, loadTake],
  );

  return {
    takes,
    activeTake,
    loading,
    isRecording,
    isPaused,
    captureFinalized,
    recordingSeconds,
    liveScreenStream,
    liveCameraStream,
    liveCameraAssetId,
    agentRecording,
    agentRecordingSeconds,
    stopAgentRecording,
    isProcessingDraft,
    isGeneratingSocialKit,
    exportProgress,
    mediaPrepProgress,
    loadTake,
    refreshTakes,
    loadMoreTakes,
    hasMoreTakes,
    loadingMoreTakes,
    listSources,
    startRecording,
    prepareCaptureSource,
    stopRecording,
    pauseRecording,
    resumeRecording,
    deactivateCapture,
    updateStyling,
    updateZooms,
    updateCuts,
    updateCaptions,
    updateEffects,
    updateOverlays,
    updateTimelineData,
    updateTracks,
    updateTracePrograms,
    updateMotionPrograms,
    replaceProgramPin,
    updateMediaAssets,
    switchScene,
    addScene,
    renameScene,
    deleteScene,
    restoreScene,
    reorderScenes,
    updateSceneSettings,
    runMagicDraft,
    generateSocialKit,
    exportVideo,
    deleteTake,
  };
}
