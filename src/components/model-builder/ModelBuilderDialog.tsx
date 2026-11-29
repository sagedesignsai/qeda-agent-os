/**
 * components/model-builder/ModelBuilderDialog.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Model Builder Dialog — a mode-aware asset authoring workspace.
 *
 * The document here is a preview viewer. The agent produces a model package;
 * "Import to Motion" adds that package to the real project as one grouped
 * collection hierarchy. It never replaces the project.
 *
 * Layout: Dialog → header + flex row → viewport (1fr) + copilot aside.
 * NOTE: no nested SidebarProvider here (shadcn SidebarProvider/Sidebar use
 * min-h-svh + fixed positioning, which overflows any modal container — the
 * SidebarHeader/Content/Footer primitives alone are provider-free).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckIcon,
  DownloadIcon,
  Grid3X3Icon,
  ImagePlusIcon,
  Layers3Icon,
  MonitorIcon,
  SparklesIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';

import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation';
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
} from '@/components/ai-elements/prompt-input';
import { MessageList } from '@/components/chat/MessageList';
import { BuilderLivePanel } from '@/components/model-builder/BuilderLivePanel';
import {
  BuilderModeCompareButton,
  BuilderModePicker,
  builderModeIcon,
} from '@/components/model-builder/BuilderModePicker';
import { PlanPanel } from '@/components/plan/PlanPanel';
import { MotionSceneCanvas } from '@/components/motion/scene/MotionSceneCanvas';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { SidebarContent, SidebarFooter } from '@/components/ui/sidebar';
import { useIpcEvent } from '@/hooks/use-ipc';
import { useModelBuilder } from '@/hooks/use-model-builder';
import {
  collectLatestBuilderPackage,
  summarizeBuilderPackage,
  type BuilderPackage,
} from '@/lib/builder/model-package';
import type { BuilderReference } from '@/lib/builder/references';
import {
  DEFAULT_BUILDER_MODE,
  getBuilderMode,
  type BuilderModeId,
} from '@/lib/builder/modes';
import { createBlankMotionDocument } from '@/lib/motion/defaults';
import type { MotionDocument } from '@/lib/motion/types';
import { PlaybackClock } from '@/lib/timeline/clock';

/**
 * The dialog document's `meta.id` must be the REAL project id when there is one.
 *
 * `model.gltf` renderers resolve their GLB via
 * `qeda-media://motion/<document.meta.id>/<assetId>`, and generated assets are
 * staged into the project's bundle at generation time. With an ephemeral
 * `model-builder-<ts>` id every asset URL 404s, so a successfully generated
 * model still renders as "missing". Without a project the id stays ephemeral
 * (direct-path registration, preview only).
 */
function createDialogDocument(projectId?: string): MotionDocument {
  const doc = createBlankMotionDocument({
    id: projectId ?? `model-builder-${Date.now()}`,
    name: 'Model Builder',
  });
  // The builder preview is a viewer. Keep the neutral camera/lights/ground so
  // the model is readable, but drop the starter headline: it is not part of the
  // model and would sit in front of the asset on every preview.
  const nodes = doc.scene.nodes.filter((node) => node.type !== 'text.title');
  doc.scene.nodes = nodes;
  doc.scenes = doc.scenes.map((scene) =>
    scene.id === doc.activeSceneId ? { ...scene, nodes } : scene,
  );
  return doc;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export interface ModelBuilderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Import the built package into the current Motion scene. Return `false` to
   * report a failure and keep the dialog open. The implementation must merge
   * into the existing project — never replace it.
   */
  onImport?: (builderPackage: BuilderPackage) => boolean | void;
  /** Real project the dialog was opened from, for GLB asset staging. */
  projectId?: string;
}

export function ModelBuilderDialog({
  open,
  onOpenChange,
  onImport,
  projectId,
}: ModelBuilderDialogProps) {
  // Ephemeral document — created fresh each time the dialog opens or the mode
  // changes. Blank (not starter): camera + lights + ground are present, but no
  // product content competes with the user's model.
  const [document, setDocument] = useState<MotionDocument>(() =>
    createDialogDocument(projectId),
  );
  const [mode, setMode] = useState<BuilderModeId>(DEFAULT_BUILDER_MODE);
  const [importState, setImportState] = useState<'idle' | 'imported' | 'error'>(
    'idle',
  );
  const [references, setReferences] = useState<BuilderReference[]>([]);
  const [referenceError, setReferenceError] = useState<string | null>(null);
  const [liveTab, setLiveTab] = useState<'preview' | 'live'>('preview');
  const definition = getBuilderMode(mode);

  const {
    messages,
    status,
    error,
    fallbackNotice,
    dismissFallbackNotice,
    sendMessage,
    respondToApproval,
    clearMessages: rawClearMessages,
    plan,
    clearPlan,
    sessionId,
  } = useModelBuilder({ document, projectId, mode, references });

  const clearMessages = useCallback(() => {
    clearPlan();
    rawClearMessages();
  }, [clearPlan, rawClearMessages]);

  // Fresh scene per open and per mode. The CONVERSATION is persisted separately
  // per mode, so it is deliberately not cleared here — Clear is the only thing
  // that discards a transcript.
  useEffect(() => {
    if (open) {
      setDocument(createDialogDocument(projectId));
      setImportState('idle');
      setLiveTab(mode === 'architect' ? 'live' : 'preview');
    }
  }, [open, projectId, mode]);

  // Receive updated document from the agent after each turn
  useIpcEvent('model-builder:doc-updated', (raw: unknown) => {
    const payload = raw as { document: MotionDocument };
    if (payload?.document) {
      setDocument(payload.document);
      setImportState('idle');
    }
  });

  // Playback clock for the preview viewport. The builder should not create
  // timeline clips, but previewing an animated hard-surface asset remains
  // useful if one exists.
  const documentRef = useRef(document);
  documentRef.current = document;
  const clock = useMemo(
    () =>
      new PlaybackClock({
        duration: () => documentRef.current.timeline.duration,
        playMode: () => documentRef.current.timeline.playMode ?? 'once',
      }),
    [],
  );

  const clipCount = document.timeline.clips.length;
  useEffect(() => {
    if (clipCount > 0) {
      clock.play();
    } else {
      clock.pause();
      clock.seek(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clipCount]);

  const [gridVisible, setGridVisible] = useState(true);

  const builderPackage = useMemo(
    () => collectLatestBuilderPackage(document),
    [document],
  );
  const packageStats = useMemo(
    () => (builderPackage ? summarizeBuilderPackage(builderPackage) : null),
    [builderPackage],
  );

  const handleClose = useCallback(() => {
    if (
      builderPackage &&
      importState !== 'imported' &&
      !window.confirm(
        'Close Model Builder and discard the current preview? Import it into Motion first if you want to keep it.',
      )
    ) {
      return;
    }
    onOpenChange(false);
  }, [onOpenChange, builderPackage, importState]);

  const handleModeChange = useCallback(
    (next: BuilderModeId) => {
      if (next === mode) return;
      if (
        builderPackage &&
        importState !== 'imported' &&
        !window.confirm(
          'Switch modes and discard the current preview? Import it into Motion first if you want to keep it.',
        )
      ) {
        return;
      }
      clearPlan();
      setMode(next);
      setImportState('idle');
      setReferenceError(null);
      setLiveTab(next === 'architect' ? 'live' : 'preview');
    },
    [mode, clearPlan, builderPackage, importState],
  );

  const handleAttachReference = useCallback(async () => {
    setReferenceError(null);
    try {
      const result = (await window.electron.ipc.invoke(
        'model-builder:pick-reference',
        { sessionId },
      )) as { reference: BuilderReference | null; error?: string };
      if (result.error) {
        setReferenceError(result.error);
        return;
      }
      if (result.reference) {
        setReferences((current) => [
          ...current.filter((item) => item.id !== result.reference!.id),
          result.reference!,
        ]);
      }
    } catch (cause) {
      setReferenceError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [sessionId]);

  const removeReference = useCallback((id: string) => {
    setReferences((current) => current.filter((item) => item.id !== id));
  }, []);

  const handleImport = useCallback(() => {
    if (!builderPackage) return;
    const accepted = onImport?.(builderPackage);
    if (accepted === false) {
      setImportState('error');
      return;
    }
    setImportState('imported');
  }, [builderPackage, onImport]);

  const emptyState = (
    <div className="flex h-full flex-col items-center justify-center gap-5 p-6 text-center select-none">
      <div className="rounded-full bg-gradient-to-tr from-indigo-500/20 to-purple-500/20 p-4 border border-indigo-500/30">
        {builderModeIcon(definition, 'size-6 text-indigo-400')}
      </div>
      <div>
        <h3 className="text-sm font-semibold tracking-tight text-foreground">
          {definition.label} mode
        </h3>
        <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
          {definition.description}
        </p>
      </div>

      <BuilderModePicker
        activeMode={mode}
        onSelect={handleModeChange}
        compact
      />

      <div className="flex w-full max-w-sm flex-col gap-2 pt-1">
        {definition.starters.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => sendMessage(item.prompt)}
            className="flex items-center gap-2.5 rounded-lg border border-border/60 bg-secondary/30 p-2.5 text-left text-xs text-muted-foreground transition-all hover:border-primary/50 hover:bg-secondary/60 hover:text-foreground cursor-pointer shadow-2xs"
          >
            <div className="flex flex-col min-w-0">
              <span className="font-medium text-foreground text-[11px]">
                {item.label}
              </span>
              <span className="text-[10px] text-muted-foreground/80 truncate">
                {item.prompt}
              </span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) onOpenChange(true);
        else handleClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-[90vh] w-[95vw] max-w-[95vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[95vw]"
      >
        <DialogHeader className="border-b border-border/60 px-4 py-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <DialogTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <SparklesIcon className="size-4 text-amber-500" />
                Model Builder
              </DialogTitle>
              <span className="h-4 w-px bg-border/70" />
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                {builderModeIcon(definition, 'size-3.5 text-muted-foreground')}
                {definition.label}
              </span>
              <BuilderModeCompareButton
                activeMode={mode}
                onSelect={handleModeChange}
              />
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {builderPackage && packageStats && (
                <span className="hidden items-center gap-1.5 rounded-full border border-border/60 bg-secondary/40 px-2 py-1 text-[10px] text-muted-foreground md:flex">
                  <Layers3Icon className="size-3" />
                  {packageStats.collectionCount} collection
                  {packageStats.collectionCount === 1 ? '' : 's'}
                  <span className="text-border">·</span>
                  {formatBytes(packageStats.bytes)}
                  {packageStats.triangles != null && (
                    <>
                      <span className="text-border">·</span>
                      {packageStats.triangles.toLocaleString()} tris
                    </>
                  )}
                </span>
              )}
              {importState === 'imported' && (
                <span className="hidden items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-500 md:flex">
                  <CheckIcon className="size-3" />
                  Imported
                </span>
              )}
              {importState === 'error' && (
                <span className="hidden items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2 py-1 text-[10px] text-destructive md:flex">
                  Import failed
                </span>
              )}
              {mode === 'architect' && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1.5 px-2 text-[11px]"
                  onClick={() => void handleAttachReference()}
                  title="Attach a reference image"
                >
                  <ImagePlusIcon className="size-3.5" />
                  Reference
                  {references.length > 0 && (
                    <span className="rounded-full bg-secondary px-1 text-[9px] text-muted-foreground">
                      {references.length}
                    </span>
                  )}
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 px-2 text-[11px]"
                onClick={handleImport}
                disabled={!builderPackage || !onImport || status === 'streaming'}
                title={
                  builderPackage
                    ? `Import ${builderPackage.name} into the current Motion scene`
                    : 'Build a model package first'
                }
              >
                <DownloadIcon className="size-3.5" />
                Import to Motion
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-7 text-muted-foreground hover:text-foreground"
                onClick={handleClose}
                title="Close"
              >
                <XIcon className="size-3.5" />
                <span className="sr-only">Close</span>
              </Button>
            </div>
          </div>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* 3D Viewport / Live Blender */}
          <div className="relative min-w-0 flex-1 overflow-hidden bg-background">
            {/* Viewport toolbar */}
            <div className="absolute left-3 top-3 z-20 flex items-center gap-1 rounded-lg border border-border/60 bg-popover/85 p-1 backdrop-blur-xs">
              <Button
                variant={liveTab === 'live' ? 'secondary' : 'ghost'}
                size="sm"
                className="h-6 gap-1 px-2 text-[10px]"
                onClick={() => setLiveTab('live')}
                title="Live Blender"
              >
                <SparklesIcon className="size-3" />
                Blender Live
              </Button>
              <Button
                variant={liveTab === 'preview' ? 'secondary' : 'ghost'}
                size="sm"
                className="h-6 gap-1 px-2 text-[10px]"
                onClick={() => setLiveTab('preview')}
                title="Model preview"
              >
                <MonitorIcon className="size-3" />
                Preview
              </Button>
            </div>

            <div className="absolute right-3 top-3 z-20 flex items-center rounded-lg border border-border/60 bg-popover/80 p-1 backdrop-blur-xs">
              <Button
                variant="ghost"
                size="icon-sm"
                className={`size-7 ${gridVisible ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'}`}
                onClick={() => setGridVisible((v) => !v)}
                title="Toggle grid"
              >
                <Grid3X3Icon className="size-3.5" />
              </Button>
            </div>

            {mode === 'architect' && references.length > 0 && (
              <div className="absolute bottom-3 left-3 z-20 flex max-w-[70%] items-end gap-2 overflow-x-auto rounded-lg border border-border/60 bg-popover/85 p-2 backdrop-blur-xs">
                {references.map((reference) => (
                  <div key={reference.id} className="group relative shrink-0">
                    <img
                      src={reference.url}
                      alt={reference.name}
                      title={reference.name}
                      className="h-14 w-20 rounded border border-border/60 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeReference(reference.id)}
                      className="absolute -right-1 -top-1 hidden rounded-full border border-border bg-background p-0.5 text-muted-foreground shadow-sm group-hover:block hover:text-destructive"
                      title="Remove reference"
                    >
                      <Trash2Icon className="size-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {referenceError && (
              <div className="absolute bottom-20 left-3 right-3 z-20 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-1 text-[10px] text-destructive">
                {referenceError}
              </div>
            )}

            <div className="h-full w-full">
              {liveTab === 'live' ? (
                <BuilderLivePanel
                  sessionId={sessionId}
                  enabled={open && liveTab === 'live'}
                  references={references}
                  agentRunning={status === 'streaming'}
                />
              ) : (
                <MotionSceneCanvas
                  doc={document}
                  clock={clock}
                  viewMode="cinematic"
                  stageColor="hsl(var(--background))"
                  gridVisible={gridVisible}
                  zoom={1}
                  showEditorStage
                />
              )}
            </div>
          </div>

          {/* Copilot Sidebar */}
          <aside className="flex w-[28rem] min-w-[28rem] shrink-0 flex-col border-l border-l-border/60">
            <SidebarContent className="p-0">
              <Conversation className="h-full">
                <ConversationContent
                  className={plan ? 'p-0 pb-28' : 'p-0 pb-6'}
                >
                  <MessageList
                    messages={messages}
                    status={status}
                    error={error}
                    onApproval={respondToApproval}
                    emptyState={emptyState}
                    onRetry={(text) => sendMessage(text)}
                  />
                </ConversationContent>
                <ConversationScrollButton />
                {plan && (
                  <div className="absolute bottom-0 left-0 right-0 z-20 px-3 pb-1 bg-card/80 backdrop-blur-xs">
                    <PlanPanel
                      plan={plan}
                      isRunning={status === 'streaming'}
                      compact
                    />
                  </div>
                )}
              </Conversation>
            </SidebarContent>

            {fallbackNotice && (
              <div className="mx-3 my-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-500">
                <span className="truncate">
                  Provider <strong>{fallbackNotice.fromProvider}</strong>{' '}
                  unavailable ({fallbackNotice.reason}) — switched to{' '}
                  <strong>{fallbackNotice.toProvider}</strong>
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-5 shrink-0 text-amber-500 hover:text-amber-400"
                  onClick={dismissFallbackNotice}
                >
                  <XIcon className="size-3" />
                </Button>
              </div>
            )}

            <SidebarFooter className="border-t border-border/40 p-3 bg-card/60">
              <PromptInput
                onSubmit={({ text }) => {
                  const value = text.trim();
                  if (value) sendMessage(value);
                }}
              >
                <PromptInputBody>
                  <PromptInputTextarea
                    placeholder={
                      mode === 'architect'
                        ? 'Describe the building, attach a reference, or ask to match the camera…'
                        : 'Describe the 3D model you want to build…'
                    }
                    className="text-xs min-h-12"
                  />
                </PromptInputBody>
                <PromptInputFooter>
                  <PromptInputTools>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-[11px] text-muted-foreground cursor-pointer"
                      onClick={clearMessages}
                      disabled={messages.length === 0}
                    >
                      Clear
                    </Button>
                  </PromptInputTools>
                  <PromptInputSubmit
                    status={status}
                    disabled={status === 'streaming'}
                  />
                </PromptInputFooter>
              </PromptInput>
            </SidebarFooter>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}