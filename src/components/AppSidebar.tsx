/**
 * components/AppSidebar.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The application rail, built on the shadcn `Sidebar` primitives.
 *
 * It is a two-level menu so there is never a second sidebar on screen:
 *
 *   Header (always visible): brand / Autonomous HUD toggle + pinned Search (⌘K)
 *   Level 1 — Main menu: grouped navigation (Workspace, Knowledge,
 *             Build & Outreach, collapsible Studio & Media) + Recent chats.
 *             "New chat" lives as an inline action on Chat & Research and in
 *             the Chat section submenu.
 *   Level 2 — Section submenu, auto-selected from the route:
 *             /chat*      → conversation list  (ChatMenu)
 *             /workspace* → notebook/page tree (WorkspaceMenu)
 *             /projects*  → project list       (ProjectsMenu)
 *             /documents* → document list      (DocumentsMenu)
 *             /terminal*  → session list       (TerminalMenu)
 *   Footer (always visible): now-playing / focus players when active,
 *             project switcher, clickable model readout, and a single
 *             Settings + Theme utility row.
 *
 * Each submenu has a shared "Main menu" row that returns to Level 1 for the
 * current location. While the rail is collapsed to icons it always shows
 * Level 1 with subtle group dividers so every route stays one click away.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from '@/components/ui/sidebar';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { ThemeToggle } from '@/components/chat/ThemeToggle';
import { ChatMenu } from '@/components/sidebar/ChatMenu';
import { ProjectsMenu } from '@/components/sidebar/ProjectsMenu';
import { DocumentsMenu } from '@/components/sidebar/DocumentsMenu';
import { WorkspaceMenu } from '@/components/sidebar/WorkspaceMenu';
import { QedaLogomark } from '@/components/QedaLogo';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  MessageSquareIcon,
  SettingsIcon,
  SearchIcon,
  PlusIcon,
  SparklesIcon,
  TerminalIcon,
  CheckSquareIcon,
  FolderKanbanIcon,
  ChevronsUpDownIcon,
  ChevronRightIcon,
  CheckIcon,
  FileTextIcon,
  NotebookIcon,
  VideoIcon,
  AudioLinesIcon,
  WandSparklesIcon,
  Share2Icon,
  BoxIcon,
  PenToolIcon,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useProjects } from '@/hooks/use-projects';
import { useProjectScope } from '@/hooks/use-project-scope';
import { useIpcEvent } from '@/hooks/use-ipc';
import { projectIcon } from '@/components/projects/ProjectCard';
import type { Project } from '@/main/ipc/channels';
import { TerminalMenu } from '@/components/sidebar/TerminalMenu';
import { SidebarMusicPlayer } from '@/components/music/SidebarMusicPlayer';
import { SidebarFocusPlayer } from '@/components/focus/SidebarFocusPlayer';
import { useAutonomousStore } from '@/stores/autonomous-store';

const STATUS_DOT: Record<string, string> = {
  active: 'bg-emerald-500',
  paused: 'bg-amber-500',
  done: 'bg-sky-500',
  archived: 'bg-zinc-500',
};

interface RecentSession {
  id: string;
  title: string;
}

interface AppSidebarProps {
  onOpenCommandPalette: () => void;
  onOpenSettings: () => void;
}

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  quickActionLabel?: string;
}

type NavGroupId = 'workspace' | 'knowledge' | 'build' | 'studio';

interface NavGroup {
  id: NavGroupId;
  label: string;
  collapsible: boolean;
  defaultOpen: boolean;
  items: NavItem[];
}

const SIDEBAR_GROUPS_STORAGE_KEY = 'qeda.sidebar.groups.v1';

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'workspace',
    label: 'Workspace',
    collapsible: false,
    defaultOpen: true,
    items: [
      {
        to: '/chat',
        label: 'Chat & Research',
        icon: MessageSquareIcon,
        quickActionLabel: 'New chat',
      },
      { to: '/projects', label: 'Projects', icon: FolderKanbanIcon },
      { to: '/tasks', label: 'Tasks', icon: CheckSquareIcon },
    ],
  },
  {
    id: 'knowledge',
    label: 'Knowledge',
    collapsible: true,
    defaultOpen: true,
    items: [
      { to: '/workspace', label: 'Notebooks', icon: NotebookIcon },
      { to: '/documents', label: 'Documents', icon: FileTextIcon },
    ],
  },
  {
    id: 'build',
    label: 'Build & Outreach',
    collapsible: true,
    defaultOpen: true,
    items: [
      { to: '/builder', label: 'Builder', icon: WandSparklesIcon },
      { to: '/terminal', label: 'Terminal', icon: TerminalIcon },
      // The social presence coach helps users build their online presence step by step.
      { to: '/presence', label: 'Presence', icon: Share2Icon },
    ],
  },
  {
    id: 'studio',
    label: 'Studio & Media',
    collapsible: true,
    defaultOpen: false,
    items: [
      { to: '/studio', label: 'Showcase Studio', icon: VideoIcon },
      // Motion renders staged 3D hero shots; Showcase Studio captures real footage.
      { to: '/motion', label: 'Motion', icon: BoxIcon },
      // Nova Trace is Motion's 2D sibling: SVG elements and keyframe tracks.
      { to: '/trace', label: 'Trace', icon: PenToolIcon },
      { to: '/music', label: 'Music', icon: AudioLinesIcon },
    ],
  },
];

const DEFAULT_GROUP_OPEN: Record<NavGroupId, boolean> = {
  workspace: true,
  knowledge: true,
  build: true,
  studio: false,
};

function loadGroupOpenState(): Record<NavGroupId, boolean> {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GROUP_OPEN };
    const parsed = JSON.parse(raw) as Partial<Record<NavGroupId, boolean>>;
    return { ...DEFAULT_GROUP_OPEN, ...parsed };
  } catch {
    return { ...DEFAULT_GROUP_OPEN };
  }
}

function isRouteActive(pathname: string, to: string): boolean {
  return pathname === to || pathname.startsWith(`${to}/`);
}

/** Which section submenu a pathname belongs to, if any. */
function sectionOf(
  pathname: string,
): 'chat' | 'terminal' | 'projects' | 'documents' | 'workspace' | null {
  if (pathname === '/chat' || pathname.startsWith('/chat/')) return 'chat';
  if (pathname === '/projects' || pathname.startsWith('/projects/')) {
    return 'projects';
  }
  if (pathname === '/workspace' || pathname.startsWith('/workspace/')) {
    return 'workspace';
  }
  if (pathname === '/documents' || pathname.startsWith('/documents/')) {
    return 'documents';
  }
  if (pathname === '/terminal' || pathname.startsWith('/terminal/'))
    return 'terminal';
  return null;
}

export function AppSidebar({
  onOpenCommandPalette,
  onOpenSettings,
}: AppSidebarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { state } = useSidebar();
  const collapsed = state === 'collapsed';

  // The pathname at which the user last asked for the main menu. Comparing it
  // to the current pathname means navigating away naturally re-opens the
  // section submenu, without needing an effect.
  const [showMainAt, setShowMainAt] = useState<string | null>(null);
  const [groupOpen, setGroupOpen] = useState<Record<NavGroupId, boolean>>(
    loadGroupOpenState,
  );
  const [recents, setRecents] = useState<RecentSession[]>([]);
  const [provider, setProvider] = useState<string>('');
  const [model, setModel] = useState<string>('');

  const handleToggleGroup = (id: NavGroupId, open: boolean) => {
    setGroupOpen((prev) => {
      const next = { ...prev, [id]: open };
      try {
        window.localStorage.setItem(
          SIDEBAR_GROUPS_STORAGE_KEY,
          JSON.stringify(next),
        );
      } catch {
        // Ignore storage errors in restricted environments.
      }
      return next;
    });
  };

  const {
    projectId: queryProjectId,
    clear: clearScope,
    withScope,
    activeProjectId: resolvedProjectId,
    activeProjectName: resolvedProjectName,
  } = useProjectScope();
  const { projects } = useProjects();

  const routeProjectId = location.pathname.startsWith('/projects/')
    ? location.pathname.split('/')[2]
    : null;

  const activeProjectId = queryProjectId || routeProjectId || null;
  const activeProject = activeProjectId
    ? (projects.find((p) => p.id === activeProjectId) ?? null)
    : null;

  /**
   * True only when there is genuinely nothing: no scope AND no remembered
   * project. This is the state where the copilot cannot resolve a repository,
   * and the only one that earns attention colour in the rail. A remembered
   * default keeps the neutral treatment because it is the normal case.
   */
  const hasNoProjectAtAll = !activeProject && !resolvedProjectId;

  const withCurrentProjectScope = (path: string) => withScope(path);

  const handleSelectProject = (projectToSelect: Project | null) => {
    // Selecting a project also makes it the persisted default, so a fresh launch
    // returns to where the user was working. This is deliberately separate from
    // the `?project=` scope below: that is a temporary per-surface lens, this is
    // "what I was last doing". Clearing the scope does NOT clear the default —
    // pick "All Projects" for that.
    void window.electron.ipc.invoke('settings:set-active-project', {
      projectId: projectToSelect?.id ?? null,
      explicitlyAllProjects: projectToSelect === null,
    });

    if (!projectToSelect) {
      clearScope();
    } else {
      if (location.pathname.startsWith('/projects')) {
        navigate(`/projects/${projectToSelect.id}`);
      } else {
        const params = new URLSearchParams(location.search);
        params.set('project', projectToSelect.id);
        navigate(`${location.pathname}?${params.toString()}`);
      }
    }
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const sessions =
          await window.electron.ipc.invoke<RecentSession[]>('sessions:list');
        if (!cancelled) setRecents((sessions ?? []).slice(0, 5));
      } catch {
        // Recents are best-effort.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

  // The footer readout must track the active model. Fetching once on mount was
  // not enough: the Settings dialog mounts after this component and saves
  // without touching this state, so the label went stale until a remount.
  const loadModel = useCallback(async () => {
    try {
      const s = await window.electron.ipc.invoke<{
        activeProvider?: string;
        activeModel?: string;
      }>('settings:get');
      setProvider(s?.activeProvider ?? '');
      setModel(s?.activeModel ?? '');
    } catch {
      setProvider('');
      setModel('');
    }
  }, []);

  useEffect(() => {
    void loadModel();
  }, [loadModel]);

  useIpcEvent(
    'settings:changed',
    () => {
      void loadModel();
    },
    [loadModel],
  );

  const section = sectionOf(location.pathname);
  const view =
    collapsed || !section || showMainAt === location.pathname
      ? 'main'
      : section;

  const { overlayOpen, toggleOverlay, status } = useAutonomousStore();
  const isAutonomousActive = status.running && !status.paused;

  // Starting a chat only navigates: the session is created by the first
  // message, so bailing out here leaves no empty conversation behind.
  const handleNewChat = () => {
    setShowMainAt(null);
    navigate(withCurrentProjectScope('/chat'));
  };

  return (
    <Sidebar variant="floating" collapsible="icon" data-tour="sidebar-rail">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              onClick={(e) => {
                e.preventDefault();
                toggleOverlay();
              }}
              className="group/brand cursor-pointer"
              title={isAutonomousActive ? 'Autonomous Operator Active (Click to toggle HUD)' : 'Toggle Autonomous Operator HUD'}
            >
              <div
                className={cn(
                  'relative flex size-8 shrink-0 items-center justify-center rounded-lg bg-card border border-border/70 text-foreground shadow-sm group-hover/brand:border-primary/50 group-hover/brand:bg-accent/40 transition-all',
                  isAutonomousActive && 'border-emerald-500/60 ring-2 ring-emerald-500/20 shadow-emerald-500/10',
                  overlayOpen && 'border-primary ring-2 ring-primary/20',
                )}
              >
                <QedaLogomark
                  size={16}
                  ringClassName={isAutonomousActive ? 'text-emerald-400' : 'text-foreground'}
                  boltClassName={isAutonomousActive ? 'text-emerald-300' : 'text-sky-400 group-hover/brand:text-amber-400'}
                  animated
                />
                {isAutonomousActive && (
                  <span className="absolute -top-1 -right-1 flex size-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full size-2.5 bg-emerald-500" />
                  </span>
                )}
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-bold tracking-tight text-foreground flex items-center gap-1.5">
                  Qeda
                  {isAutonomousActive && (
                    <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  )}
                </span>
                <span className="truncate text-xs text-sidebar-foreground/70">
                  {isAutonomousActive ? 'Self-Driving' : 'Agent OS'}
                </span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              variant="outline"
              tooltip="Search (⌘K)"
              data-tour="search-button"
              onClick={onOpenCommandPalette}
              className="bg-sidebar-accent/30 text-sidebar-foreground/80 hover:text-sidebar-foreground"
            >
              <SearchIcon />
              <span>Search…</span>
              <kbd className="ml-auto rounded border border-sidebar-border bg-sidebar-accent/50 px-1 font-mono text-[10px] text-sidebar-foreground/70">
                ⌘K
              </kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      {view === 'main' && (
        <SidebarContent>
          {NAV_GROUPS.map((group, index) => {
            const hasActiveItem = group.items.some((item) =>
              isRouteActive(location.pathname, item.to),
            );
            const isOpen =
              collapsed ||
              !group.collapsible ||
              hasActiveItem ||
              groupOpen[group.id];

            const renderItems = () => (
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map(({ to, label, icon: Icon, quickActionLabel }) => {
                    const isActive = isRouteActive(location.pathname, to);
                    return (
                      <SidebarMenuItem key={to}>
                        <SidebarMenuButton
                          asChild
                          size="sm"
                          isActive={isActive}
                          tooltip={label}
                        >
                          <Link
                            to={
                              to !== '/projects'
                                ? withCurrentProjectScope(to)
                                : to
                            }
                            onClick={() => setShowMainAt(null)}
                          >
                            <Icon />
                            <span>{label}</span>
                          </Link>
                        </SidebarMenuButton>
                        {quickActionLabel && (
                          <SidebarMenuAction
                            title={quickActionLabel}
                            aria-label={quickActionLabel}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleNewChat();
                            }}
                            className="text-muted-foreground hover:text-foreground"
                          >
                            <PlusIcon />
                          </SidebarMenuAction>
                        )}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            );

            return (
              <Fragment key={group.id}>
                {index > 0 && (
                  <SidebarSeparator className="my-1 hidden group-data-[collapsible=icon]:block" />
                )}
                {group.collapsible && !collapsed ? (
                  <Collapsible
                    open={isOpen}
                    onOpenChange={(open) => handleToggleGroup(group.id, open)}
                  >
                    <SidebarGroup className="py-1">
                      <SidebarGroupLabel
                        asChild
                        className="h-6 px-2 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/55 hover:text-sidebar-foreground/85 transition-colors"
                      >
                        <CollapsibleTrigger className="flex w-full items-center justify-between cursor-pointer">
                          <span>{group.label}</span>
                          <ChevronRightIcon
                            className={cn(
                              'size-3 text-sidebar-foreground/50 transition-transform duration-150',
                              isOpen && 'rotate-90',
                            )}
                          />
                        </CollapsibleTrigger>
                      </SidebarGroupLabel>
                      <CollapsibleContent>{renderItems()}</CollapsibleContent>
                    </SidebarGroup>
                  </Collapsible>
                ) : (
                  <SidebarGroup className="py-1">
                    <SidebarGroupLabel className="h-6 px-2 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/55">
                      {group.label}
                    </SidebarGroupLabel>
                    {renderItems()}
                  </SidebarGroup>
                )}
              </Fragment>
            );
          })}

          {recents.length > 0 && (
            <SidebarGroup className="py-1 group-data-[collapsible=icon]:hidden">
              <SidebarGroupLabel className="h-6 px-2 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/55">
                Recent
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {recents.map((session) => (
                    <SidebarMenuItem key={session.id}>
                      <SidebarMenuButton
                        size="sm"
                        tooltip={session.title || 'Untitled'}
                        onClick={() => {
                          setShowMainAt(null);
                          navigate(
                            withCurrentProjectScope(`/chat/${session.id}`),
                          );
                        }}
                      >
                        <MessageSquareIcon />
                        <span>{session.title || 'Untitled'}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}
        </SidebarContent>
      )}

      {view === 'chat' && (
        <ChatMenu onBack={() => setShowMainAt(location.pathname)} />
      )}

      {view === 'terminal' && (
        <TerminalMenu onBack={() => setShowMainAt(location.pathname)} />
      )}

      {view === 'projects' && (
        <ProjectsMenu onBack={() => setShowMainAt(location.pathname)} />
      )}

      {view === 'workspace' && (
        <WorkspaceMenu onBack={() => setShowMainAt(location.pathname)} />
      )}

      {view === 'documents' && (
        <DocumentsMenu onBack={() => setShowMainAt(location.pathname)} />
      )}

      <SidebarFooter>
        <SidebarFocusPlayer />
        <SidebarMusicPlayer />

        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  size="sm"
                  title={
                    activeProject
                      ? `Project: ${activeProject.name}`
                      : hasNoProjectAtAll
                        ? 'No project selected. The copilot cannot read your code or files until you pick one.'
                        : resolvedProjectName
                          ? `Scoped to all projects. Agents use "${resolvedProjectName}" (your last project).`
                          : 'Project: All Projects'
                  }
                  className={cn(
                    'w-full justify-between gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors',
                    activeProject
                      ? 'border border-primary/25 bg-primary/10 text-foreground hover:bg-primary/15'
                      : 'border border-border/40 bg-sidebar-accent/30 text-sidebar-foreground/80 hover:bg-sidebar-accent/70',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    {activeProject ? (
                      <span
                        className={cn(
                          'size-2 shrink-0 rounded-full',
                          STATUS_DOT[activeProject.status] ?? 'bg-primary',
                        )}
                        style={
                          activeProject.color
                            ? { backgroundColor: activeProject.color }
                            : undefined
                        }
                      />
                    ) : (
                      <FolderKanbanIcon
                        className={cn(
                          'size-3.5 shrink-0',
                          hasNoProjectAtAll
                            ? 'text-amber-500'
                            : 'text-muted-foreground',
                        )}
                      />
                    )}
                    <span className="shrink-0 font-medium text-[11px] text-muted-foreground group-data-[collapsible=icon]:hidden">
                      Project:
                    </span>
                    <span
                      className={cn(
                        'truncate text-[11px] group-data-[collapsible=icon]:hidden',
                        hasNoProjectAtAll
                          ? 'font-semibold text-amber-600 dark:text-amber-500'
                          : 'font-semibold',
                      )}
                    >
                      {activeProject
                        ? activeProject.name
                        : hasNoProjectAtAll
                          ? 'No project'
                          : 'All Projects'}
                    </span>
                  </div>
                  <ChevronsUpDownIcon className="size-3 shrink-0 text-muted-foreground/70 group-data-[collapsible=icon]:hidden" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>

              <DropdownMenuContent
                align="start"
                side={collapsed ? 'right' : 'top'}
                className="w-56"
                onCloseAutoFocus={(e) => e.preventDefault()}
              >
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  Active Project
                </DropdownMenuLabel>
                <DropdownMenuItem
                  onClick={() => handleSelectProject(null)}
                  className="flex items-center justify-between text-xs cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <FolderKanbanIcon className="size-3.5 text-muted-foreground" />
                    <span>All Projects (Global)</span>
                  </div>
                  {!activeProject && (
                    <CheckIcon className="size-3.5 text-primary" />
                  )}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {projects.filter((p) => p.status !== 'archived').length ===
                0 ? (
                  <div className="px-2 py-1.5 text-xs text-muted-foreground">
                    No projects created yet
                  </div>
                ) : (
                  projects
                    .filter((p) => p.status !== 'archived')
                    .map((p) => {
                      const Icon = projectIcon(p.icon);
                      const isSelected = activeProject?.id === p.id;
                      return (
                        <DropdownMenuItem
                          key={p.id}
                          onClick={() => handleSelectProject(p)}
                          className="flex items-center justify-between text-xs cursor-pointer"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={cn(
                                'size-2 shrink-0 rounded-full',
                                STATUS_DOT[p.status] ?? 'bg-primary',
                              )}
                              style={
                                p.color
                                  ? { backgroundColor: p.color }
                                  : undefined
                              }
                            />
                            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate font-medium">
                              {p.name}
                            </span>
                          </div>
                          {isSelected && (
                            <CheckIcon className="size-3.5 text-primary shrink-0 ml-1" />
                          )}
                        </DropdownMenuItem>
                      );
                    })
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => {
                    setShowMainAt(null);
                    navigate('/projects');
                  }}
                  className="text-xs text-muted-foreground cursor-pointer"
                >
                  <PlusIcon className="size-3.5 mr-1" />
                  <span>Manage / New project…</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Active AI model — click to change in Settings"
          className="flex w-full min-w-0 items-center gap-1.5 rounded-md bg-sidebar-accent/50 px-2 py-1 text-left text-[11px] text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground cursor-pointer group-data-[collapsible=icon]:hidden"
        >
          <SparklesIcon className="size-3 shrink-0 text-amber-500" />
          <span className="shrink-0 capitalize">{provider || 'AI'}:</span>
          <span className="truncate font-mono">{model || 'No model set'}</span>
        </button>

        <div className="flex items-center gap-1">
          <SidebarMenu className="min-w-0 flex-1">
            <SidebarMenuItem>
              <SidebarMenuButton
                size="sm"
                tooltip="Settings"
                onClick={onOpenSettings}
              >
                <SettingsIcon />
                <span>Settings</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
          <div className="shrink-0 group-data-[collapsible=icon]:hidden">
            <ThemeToggle className="h-7 w-7" />
          </div>
        </div>
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
