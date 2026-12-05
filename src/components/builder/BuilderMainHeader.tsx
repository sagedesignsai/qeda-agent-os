import {
  Code2Icon,
  ExternalLinkIcon,
  GitCompareArrowsIcon,
  Globe2Icon,
  Loader2Icon,
  PlayIcon,
  TerminalSquareIcon,
  WandSparklesIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { BuilderCodebasePicker } from '@/components/builder/BuilderCodebasePicker';
import { Button } from '@/components/ui/button';
import { SidebarTrigger } from '@/components/ui/sidebar';
import type { BuilderSurface } from '@/hooks/use-builder-workspace';
import type { BuilderConnectionStatus } from '@/lib/builder/types';
import type { BuilderWorkspace } from '@/lib/builder/workspace';
import type { CodeProject } from '@/main/ipc/channels';

interface BuilderMainHeaderProps {
  projectName: string | null;
  projectRepoPath: string | null;
  projectId: string | null;
  codeProjects: CodeProject[];
  codeProjectsLoading: boolean;
  codeProjectsBusy: boolean;
  indexingId: string | null;
  workspace: BuilderWorkspace | null;
  surface: BuilderSurface;
  onSurfaceChange: (surface: BuilderSurface) => void;
  changesCount: number;
  previewUrl: string | null;
  previewStarting: boolean;
  canStartPreview: boolean;
  runtimeStatus: BuilderConnectionStatus | null;
  runtimeLoading: boolean;
  onChooseWorkspace: (defaultPath?: string | null) => void;
  onLinkExistingCodeProject: (defaultPath?: string | null) => void;
  onOpenCodeProject: (codeProject: CodeProject) => void;
  onOpenTerminal: (codeProject: CodeProject) => void;
  onProvisionCodeProject: (input: {
    name: string;
    source: 'created' | 'clone';
    remoteUrl?: string;
  }) => void;
  onIndexCodeProject: (codeProjectId: string) => void;
  onStartPreview: () => void;
  onOpenPreview: (url: string) => void;
  sessionSwitcher?: ReactNode;
}

const SURFACES: Array<{
  id: BuilderSurface;
  label: string;
  icon: typeof Globe2Icon;
}> = [
  { id: 'preview', label: 'Preview', icon: Globe2Icon },
  { id: 'code', label: 'Code', icon: Code2Icon },
  { id: 'changes', label: 'Changes', icon: GitCompareArrowsIcon },
  { id: 'console', label: 'Console', icon: TerminalSquareIcon },
];

export function BuilderMainHeader({
  projectName,
  projectRepoPath,
  projectId,
  codeProjects,
  codeProjectsLoading,
  codeProjectsBusy,
  indexingId,
  workspace,
  surface,
  onSurfaceChange,
  changesCount,
  previewUrl,
  previewStarting,
  canStartPreview,
  runtimeStatus,
  runtimeLoading,
  onChooseWorkspace,
  onLinkExistingCodeProject,
  onOpenCodeProject,
  onOpenTerminal,
  onProvisionCodeProject,
  onIndexCodeProject,
  onStartPreview,
  onOpenPreview,
  sessionSwitcher,
}: BuilderMainHeaderProps) {
  const runtimeConnected = runtimeStatus?.state === 'connected';
  const runtimeLabel = runtimeLoading
    ? 'Checking'
    : runtimeConnected
      ? 'Connected'
      : runtimeStatus?.state === 'unsupported'
        ? 'Unsupported'
        : runtimeStatus?.state === 'error'
          ? 'Error'
          : 'Offline';
  const runtimeDot = runtimeLoading
    ? 'bg-amber-400 animate-pulse'
    : runtimeConnected
      ? 'bg-emerald-400'
      : 'bg-muted-foreground/40';
  const previewLabel = previewUrl
    ? 'Open local preview'
    : canStartPreview
      ? 'Start local preview'
      : 'Choose a workspace first';

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border/60 bg-card/35 px-3 backdrop-blur-sm">
      <SidebarTrigger className="-ml-1 size-7 shrink-0 text-muted-foreground" />

      <div className="hidden shrink-0 items-center gap-1.5 min-[520px]:flex">
        <WandSparklesIcon className="size-4 text-primary" />
        <h1 className="text-sm font-semibold tracking-tight">Builder</h1>
      </div>

      <div className="flex min-w-0 flex-1 justify-center px-1">
        <BuilderCodebasePicker
          variant="command"
          workspace={workspace}
          canChoose={runtimeConnected && !runtimeLoading}
          projectName={projectName}
          projectRepoPath={projectRepoPath}
          projectId={projectId}
          codeProjects={codeProjects}
          codeProjectsLoading={codeProjectsLoading}
          codeProjectsBusy={codeProjectsBusy}
          indexingId={indexingId}
          onChooseWorkspace={onChooseWorkspace}
          onLinkExistingCodeProject={onLinkExistingCodeProject}
          onOpenCodeProject={onOpenCodeProject}
          onOpenTerminal={onOpenTerminal}
          onProvisionCodeProject={onProvisionCodeProject}
          onIndexCodeProject={onIndexCodeProject}
        />
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <div
          className="hidden shrink-0 items-center gap-1.5 px-1 text-xs text-muted-foreground xl:flex"
          title={runtimeStatus?.message ?? runtimeLabel}
          role="status"
        >
          <span className={`size-1.5 rounded-full ${runtimeDot}`} />
          <span>{runtimeLabel}</span>
        </div>

        <div
          role="group"
          aria-label="Builder surfaces"
          className="flex items-center gap-0.5 rounded-md border border-border/50 bg-background/45 p-0.5"
        >
          {SURFACES.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              type="button"
              size="icon-sm"
              variant={surface === id ? 'secondary' : 'ghost'}
              onClick={() => onSurfaceChange(id)}
              aria-label={
                id === 'changes' && changesCount > 0
                  ? `Changes surface, ${changesCount} changed files`
                  : `${label} surface`
              }
              aria-pressed={surface === id}
              title={label}
              className="rounded-sm"
            >
              <Icon className="size-3.5" />
              {id === 'changes' && changesCount > 0 && (
                <span className="ml-0.5 text-[10px] tabular-nums">
                  {changesCount}
                </span>
              )}
            </Button>
          ))}
        </div>

        {sessionSwitcher}

        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={previewLabel}
          title={previewLabel}
          disabled={!previewUrl && (!canStartPreview || previewStarting)}
          onClick={() =>
            previewUrl ? onOpenPreview(previewUrl) : onStartPreview()
          }
          className="text-muted-foreground hover:text-foreground"
        >
          {previewStarting && !previewUrl ? (
            <Loader2Icon className="size-3.5 animate-spin" />
          ) : previewUrl ? (
            <ExternalLinkIcon className="size-3.5" />
          ) : (
            <PlayIcon className="size-3.5" />
          )}
        </Button>
      </div>
    </header>
  );
}