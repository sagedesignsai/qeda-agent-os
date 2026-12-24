/**
 * renderer/pages/Builder.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Builder composition root: page chrome, chat, canvas, and the small local UI
 * hooks that join them. Runtime and session mechanics remain outside the view.
 *
 * PROJECT SCOPE
 * ─────────────
 * Builder reads the same `?project=` lens as Tasks/Terminal/Chat, because the
 * project model is the only place the app knows a repository path. The scope
 * does two things here and nothing more: it is shown in the Builder toolbar and
 * pre-fills the folder picker with `repo_path`. It never binds that directory
 * on its own — the user still confirms a folder in the OS dialog and main still
 * proves it is a git repo, so the "a run happens only in a folder you chose"
 * guarantee in `main/builder/workspace.ts` is untouched.
 *
 * THE WORKSPACE PICKER IS SHARED, NOT DUPLICATED
 * ──────────────────────────────────────────────
 * The toolbar provides persistent workspace identity and quick access to the
 * folder picker; the chat composer keeps its contextual picker beside Send.
 * Both use the same guarded `chooseWorkspace` flow. The canvas receives the
 * workspace only for sandbox-specific preview behavior.
 *
 * `BuilderWorkspaceHeader`, the standalone header this page once described, is
 * deleted: it was imported nowhere, and keeping a second identity component
 * around only invites the two to drift apart again.
 *
 * WHAT THIS PAGE CONTRIBUTES
 * ──────────────────────────
 * The page header and working chat/canvas surface are present from the start.
 * New sessions use the conversation's empty state for first-prompt guidance and
 * setup; the canvas remains available for preview, code, and change review.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { BuilderCanvas } from './components/BuilderCanvas';
import { BuilderChatPanel } from './components/BuilderChatPanel';
import { BuilderMainHeader } from './components/BuilderMainHeader';
import { BuilderSessionSwitcher } from './components/BuilderSessionSwitcher';

import { describeBuilderActivity } from '@qeda/ipc-contracts';
import { useBuilderPreview } from './hooks/use-builder-preview';
import {
  latestLocalUrl,
  type BuilderPreviewOwner,
} from '@qeda/ipc-contracts';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@qeda/ui/alert-dialog';
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@qeda/ui/resizable';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@qeda/ui/tabs';
import { useBuilderRuntime } from './hooks/use-builder-runtime';
import { useBuilderSession } from './hooks/use-builder-session';
import { useBuilderChanges } from './hooks/use-builder-changes';
import { useBuilderFiles } from './hooks/use-builder-files';
import { useBuilderModels } from './hooks/use-builder-models';
import { useBuilderAcpAgents } from './hooks/use-builder-acp-agents';
import { useBuilderCodeProjects } from './hooks/use-builder-code-projects';
import { useBuilderWorkspace } from './hooks/use-builder-workspace';
import { useBuilderSandboxPatchFailureToast } from './hooks/use-builder-sandbox-patch-failure';
import { useDefaultLayout } from 'react-resizable-panels';
import type { CodeProject } from '@qeda/ipc-contracts';

export interface BuilderPageProps {
  projectName?: string | null;
  activeProject?: {
    id: string;
    name: string;
    repo_path?: string | null;
  } | null;
  withScope?: (path: string) => string;
}

export default function BuilderPage({
  projectName = null,
  activeProject = null,
  withScope = (path) => path,
}: BuilderPageProps) {
  const navigate = useNavigate();
  const runtime = useBuilderRuntime();
  const builderSession = useBuilderSession();
  const builderChanges = useBuilderChanges(
    builderSession.session?.id,
    builderSession.events,
  );
  // Destructured so the callbacks depend on the stable functions the hook
  // memoizes, not on the object it rebuilds every render.
  const { keep: keepBuilderChanges, discard: discardBuilderChanges } =
    builderChanges;
  const builderFiles = useBuilderFiles(
    builderSession.session?.id,
    builderSession.events,
    // Discard can delete files without a tool event; Keep advances the review
    // baseline. Both should refresh the tree the same way a tool does.
    builderChanges.revision,
  );
  const builderModels = useBuilderModels(
    builderSession.session?.id,
    runtime.status?.engine !== 'acp',
  );
  const builderAcpAgents = useBuilderAcpAgents(
    runtime.status?.engine === 'acp',
  );
  const workspace = useBuilderWorkspace();
  const layout = useDefaultLayout({ id: 'qeda-builder-workspace-v1' });
  const {
    chooseWorkspace: chooseSessionWorkspace,
    createSession: createBuilderSession,
    detachSession: detachBuilderSession,
    stopSession: stopBuilderSession,
    sendPrompt: sendBuilderPrompt,
  } = builderSession;
  const setDraftPrompt = workspace.setPrompt;

  // `activeProject` is the project an agent would act on (explicit scope, else
  // the persisted default), while `projectName` is only the explicit scope — so
  // the chip stays quiet for a restored default, exactly as on other pages.
  const activeProjectId = activeProject?.id ?? null;
  const activeProjectName = activeProject?.name ?? projectName;
  const {
    codeProjects: projectCodebases,
    loading: codeProjectsLoading,
    busy: codeProjectsBusy,
    indexingId,
    error: codeProjectsError,
    register: registerCodeProject,
    provision: provisionCodeProjectAction,
    index: indexCodeProject,
  } = useBuilderCodeProjects(activeProjectId);

  const agentActivity = useMemo(
    () =>
      describeBuilderActivity(builderSession.events, builderSession.running),
    [builderSession.events, builderSession.running],
  );

  const preview = useBuilderPreview();

  // A sandbox workspace lives in E2B. Localhost URLs found in tool output point
  // inside the sandbox, not this machine, so they must never drive the iframe.
  const sandboxActive = builderSession.workspace?.sandbox === true;

  useBuilderSandboxPatchFailureToast();

  // The always-on half of the preview: a dev server the agent started inside a
  // turn announces its address in tool output, so the feed already knows about
  // it. No process of ours is needed to *detect* one — only to own one.
  const detectedUrl = useMemo(
    () => latestLocalUrl(builderSession.events),
    [builderSession.events],
  );

  // A live Qeda process wins; a detected address only fills the gap. The owner
  // follows the same rule, so the Stop control appears exactly when there is a
  // process we can actually stop.
  const qedaLive =
    preview.status.owner === 'qeda' &&
    (preview.status.state === 'starting' || preview.status.state === 'ready');
  const previewUrl = sandboxActive
    ? ''
    : ((qedaLive ? preview.status.url : null) ?? detectedUrl ?? '');
  const previewOwner: BuilderPreviewOwner | null = sandboxActive
    ? null
    : qedaLive
      ? 'qeda'
      : detectedUrl
        ? 'detected'
        : null;

  const [pendingWorkspaceSwitch, setPendingWorkspaceSwitch] = useState<{
    defaultPath?: string | null;
    codeProjectPath?: string;
  } | null>(null);
  const [confirmDiscardSession, setConfirmDiscardSession] = useState(false);

  // Only the folder the user picks in the dialog is ever bound; this just opens
  // the picker at the project's repo when there is one.
  const openWorkspace = useCallback(
    async (defaultPath?: string | null) => {
      const started = await chooseSessionWorkspace(
        defaultPath === null
          ? undefined
          : (defaultPath ?? activeProject?.repo_path ?? undefined),
        { runInSandbox: workspace.runInSandbox, agentId: workspace.acpAgent },
      );
      if (
        started?.workspace &&
        activeProject?.id &&
        !started.workspace.sandbox
      ) {
        await registerCodeProject(started.workspace.directory);
      }
      return started;
    },
    [
      chooseSessionWorkspace,
      activeProject?.repo_path,
      activeProject?.id,
      registerCodeProject,
      workspace.runInSandbox,
      workspace.acpAgent,
    ],
  );

  /**
   * Changing folders tears down the current session and its worktree, so ask
   * before doing it. A first session has no session yet and therefore goes
   * straight to the picker.
   */
  const chooseWorkspace = useCallback(
    async (defaultPath?: string | null) => {
      // The chat panel hands this callback straight to an onClick, so a click
      // can arrive here as a MouseEvent despite the narrower signature. Only a
      // real path (or an explicit "no default") should reach the picker.
      const target =
        typeof defaultPath === 'string' || defaultPath === null
          ? defaultPath
          : undefined;
      if (builderSession.session) {
        setPendingWorkspaceSwitch({ defaultPath: target });
        return null;
      }
      return openWorkspace(target);
    },
    [builderSession.session, openWorkspace],
  );

  /**
   * A first prompt is a one-shot start: confirm a folder, create the session,
   * then submit the draft the user already wrote. Cancelling the folder picker
   * (or failing to create a session) leaves the draft intact.
   */
  const startBuildFromPrompt = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || builderSession.creating) return;
      const started = await openWorkspace(undefined);
      if (!started) return;
      // The session exists now, so the draft has done its job. Clear it before
      // the prompt resolves: LocalBuilderSession's prompt() runs the whole turn
      // and would otherwise leave stale text in the composer while the agent
      // works. Restore it only if the send itself failed and the user has not
      // started a new draft.
      setDraftPrompt('');
      const sent = await sendBuilderPrompt(trimmed);
      if (!sent) {
        setDraftPrompt((current) => current || trimmed);
      }
    },
    [builderSession.creating, openWorkspace, sendBuilderPrompt, setDraftPrompt],
  );

  const openCodeProject = useCallback(
    (codeProject: CodeProject) => {
      if (builderSession.session) {
        setPendingWorkspaceSwitch({ codeProjectPath: codeProject.directory });
        return;
      }
      void createBuilderSession(codeProject.directory, {
        agentId: workspace.acpAgent,
      });
    },
    [builderSession.session, createBuilderSession, workspace.acpAgent],
  );

  const openCodeProjectTerminal = useCallback(
    async (codeProject: CodeProject) => {
      try {
        const terminal = await window.electron.ipc.invoke<{ id: string }>(
          'terminal:session-create',
          {
            title: `Terminal · ${codeProject.name}`,
            goal: '',
            cwd: codeProject.directory,
            project_id: activeProjectId,
          },
        );
        navigate(withScope(`/terminal/${terminal.id}`));
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : 'Could not open Terminal.',
        );
      }
    },
    [activeProjectId, navigate, withScope],
  );

  const provisionCodeProject = useCallback(
    async (input: {
      name: string;
      source: 'created' | 'clone';
      remoteUrl?: string;
    }) => {
      try {
        const parentDirectory = await window.electron.ipc.invoke<string | null>(
          'dialog:open-directory',
          { title: 'Choose where to put this codebase' },
        );
        if (!parentDirectory) return;
        const codeProject = await provisionCodeProjectAction({
          ...input,
          parentDirectory,
        });
        if (codeProject) {
          openCodeProject(codeProject);
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : 'Could not prepare codebase.',
        );
      }
    },
    [openCodeProject, provisionCodeProjectAction],
  );

  const linkExistingCodeProject = useCallback(
    async (defaultPath?: string | null) => {
      try {
        const directory = await window.electron.ipc.invoke<string | null>(
          'dialog:open-directory',
          {
            title: 'Choose an existing Git repository to link',
            ...(defaultPath ? { defaultPath } : {}),
          },
        );
        if (!directory) return;
        const linked = await registerCodeProject(directory);
        if (linked) {
          toast.success(
            `Linked ${linked.name} to ${activeProjectName ?? 'Project'}.`,
          );
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : 'Could not link repository.',
        );
      }
    },
    [activeProjectName, registerCodeProject],
  );

  const runCodeProjectIndex = useCallback(
    async (id: string) => {
      const result = await indexCodeProject(id);
      if (result) {
        toast.success(
          `Indexed ${result.indexedFiles} source files (${result.indexedChunks} chunks).`,
          {
            description: result.skippedFiles
              ? `${result.skippedFiles} ignored, binary, or oversized files were skipped.`
              : 'Source is now searchable in project-scoped AI conversations.',
          },
        );
      }
    },
    [indexCodeProject],
  );
  const [isCompact, setIsCompact] = useState(false);
  // The conversation is the primary surface; the canvas is where its results
  // are inspected. Compact widths therefore open on Chat, not Canvas.
  const [compactSurface, setCompactSurface] = useState<'chat' | 'canvas'>(
    'chat',
  );
  const [promptFocusSignal, setPromptFocusSignal] = useState(0);

  const focusConversation = useCallback(() => {
    if (isCompact) setCompactSurface('chat');
    setPromptFocusSignal((current) => current + 1);
  }, [isCompact]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const update = () => setIsCompact(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const keepChanges = useCallback(async () => {
    try {
      const paths = await keepBuilderChanges();
      if (paths.length === 0) {
        toast.info('Nothing to keep — the worktree matches its baseline.');
      } else {
        toast.success(
          `Applied ${paths.length} file${paths.length === 1 ? '' : 's'} to your repository.`,
          {
            description:
              'Your source tree is updated but not committed; commit when you are ready.',
          },
        );
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Could not apply the Builder changes.',
      );
    }
  }, [keepBuilderChanges]);

  const discardChanges = useCallback(async () => {
    try {
      await discardBuilderChanges();
      toast.success('Discarded Builder changes.', {
        description: 'The worktree is back to its last kept baseline.',
      });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Could not discard the Builder changes.',
      );
    }
  }, [discardBuilderChanges]);

  /**
   * Disconnect releases the live feed but keeps the worktree, its uncommitted
   * changes, and the persisted session row, so the next visit re-attaches.
   * Deleting the session is the explicit, confirmed Discard action below.
   */
  const disconnectSession = useCallback(async () => {
    const detached = await detachBuilderSession();
    if (detached) {
      toast.success('Builder session disconnected', {
        description:
          'Its worktree and uncommitted changes are kept. Open Builder again to re-attach.',
      });
    }
  }, [detachBuilderSession]);

  const chatPanel = (
    <BuilderChatPanel
      status={runtime.status}
      prompt={workspace.prompt}
      onPromptChange={workspace.setPrompt}
      workspace={builderSession.workspace}
      session={builderSession.session}
      events={builderSession.events}
      focusPromptSignal={promptFocusSignal}
      creatingSession={builderSession.creating}
      running={builderSession.running}
      sessionError={builderSession.error || codeProjectsError}
      pendingResponse={builderSession.pendingResponse}
      engine={runtime.status?.engine}
      acpAgents={builderAcpAgents.agents}
      acpAgent={builderSession.session?.acpAgent ?? workspace.acpAgent}
      acpAgentsLoading={builderAcpAgents.loading}
      onAcpAgentChange={workspace.setAcpAgent}
      models={builderModels.models}
      selectedModel={builderModels.selected}
      modelsLoading={builderModels.loading}
      modelSwitching={builderModels.switching}
      modelError={builderModels.error}
      onChooseWorkspace={chooseWorkspace}
      onModelChange={(value) => void builderModels.select(value)}
      onSend={builderSession.sendPrompt}
      onStartBuild={(text) => void startBuildFromPrompt(text)}
      onAbort={builderSession.abort}
      onDisconnectSession={() => void disconnectSession()}
      onDiscardSession={() => setConfirmDiscardSession(true)}
      onPermissionDecision={builderSession.replyPermission}
      onFormReply={builderSession.replyForm}
      runInSandbox={workspace.runInSandbox}
      onToggleSandbox={workspace.setRunInSandbox}
    />
  );

  const canvasPanel = (
    <BuilderCanvas
      surface={workspace.surface}
      viewport={workspace.viewport}
      onViewportChange={workspace.setViewport}
      previewUrl={previewUrl}
      previewOwner={previewOwner}
      // An IPC failure (for example "no session yet") has no status of its own,
      // so it takes the message slot rather than being swallowed.
      previewStatus={
        preview.error
          ? { ...preview.status, message: preview.error }
          : preview.status
      }
      previewStarting={preview.starting}
      previewStopping={preview.stopping}
      canStartPreview={Boolean(builderSession.workspace) && !sandboxActive}
      previewCommand={workspace.previewCommand}
      onPreviewCommandChange={workspace.setPreviewCommand}
      onStartPreview={(command) =>
        void preview.start(command ? { command } : {})
      }
      onStopPreview={() => void preview.stop()}
      onOpenExternal={preview.openExternal}
      selectedFilePath={workspace.selectedFilePath}
      onSelectFile={workspace.setSelectedFilePath}
      // A save changes the worktree without an agent tool event, so refresh
      // the tree and the Changes list through the same revision path Keep and
      // Discard use.
      onFileSaved={builderChanges.refresh}
      files={builderFiles.files}
      filesLoading={builderFiles.loading}
      agentActivity={agentActivity}
      onFocusConversation={focusConversation}
      events={builderSession.events}
      changes={builderChanges.changes}
      changesLoading={builderChanges.loading}
      keeping={builderChanges.keeping}
      discarding={builderChanges.discarding}
      workspace={builderSession.workspace}
      // Keep / Discard are wired through the changes hook so the diff list and
      // tree refresh after the operation instead of going stale.
      onKeepAll={
        builderSession.workspace?.worktreePath ? keepChanges : undefined
      }
      onDiscardAll={
        builderSession.workspace?.worktreePath ? discardChanges : undefined
      }
    />
  );

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background">
      <BuilderMainHeader
        projectName={activeProjectName}
        projectRepoPath={activeProject?.repo_path ?? null}
        projectId={activeProjectId}
        codeProjects={projectCodebases}
        codeProjectsLoading={codeProjectsLoading}
        codeProjectsBusy={codeProjectsBusy || builderSession.creating}
        indexingId={indexingId}
        workspace={builderSession.workspace}
        surface={workspace.surface}
        onSurfaceChange={workspace.setSurface}
        changesCount={builderChanges.changes.length}
        previewUrl={previewUrl || null}
        previewStarting={preview.starting}
        canStartPreview={Boolean(builderSession.workspace) && !sandboxActive}
        runtimeStatus={runtime.status}
        runtimeLoading={runtime.loading}
        onChooseWorkspace={(defaultPath) => void chooseWorkspace(defaultPath)}
        onLinkExistingCodeProject={(defaultPath) =>
          void linkExistingCodeProject(defaultPath)
        }
        onOpenCodeProject={openCodeProject}
        onOpenTerminal={(codeProject) =>
          void openCodeProjectTerminal(codeProject)
        }
        onProvisionCodeProject={(input) => void provisionCodeProject(input)}
        onIndexCodeProject={(id) => void runCodeProjectIndex(id)}
        onStartPreview={() =>
          void preview.start(
            workspace.previewCommand.trim()
              ? { command: workspace.previewCommand.trim() }
              : {},
          )
        }
        onOpenPreview={preview.openExternal}
        sessionSwitcher={<BuilderSessionSwitcher />}
      />

      {builderSession.restoring ? (
        <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground">
          Restoring your Builder workspace…
        </div>
      ) : isCompact ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <Tabs
            value={compactSurface}
            onValueChange={(value) =>
              setCompactSurface(value as 'chat' | 'canvas')
            }
            className="min-h-0 flex-1"
          >
            <TabsList variant="line" className="mx-3 h-9 shrink-0">
              <TabsTrigger value="chat">Chat</TabsTrigger>
              <TabsTrigger value="canvas">Canvas</TabsTrigger>
            </TabsList>
            <TabsContent value="chat" className="min-h-0 overflow-hidden">
              {chatPanel}
            </TabsContent>
            <TabsContent value="canvas" className="min-h-0 overflow-hidden">
              {canvasPanel}
            </TabsContent>
          </Tabs>
        </div>
      ) : (
        <ResizablePanelGroup
          orientation="horizontal"
          className="min-h-0 flex-1 overflow-hidden"
          {...layout}
        >
          {/* The conversation leads and the canvas is secondary: the agent
              loop is what does the work, and the Code/Preview/Changes tabs are
              where its output is reviewed. The split is still resizable, so a
              long editing pass can widen the canvas. */}
          <ResizablePanel
            id="builder-chat"
            defaultSize="46%"
            minSize="32%"
            maxSize="62%"
            className="min-h-0 min-w-0 overflow-hidden"
          >
            {chatPanel}
          </ResizablePanel>
          <ResizableHandle withHandle />
          <ResizablePanel
            id="builder-canvas"
            defaultSize="54%"
            minSize="38%"
            className="min-h-0 min-w-0 overflow-hidden"
          >
            {canvasPanel}
          </ResizablePanel>
        </ResizablePanelGroup>
      )}

      <AlertDialog
        open={pendingWorkspaceSwitch !== null}
        onOpenChange={(open) => {
          if (!open) setPendingWorkspaceSwitch(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Switch Builder workspace?</AlertDialogTitle>
            <AlertDialogDescription>
              This stops the current session and removes its isolated worktree.
              Any changes you have not kept will be discarded.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const pending = pendingWorkspaceSwitch;
                setPendingWorkspaceSwitch(null);
                if (pending?.codeProjectPath) {
                  void createBuilderSession(pending.codeProjectPath, {
                    runInSandbox: workspace.runInSandbox,
                    agentId: workspace.acpAgent,
                  });
                } else {
                  void openWorkspace(pending?.defaultPath);
                }
              }}
            >
              Switch workspace
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={confirmDiscardSession}
        onOpenChange={setConfirmDiscardSession}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this Builder session?</AlertDialogTitle>
            <AlertDialogDescription>
              This stops the session and deletes its isolated worktree. Any
              changes you have not kept will be lost. Use Disconnect instead to
              keep them for later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmDiscardSession(false);
                void stopBuilderSession();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Discard session
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
