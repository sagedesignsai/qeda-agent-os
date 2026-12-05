/**
 * components/AppSidebar.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * VS Code-inspired split application rail, built on the shadcn `Sidebar`
 * primitives:
 *
 *   Activity Bar (always visible, 3rem / 48px):
 *     • Top: Qeda Brand / Autonomous HUD toggle + Search (⌘K)
 *     • Middle: Grouped section icons with active left-edge bar and tooltips.
 *       Clicking an inactive icon navigates and opens its contextual panel (if
 *       it has one) or collapses the panel for full-canvas tools; clicking the
 *       active icon toggles the panel open/closed.
 *     • Bottom: Collapsed focus/music/project triggers (when panel is closed),
 *       ThemeToggle, and Settings.
 *
 *   Contextual Side Panel (14rem, toggled via Activity Bar or ⌘B):
 *     • /chat*      → ChatMenu
 *     • /tasks*     → TasksMenu
 *     • /workspace* → WorkspaceMenu
 *     • /projects*  → ProjectsMenu
 *     • /documents* → DocumentsMenu
 *     • /terminal*  → TerminalMenu
 *     • Other       → Explorer panel (grouped navigation + recent chats)
 *     • Footer      → Focus & Music cards, Project switcher, clickable model
 *                     readout.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { Fragment, useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ThemeToggle } from '@/components/chat/ThemeToggle';
import { ChatMenu } from '@/components/sidebar/ChatMenu';
import { TasksMenu } from '@/components/sidebar/TasksMenu';
import { ProjectsMenu } from '@/components/sidebar/ProjectsMenu';
import { DocumentsMenu } from '@/components/sidebar/DocumentsMenu';
import { WorkspaceMenu } from '@/components/sidebar/WorkspaceMenu';
import { TerminalMenu } from '@/components/sidebar/TerminalMenu';
import { SubmenuHeader } from '@/components/sidebar/SubmenuHeader';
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
):
  | 'chat'
  | 'tasks'
  | 'terminal'
  | 'projects'
  | 'documents'
  | 'workspace'
  | null {
  if (pathname === '/chat' || pathname.startsWith('/chat/')) return 'chat';
  if (pathname === '/tasks' || pathname.startsWith('/tasks/')) return 'tasks';
  if (pathname === '/projects' || pathname.startsWith('/projects/')) {
    return 'projects';
  }
  if (pathname === '/workspace' || pathname.startsWith('/workspace/')) {
    return 'workspace';
  }
  if (pathname === '/documents' || pathname.startsWith('/documents/')) {
    return 'documents';
  }
  if (pathname === '/terminal' || pathname.startsWith('/terminal/')) {
    return 'terminal';
  }
  return null;
}

interface ProjectSwitcherProps {
  compact: boolean;
  activeProject: Project | null;
  hasNoProjectAtAll: boolean;
  resolvedProjectName: string | null;
  projects: Project[];
  onSelectProject: (project: Project | null) => void;
  onManageProjects: () => void;
}

function ProjectSwitcher({
  compact,
  activeProject,
  hasNoProjectAtAll,
  resolvedProjectName,
  projects,
  onSelectProject,
  onManageProjects,
}: ProjectSwitcherProps) {
  const title = activeProject
    ? `Project: ${activeProject.name}`
    : hasNoProjectAtAll
      ? 'No project selected. The copilot cannot read your code or files until you pick one.'
      : resolvedProjectName
        ? `Scoped to all projects. Agents use "${resolvedProjectName}" (your last project).`
        : 'Project: All Projects';

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <button
            type="button"
            title={title}
            aria-label={title}
            className={cn(
              'flex size-8 items-center justify-center rounded-md border transition-colors cursor-pointer',
              activeProject
                ? 'border-primary/30 bg-primary/10 text-foreground hover:bg-primary/15'
                : 'border-border/40 bg-sidebar-accent/30 text-sidebar-foreground/80 hover:bg-sidebar-accent/70',
            )}
          >
            {activeProject ? (
              <span
                className={cn(
                  'size-2.5 rounded-full',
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
                  'size-4',
                  hasNoProjectAtAll
                    ? 'text-amber-500'
                    : 'text-muted-foreground',
                )}
              />
            )}
          </button>
        ) : (
          <button
            type="button"
            title={title}
            className={cn(
              'flex w-full min-w-0 items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors cursor-pointer',
              activeProject
                ? 'border border-primary/25 bg-primary/10 text-foreground hover:bg-primary/15'
                : 'border border-border/40 bg-sidebar-accent/30 text-sidebar-foreground/80 hover:bg-sidebar-accent/70',
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5">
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
              <span className="shrink-0 font-medium text-[11px] text-muted-foreground">
                Project:
              </span>
              <span
                className={cn(
                  'truncate text-[11px]',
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
            </span>
            <ChevronsUpDownIcon className="size-3 shrink-0 text-muted-foreground/70" />
          </button>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align={compact ? 'end' : 'start'}
        side={compact ? 'right' : 'top'}
        className="w-56"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
          Active Project
        </DropdownMenuLabel>
        <DropdownMenuItem
          onClick={() => onSelectProject(null)}
          className="flex items-center justify-between text-xs cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <FolderKanbanIcon className="size-3.5 text-muted-foreground" />
            <span>All Projects (Global)</span>
          </div>
          {!activeProject && <CheckIcon className="size-3.5 text-primary" />}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {projects.filter((p) => p.status !== 'archived').length === 0 ? (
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
                  onClick={() => onSelectProject(p)}
                  className="flex items-center justify-between text-xs cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        'size-2 shrink-0 rounded-full',
                        STATUS_DOT[p.status] ?? 'bg-primary',
                      )}
                      style={
                        p.color ? { backgroundColor: p.color } : undefined
                      }
                    />
                    <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate font-medium">{p.name}</span>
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
          onClick={onManageProjects}
          className="text-xs text-muted-foreground cursor-pointer"
        >
          <PlusIcon className="size-3.5 mr-1" />
          <span>Manage / New project…</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppSidebar({
  onOpenCommandPalette,
  onOpenSettings,
}: AppSidebarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { state, setOpen, toggleSidebar, isMobile, setOpenMobile } =
    useSidebar();
  const collapsed = state === 'collapsed';
  const showPanel = !collapsed || isMobile;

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

  const hasNoProjectAtAll = !activeProject && !resolvedProjectId;

  const withCurrentProjectScope = (path: string) => withScope(path);

  const handleSelectProject = (projectToSelect: Project | null) => {
    void window.electron.ipc.invoke('settings:set-active-project', {
      projectId: projectToSelect?.id ?? null,
      explicitlyAllProjects: projectToSelect === null,
    });

    if (!projectToSelect) {
      clearScope();
    } else if (location.pathname.startsWith('/projects')) {
      navigate(`/projects/${projectToSelect.id}`);
    } else {
      const params = new URLSearchParams(location.search);
      params.set('project', projectToSelect.id);
      navigate(`${location.pathname}?${params.toString()}`);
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
  const { overlayOpen, toggleOverlay, status } = useAutonomousStore();
  const isAutonomousActive = status.running && !status.paused;

  const handleNewChat = () => {
    navigate(withCurrentProjectScope('/chat'));
    if (!isMobile) setOpen(true);
  };

  const handleActivityClick = (to: string) => {
    const isActive = isRouteActive(location.pathname, to);
    const hasSubmenu = sectionOf(to) !== null;

    if (isActive) {
      toggleSidebar();
      return;
    }

    const targetUrl = to !== '/projects' ? withCurrentProjectScope(to) : to;
    navigate(targetUrl);

    if (isMobile) {
      if (!hasSubmenu) setOpenMobile(false);
      return;
    }

    setOpen(hasSubmenu);
  };

  const navigateFromExplorer = (to: string) => {
    const targetUrl = to !== '/projects' ? withCurrentProjectScope(to) : to;
    navigate(targetUrl);
    if (isMobile && sectionOf(to) === null) {
      setOpenMobile(false);
    }
  };

  return (
    <Sidebar variant="floating" collapsible="icon" data-tour="sidebar-rail">
      <div className="flex min-h-0 flex-1 flex-row overflow-hidden">
        {/* ── Column 1: Persistent Activity Bar (3rem / 48px) ──────────────── */}
        <aside
          aria-label="Activity bar"
          className="flex w-12 shrink-0 flex-col items-center py-2"
        >
          {/* Brand / Autonomous HUD & Global Search */}
          <div className="flex w-full shrink-0 flex-col items-center gap-1.5 pb-2 border-b border-sidebar-border/60">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    toggleOverlay();
                  }}
                  aria-label="Toggle Autonomous Operator HUD"
                  className={cn(
                    'group/brand relative flex size-8 shrink-0 items-center justify-center rounded-lg bg-card border border-border/70 text-foreground shadow-sm hover:border-primary/50 hover:bg-accent/40 transition-all cursor-pointer',
                    isAutonomousActive &&
                      'border-emerald-500/60 ring-2 ring-emerald-500/20 shadow-emerald-500/10',
                    overlayOpen && 'border-primary ring-2 ring-primary/20',
                  )}
                >
                  <QedaLogomark
                    size={16}
                    ringClassName={
                      isAutonomousActive ? 'text-emerald-400' : 'text-foreground'
                    }
                    boltClassName={
                      isAutonomousActive
                        ? 'text-emerald-300'
                        : 'text-sky-400 group-hover/brand:text-amber-400'
                    }
                    animated
                  />
                  {isAutonomousActive && (
                    <span className="absolute -top-1 -right-1 flex size-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full size-2.5 bg-emerald-500" />
                    </span>
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">
                {isAutonomousActive
                  ? 'Qeda Self-Driving (Toggle HUD)'
                  : 'Qeda Agent OS (Toggle HUD)'}
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  data-tour="search-button"
                  aria-label="Search"
                  onClick={onOpenCommandPalette}
                  className="flex size-8 items-center justify-center rounded-md text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground cursor-pointer"
                >
                  <SearchIcon className="size-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">Search… (⌘K)</TooltipContent>
            </Tooltip>
          </div>

          {/* Grouped section icons */}
          <nav
            aria-label="Primary sections"
            className="no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-0.5 overflow-y-auto py-2"
          >
            {NAV_GROUPS.map((group, groupIndex) => (
              <Fragment key={group.id}>
                {groupIndex > 0 && (
                  <div className="my-1 h-px w-5 shrink-0 bg-sidebar-border/70" />
                )}
                {group.items.map(({ to, label, icon: Icon }) => {
                  const isActive = isRouteActive(location.pathname, to);
                  return (
                    <Tooltip key={to}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label={label}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => handleActivityClick(to)}
                          className={cn(
                            'relative flex size-8 shrink-0 items-center justify-center rounded-md transition-colors cursor-pointer',
                            isActive
                              ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                              : 'text-sidebar-foreground/65 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
                          )}
                        >
                          {isActive && (
                            <span
                              aria-hidden
                              className="absolute -left-2 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-r-full bg-primary"
                            />
                          )}
                          <Icon className="size-4" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right">{label}</TooltipContent>
                    </Tooltip>
                  );
                })}
              </Fragment>
            ))}
          </nav>

          {/* Bottom utilities */}
          <div className="mt-auto flex w-full shrink-0 flex-col items-center gap-1.5 border-t border-sidebar-border/60 pt-2">
            {!showPanel && (
              <>
                <SidebarFocusPlayer />
                <SidebarMusicPlayer />
                <ProjectSwitcher
                  compact
                  activeProject={activeProject}
                  hasNoProjectAtAll={hasNoProjectAtAll}
                  resolvedProjectName={resolvedProjectName}
                  projects={projects}
                  onSelectProject={handleSelectProject}
                  onManageProjects={() => navigate('/projects')}
                />
              </>
            )}

            <ThemeToggle className="h-8 w-8 text-sidebar-foreground/70 hover:text-sidebar-foreground" />

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label="Settings"
                  onClick={onOpenSettings}
                  className="flex size-8 items-center justify-center rounded-md text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground cursor-pointer"
                >
                  <SettingsIcon className="size-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">Settings (⌘,)</TooltipContent>
            </Tooltip>
          </div>
        </aside>

        {/* ── Column 2: Contextual Side Panel (14rem) ──────────────────────── */}
        {showPanel && (
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden border-l border-sidebar-border/60">
            {section === 'chat' && <ChatMenu />}
            {section === 'tasks' && <TasksMenu />}
            {section === 'terminal' && <TerminalMenu />}
            {section === 'projects' && <ProjectsMenu />}
            {section === 'workspace' && <WorkspaceMenu />}
            {section === 'documents' && <DocumentsMenu />}

            {section === null && (
              <>
                <SubmenuHeader title="Explorer" />
                <SidebarContent>
                  {NAV_GROUPS.map((group) => {
                    const hasActiveItem = group.items.some((item) =>
                      isRouteActive(location.pathname, item.to),
                    );
                    const isOpen =
                      !group.collapsible ||
                      hasActiveItem ||
                      groupOpen[group.id];

                    const renderItems = () => (
                      <SidebarGroupContent>
                        <SidebarMenu>
                          {group.items.map(
                            ({ to, label, icon: Icon, quickActionLabel }) => {
                              const isActive = isRouteActive(
                                location.pathname,
                                to,
                              );
                              return (
                                <SidebarMenuItem key={to}>
                                  <SidebarMenuButton
                                    size="sm"
                                    isActive={isActive}
                                    onClick={() => navigateFromExplorer(to)}
                                  >
                                    <Icon />
                                    <span>{label}</span>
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
                            },
                          )}
                        </SidebarMenu>
                      </SidebarGroupContent>
                    );

                    return group.collapsible ? (
                      <Collapsible
                        key={group.id}
                        open={isOpen}
                        onOpenChange={(open) =>
                          handleToggleGroup(group.id, open)
                        }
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
                          <CollapsibleContent>
                            {renderItems()}
                          </CollapsibleContent>
                        </SidebarGroup>
                      </Collapsible>
                    ) : (
                      <SidebarGroup key={group.id} className="py-1">
                        <SidebarGroupLabel className="h-6 px-2 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/55">
                          {group.label}
                        </SidebarGroupLabel>
                        {renderItems()}
                      </SidebarGroup>
                    );
                  })}

                  {recents.length > 0 && (
                    <SidebarGroup className="py-1">
                      <SidebarGroupLabel className="h-6 px-2 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/55">
                        Recent
                      </SidebarGroupLabel>
                      <SidebarGroupContent>
                        <SidebarMenu>
                          {recents.map((session) => (
                            <SidebarMenuItem key={session.id}>
                              <SidebarMenuButton
                                size="sm"
                                onClick={() =>
                                  navigate(
                                    withCurrentProjectScope(
                                      `/chat/${session.id}`,
                                    ),
                                  )
                                }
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
              </>
            )}

            <SidebarFooter className="border-t border-sidebar-border/60">
              <SidebarFocusPlayer />
              <SidebarMusicPlayer />

              <ProjectSwitcher
                compact={false}
                activeProject={activeProject}
                hasNoProjectAtAll={hasNoProjectAtAll}
                resolvedProjectName={resolvedProjectName}
                projects={projects}
                onSelectProject={handleSelectProject}
                onManageProjects={() => navigate('/projects')}
              />

              <button
                type="button"
                onClick={onOpenSettings}
                title="Active AI model — click to change in Settings"
                className="flex w-full min-w-0 items-center gap-1.5 rounded-md bg-sidebar-accent/50 px-2 py-1 text-left text-[11px] text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground cursor-pointer"
              >
                <SparklesIcon className="size-3 shrink-0 text-amber-500" />
                <span className="shrink-0 capitalize">
                  {provider || 'AI'}:
                </span>
                <span className="truncate font-mono">
                  {model || 'No model set'}
                </span>
              </button>
            </SidebarFooter>
          </div>
        )}
      </div>

      <SidebarRail />
    </Sidebar>
  );
}
