/**
 * components/builder/BuilderCodebasePicker.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The codebase chooser for the Builder welcome composer and main-header command
 * bar. The Welcome view keeps its nested menu; the header exposes searchable
 * codebases and actions through a command popover.
 *
 * WHY A MENU AND NOT A PANEL
 * The previous shape put "Codebase for this build" in its own bordered panel
 * below the composer. That read as a *setup step to finish first*, when the
 * codebase is in fact a parameter of the send you are about to make — the same
 * way the model selector qualifies a Builder turn. Putting it in the footer
 * keeps one control next to the action it constrains, and lets the welcome view
 * drop a whole panel.
 *
 * ACTIONS ARE IMMEDIATE, NOT PENDING SELECTIONS
 * Picker entries launch a folder picker, open a linked codebase, or run a
 * project action. The header can guard session-changing actions with its
 * confirmation; this picker does not invent a separate pending-selection state.
 *
 * The details that do not fit in a menu — a folder name and a clone URL — open
 * in a dialog instead of being typed into a submenu, which keeps the menu
 * scannable and gives the inputs real labels and focus handling.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useState } from 'react';
import {
  AlertTriangleIcon,
  CheckIcon,
  ChevronDownIcon,
  CloudIcon,
  DatabaseIcon,
  FolderGit2Icon,
  FolderPlusIcon,
  GitBranchIcon,
  Loader2Icon,
  ShieldCheckIcon,
  TerminalIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import type { CodeProject } from '@/main/ipc/channels';
import type { BuilderWorkspace } from '@/lib/builder/workspace';

type ProvisionMode = 'created' | 'clone';

interface BuilderCodebasePickerProps {
  variant?: 'default' | 'command';
  workspace?: BuilderWorkspace | null;
  canChoose: boolean;
  projectName: string | null;
  projectRepoPath: string | null;
  projectId: string | null;
  codeProjects: CodeProject[];
  codeProjectsLoading: boolean;
  codeProjectsBusy: boolean;
  indexingId: string | null;
  onChooseWorkspace: (defaultPath?: string | null) => void;
  onLinkExistingCodeProject: (defaultPath?: string | null) => void;
  onOpenCodeProject: (codeProject: CodeProject) => void;
  onOpenTerminal: (codeProject: CodeProject) => void;
  onProvisionCodeProject: (input: {
    name: string;
    source: ProvisionMode;
    remoteUrl?: string;
  }) => void;
  onIndexCodeProject: (codeProjectId: string) => void;
}

export function BuilderCodebasePicker({
  variant = 'default',
  workspace = null,
  canChoose,
  projectName,
  projectRepoPath,
  projectId,
  codeProjects,
  codeProjectsLoading,
  codeProjectsBusy,
  indexingId,
  onChooseWorkspace,
  onLinkExistingCodeProject,
  onOpenCodeProject,
  onOpenTerminal,
  onProvisionCodeProject,
  onIndexCodeProject,
}: BuilderCodebasePickerProps) {
  const [dialogMode, setDialogMode] = useState<ProvisionMode | null>(null);
  const [name, setName] = useState('');
  const [remoteUrl, setRemoteUrl] = useState('');
  const [commandOpen, setCommandOpen] = useState(false);

  const openDialog = (mode: ProvisionMode) => {
    setName('');
    setRemoteUrl('');
    setDialogMode(mode);
  };

  const commandBar = variant === 'command';
  const triggerLabel = commandBar
    ? (workspace?.name ?? projectName ?? 'Choose a workspace')
    : projectRepoPath
      ? projectName || 'Project repo'
      : 'Choose codebase';

  const pickerButton = (
    <Button
      size="sm"
      variant="outline"
      disabled={!canChoose && !codeProjectsBusy}
      aria-label={
        commandBar
          ? `Choose Builder codebase, currently ${workspace?.name ?? projectName ?? 'none selected'}`
          : undefined
      }
      className={
        commandBar
          ? 'h-9 w-full max-w-[360px] min-w-0 justify-start gap-2 border-border/60 bg-background/60 px-2.5 text-left text-xs font-normal shadow-none'
          : 'h-7 min-w-0 max-w-[190px] gap-1.5 px-2 text-xs font-normal'
      }
      title={
        commandBar
          ? workspace?.directory ??
            (projectName
              ? `Project scope: ${projectName}`
              : 'Choose a project folder')
          : 'Pick the codebase Builder should build in'
      }
    >
      {(!commandBar && !canChoose) || codeProjectsBusy ? (
        <Loader2Icon className="size-3.5 shrink-0 animate-spin" />
      ) : (
        <FolderGit2Icon className="size-3.5 shrink-0 text-primary" />
      )}
      {commandBar ? (
        <span className="flex min-w-0 flex-1 items-center gap-1.5 leading-none">
          <span className="min-w-0 truncate font-medium text-foreground">
            {triggerLabel}
          </span>
          {workspace?.dirty && (
            <span className="shrink-0 rounded bg-amber-500/10 px-1 text-[10px] text-amber-700 dark:text-amber-300">
              {workspace.changedFileCount}
            </span>
          )}
        </span>
      ) : (
        <span className="truncate">{triggerLabel}</span>
      )}
      {commandBar && workspace && (
        <span
          className="hidden shrink-0 items-center gap-1 rounded border border-border/60 px-1.5 py-1 text-[10px] text-muted-foreground lg:flex"
          title={
            workspace.sandbox
              ? 'Changes are captured as a patch in an ephemeral sandbox.'
              : workspace.worktreePath
                ? 'Your source repository stays unchanged until you keep the changes.'
                : 'This legacy session works directly in the repository.'
          }
        >
          {workspace.sandbox ? (
            <CloudIcon className="size-3 text-primary" />
          ) : workspace.worktreePath ? (
            <ShieldCheckIcon className="size-3 text-emerald-600" />
          ) : (
            <AlertTriangleIcon className="size-3 text-amber-600" />
          )}
          {workspace.sandbox
            ? 'Sandbox'
            : workspace.worktreePath
              ? 'Isolated'
              : 'Direct'}
        </span>
      )}
      <ChevronDownIcon className="size-3 shrink-0 opacity-60" />
    </Button>
  );

  const runCommand = (action: () => void) => {
    setCommandOpen(false);
    action();
  };

  return (
    <>
      {commandBar ? (
        <Popover open={commandOpen} onOpenChange={setCommandOpen}>
          <PopoverTrigger asChild>{pickerButton}</PopoverTrigger>
          <PopoverContent
            align="center"
            side="bottom"
            className="w-[min(36rem,calc(100vw-2rem))] overflow-hidden p-1"
          >
            <Command>
              <CommandInput
                aria-label="Search codebases or actions"
                placeholder="Search codebases or actions..."
              />
              <CommandList>
                <CommandEmpty>No matching codebases or actions.</CommandEmpty>
                {projectRepoPath && (
                  <CommandGroup heading="Project repository">
                    <CommandItem
                      value={`Use ${projectName ?? 'Project'} repository ${projectRepoPath}`}
                      keywords={[projectName ?? '', projectRepoPath]}
                      onSelect={() =>
                        runCommand(() => onChooseWorkspace(projectRepoPath))
                      }
                    >
                      <FolderGit2Icon />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-medium">
                          Use {projectName ?? 'Project'} repository
                        </span>
                        <span className="truncate font-mono text-xs text-muted-foreground">
                          {projectRepoPath}
                        </span>
                      </span>
                      {workspace?.directory === projectRepoPath && (
                        <CheckIcon className="ml-auto size-3.5 text-primary" />
                      )}
                    </CommandItem>
                  </CommandGroup>
                )}

                {projectId && (
                  <CommandGroup heading="Codebases in this project">
                    {codeProjectsLoading ? (
                      <CommandItem value="Loading codebases" disabled>
                        <Loader2Icon className="animate-spin" />
                        Loading codebases...
                      </CommandItem>
                    ) : codeProjects.length > 0 ? (
                      codeProjects.flatMap((codeProject) => [
                        <CommandItem
                          key={`${codeProject.id}-build`}
                          value={`Build in ${codeProject.name} ${codeProject.directory}`}
                          keywords={[codeProject.name, codeProject.directory]}
                          onSelect={() =>
                            runCommand(() => onOpenCodeProject(codeProject))
                          }
                        >
                          <FolderGit2Icon />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate font-medium">
                              Build in {codeProject.name}
                            </span>
                            <span className="truncate font-mono text-xs text-muted-foreground">
                              {codeProject.directory}
                            </span>
                          </span>
                          <IndexBadge codeProject={codeProject} />
                          {workspace?.directory === codeProject.directory && (
                            <CheckIcon className="size-3.5 text-primary" />
                          )}
                        </CommandItem>,
                        <CommandItem
                          key={`${codeProject.id}-terminal`}
                          value={`Open ${codeProject.name} in Terminal ${codeProject.directory}`}
                          keywords={[
                            codeProject.name,
                            codeProject.directory,
                            'terminal',
                          ]}
                          onSelect={() =>
                            runCommand(() => onOpenTerminal(codeProject))
                          }
                        >
                          <TerminalIcon />
                          <span>Open {codeProject.name} in Terminal</span>
                        </CommandItem>,
                        <CommandItem
                          key={`${codeProject.id}-index`}
                          value={`${codeProject.index_status === 'ready' ? 'Re-index' : 'Index source'} ${codeProject.name} ${codeProject.directory}`}
                          keywords={[
                            codeProject.name,
                            codeProject.directory,
                            'index search',
                          ]}
                          disabled={indexingId !== null || codeProjectsBusy}
                          onSelect={() =>
                            runCommand(() => onIndexCodeProject(codeProject.id))
                          }
                        >
                          {indexingId === codeProject.id ? (
                            <Loader2Icon className="animate-spin" />
                          ) : (
                            <DatabaseIcon />
                          )}
                          <span>
                            {codeProject.index_status === 'ready'
                              ? `Re-index ${codeProject.name} · ${codeProject.indexed_files} files`
                              : `Index ${codeProject.name} for search`}
                          </span>
                        </CommandItem>,
                      ])
                    ) : (
                      <CommandItem value="No codebases linked yet" disabled>
                        No codebases linked yet.
                      </CommandItem>
                    )}
                  </CommandGroup>
                )}

                <CommandGroup heading="Actions">
                  {projectId && (
                    <CommandItem
                      value="Link an existing repository"
                      onSelect={() =>
                        runCommand(() => onLinkExistingCodeProject())
                      }
                    >
                      <FolderGit2Icon />
                      Link an existing repository...
                    </CommandItem>
                  )}
                  <CommandItem
                    value="Choose a folder"
                    onSelect={() =>
                      runCommand(() => onChooseWorkspace(null))
                    }
                  >
                    <FolderGit2Icon />
                    Choose a folder...
                  </CommandItem>
                  <CommandItem
                    value="New project"
                    onSelect={() => runCommand(() => openDialog('created'))}
                  >
                    <FolderPlusIcon />
                    New project...
                  </CommandItem>
                  <CommandItem
                    value="Clone a repository"
                    onSelect={() => runCommand(() => openDialog('clone'))}
                  >
                    <GitBranchIcon />
                    Clone a repository...
                  </CommandItem>
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>{pickerButton}</DropdownMenuTrigger>

          <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuLabel>Codebase for this build</DropdownMenuLabel>

          {projectRepoPath && (
            <DropdownMenuItem
              onSelect={() => onChooseWorkspace(projectRepoPath)}
              className="flex-col items-start gap-0.5 py-2"
            >
              <span className="flex w-full items-center gap-2">
                <FolderGit2Icon className="size-3.5 shrink-0 text-primary" />
                <span className="truncate font-medium">
                  {projectName || 'Use Project repo'}
                </span>
                <CheckIcon className="ml-auto size-3.5 shrink-0 text-primary" />
              </span>
              <span className="w-full truncate pl-5.5 font-mono text-xs text-muted-foreground">
                {projectRepoPath}
              </span>
            </DropdownMenuItem>
          )}

          {projectId && (
            <>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <FolderGit2Icon className="size-3.5" />
                  <span>Codebases in this Project</span>
                  {codeProjectsLoading && (
                    <Loader2Icon className="ml-auto size-3 animate-spin" />
                  )}
                  {!codeProjectsLoading && codeProjects.length > 0 && (
                    <span className="ml-auto text-xs text-muted-foreground">
                      {codeProjects.length}
                    </span>
                  )}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-64">
                  {codeProjects.length === 0 ? (
                    <p className="px-2 py-1.5 text-xs text-muted-foreground">
                      {codeProjectsLoading
                        ? 'Loading…'
                        : 'No codebases linked yet.'}
                    </p>
                  ) : (
                    codeProjects.map((codeProject) => (
                      <DropdownMenuSub key={codeProject.id}>
                        <DropdownMenuSubTrigger className="flex-col items-start gap-0.5 py-1.5 data-[state=open]:bg-transparent">
                          <span className="flex w-full items-center gap-2">
                            <span className="truncate font-medium">
                              {codeProject.name}
                            </span>
                            <IndexBadge codeProject={codeProject} />
                          </span>
                          <span className="w-full truncate pl-5.5 font-mono text-xs text-muted-foreground">
                            {codeProject.directory}
                          </span>
                        </DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="w-60">
                          <DropdownMenuItem
                            onSelect={() => onOpenCodeProject(codeProject)}
                          >
                            <FolderGit2Icon className="size-3.5" />
                            Build in this codebase
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => onOpenTerminal(codeProject)}
                          >
                            <TerminalIcon className="size-3.5" />
                            Open in Terminal
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            disabled={indexingId !== null || codeProjectsBusy}
                            onSelect={() => onIndexCodeProject(codeProject.id)}
                          >
                            {indexingId === codeProject.id ? (
                              <Loader2Icon className="size-3.5 animate-spin" />
                            ) : (
                              <DatabaseIcon className="size-3.5" />
                            )}
                            {codeProject.index_status === 'ready'
                              ? `Re-index · ${codeProject.indexed_files} files`
                              : 'Index source for search'}
                          </DropdownMenuItem>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    ))
                  )}
                </DropdownMenuSubContent>
              </DropdownMenuSub>

              <DropdownMenuItem onSelect={() => onLinkExistingCodeProject()}>
                <FolderGit2Icon className="size-3.5" />
                Link an existing repository…
              </DropdownMenuItem>
            </>
          )}

          <DropdownMenuSeparator />

          <DropdownMenuItem onSelect={() => onChooseWorkspace(null)}>
            <FolderGit2Icon className="size-3.5" />
            Choose a folder…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openDialog('created')}>
            <FolderPlusIcon className="size-3.5" />
            New project…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => openDialog('clone')}>
            <GitBranchIcon className="size-3.5" />
            Clone a repository…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    )}

      <ProvisionDialog
        mode={dialogMode}
        busy={codeProjectsBusy}
        name={name}
        remoteUrl={remoteUrl}
        onNameChange={setName}
        onRemoteUrlChange={setRemoteUrl}
        onOpenChange={(open) => {
          if (!open) setDialogMode(null);
        }}
        onSubmit={(submittedName) => {
          setDialogMode(null);
          onProvisionCodeProject({
            name: submittedName,
            source: dialogMode === 'clone' ? 'clone' : 'created',
            ...(dialogMode === 'clone' ? { remoteUrl: remoteUrl.trim() } : {}),
          });
        }}
      />
    </>
  );
}

function IndexBadge({ codeProject }: { codeProject: CodeProject }) {
  if (codeProject.index_status === 'ready') {
    return (
      <span className="ml-auto shrink-0 text-[10px] text-emerald-600 dark:text-emerald-400">
        indexed {codeProject.indexed_files}
      </span>
    );
  }
  if (codeProject.index_status === 'error') {
    return (
      <span className="ml-auto shrink-0 text-[10px] text-amber-600 dark:text-amber-400">
        index failed
      </span>
    );
  }
  return null;
}

function ProvisionDialog({
  mode,
  busy,
  name,
  remoteUrl,
  onNameChange,
  onRemoteUrlChange,
  onOpenChange,
  onSubmit,
}: {
  mode: ProvisionMode | null;
  busy: boolean;
  name: string;
  remoteUrl: string;
  onNameChange: (value: string) => void;
  onRemoteUrlChange: (value: string) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string) => void;
}) {
  const cloning = mode === 'clone';
  const canSubmit =
    !busy &&
    name.trim().length > 0 &&
    (!cloning || remoteUrl.trim().length > 0);

  return (
    <Dialog open={mode !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {cloning ? 'Clone a repository' : 'Create a new project'}
          </DialogTitle>
          <DialogDescription>
            {cloning
              ? 'Builder clones into a staging folder and moves it into place only once it succeeds.'
              : 'Builder creates the folder and initializes Git with an initial commit.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor="builder-codebase-name"
              className="text-xs font-medium"
            >
              Folder name
            </label>
            <Input
              id="builder-codebase-name"
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              placeholder="my-app"
              autoComplete="off"
            />
          </div>

          {cloning && (
            <div className="space-y-1.5">
              <label
                htmlFor="builder-codebase-remote"
                className="text-xs font-medium"
              >
                HTTPS or SSH Git URL
              </label>
              <Input
                id="builder-codebase-remote"
                value={remoteUrl}
                onChange={(event) => onRemoteUrlChange(event.target.value)}
                placeholder="https://github.com/org/repo.git"
                autoComplete="url"
              />
              <p className="text-xs text-muted-foreground">
                Embedded credentials are rejected. Private repositories use your
                existing SSH agent or credential helper.
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!canSubmit} onClick={() => onSubmit(name.trim())}>
            {cloning ? 'Clone…' : 'Create…'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
