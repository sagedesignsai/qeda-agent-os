/**
 * components/sidebar/TasksMenu.tsx
 *
 * A compact, searchable task queue for the contextual Tasks sidebar. The
 * Today page remains the focus surface and the Board remains the planning
 * surface; this menu is the quick way to find and act on any task.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { useNavigate } from 'react-router';
import {
  CheckIcon,
  CircleDashedIcon,
  FocusIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  SearchIcon,
  SortAscIcon,
} from 'lucide-react';
import type { Task, StepProgress } from '@/main/ipc/channels';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { SubmenuHeader } from '@/components/sidebar/SubmenuHeader';
import { useProjectScope } from '@/hooks/use-project-scope';
import { useIpcEvent } from '@/hooks/use-ipc';
import {
  getTaskQueueCounts,
  getTaskQueueTasks,
  type TaskQueueFilter,
  type TaskQueueSort,
} from '@/lib/task-queue';
import { getNextBestMove } from '@/lib/task-recommendations';
import { cn } from '@/lib/utils';

const FILTERS: Array<{ value: TaskQueueFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'today', label: 'Today' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'completed', label: 'Completed' },
];

const STATUS_META = {
  backlog: { label: 'Backlog', icon: CircleDashedIcon },
  active: { label: 'In progress', icon: PlayIcon },
  done: { label: 'Done', icon: CheckIcon },
} satisfies Record<Task['status'], { label: string; icon: typeof CheckIcon }>;

const PRIORITY_CLASS: Record<Task['priority'], string> = {
  1: 'bg-destructive',
  2: 'bg-primary',
  3: 'bg-muted-foreground/50',
};

function dueLabel(dueAt: number | null): string {
  if (dueAt === null) return 'No due date';

  const due = new Date(dueAt * 1000);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  if (due < today) return 'Overdue';
  if (due < tomorrow) return 'Today';
  return format(due, 'MMM d');
}

type TaskMenuAction = 'create' | 'edit' | 'start' | 'move';

export function TasksMenu() {
  const navigate = useNavigate();
  const { activeProjectId, withScope } = useProjectScope();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [stepProgress, setStepProgress] = useState<Record<string, StepProgress>>(
    {},
  );
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<TaskQueueFilter>('all');
  const [sort, setSort] = useState<TaskQueueSort>('priority');

  const reload = useCallback(async () => {
    try {
      const rows = await window.electron.ipc.invoke<Task[]>(
        'tasks:list',
        activeProjectId ? { projectId: activeProjectId } : {},
      );
      setTasks(rows ?? []);
    } catch {
      // The queue is a convenience surface; the Tasks page owns error feedback.
    }

    try {
      const progress = await window.electron.ipc.invoke<
        Record<string, StepProgress>
      >('tasks:steps-progress');
      setStepProgress(progress ?? {});
    } catch {
      // Recommendations still work without checklist progress.
    }
  }, [activeProjectId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useIpcEvent('tasks:changed', () => void reload(), [reload]);

  const counts = useMemo(() => getTaskQueueCounts(tasks), [tasks]);
  const recommendation = useMemo(
    () => getNextBestMove({ tasks, stepProgress }),
    [tasks, stepProgress],
  );

  const filteredTasks = useMemo(() => {
    const query = search.trim().toLowerCase();
    return getTaskQueueTasks(tasks, filter, sort).filter((task) => {
      if (!query) return true;
      return `${task.title} ${task.description}`.toLowerCase().includes(query);
    });
  }, [filter, search, sort, tasks]);

  const featuredTask = filteredTasks.find(
    (task) => task.id === recommendation.task?.id,
  );
  const queueTasks = featuredTask
    ? filteredTasks.filter((task) => task.id !== featuredTask.id)
    : filteredTasks;

  const navigateToTaskAction = (
    action: TaskMenuAction,
    task?: Task,
    status?: Task['status'],
  ) => {
    const params = new URLSearchParams({ taskAction: action });
    if (task) params.set('taskId', task.id);
    if (status) params.set('taskStatus', status);
    navigate(withScope(`/tasks?${params.toString()}`));
  };

  const handleNewTask = () => navigateToTaskAction('create');

  return (
    <>
      <SubmenuHeader
        title="Tasks"
        actionLabel="New task"
        onAction={handleNewTask}
      />
      <SidebarContent>
        <SidebarGroup className="gap-2 pb-1">
          <SidebarGroupContent>
            <div className="relative px-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search tasks…"
                className="h-7 pl-7 text-xs"
                aria-label="Search tasks"
              />
            </div>
          </SidebarGroupContent>

          <SidebarGroupContent className="flex items-center gap-1 px-1">
            <ToggleGroup
              type="single"
              value={filter}
              onValueChange={(value) => {
                if (value) setFilter(value as TaskQueueFilter);
              }}
              variant="outline"
              size="sm"
              spacing={0}
              className="grid min-w-0 flex-1 grid-cols-2"
              aria-label="Task filters"
            >
              {FILTERS.map(({ value, label }) => (
                <ToggleGroupItem
                  key={value}
                  value={value}
                  aria-label={`${label} ${counts[value]}`}
                  title={`${label}: ${counts[value]}`}
                  className="h-7 min-w-0 justify-between px-2 text-[10px]"
                >
                  <span>{label}</span>
                  <span className="text-[9px] text-muted-foreground">{counts[value]}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 shrink-0 text-muted-foreground"
                  aria-label={`Sort by ${sort === 'priority' ? 'priority' : 'due date'}`}
                  title={`Sort by ${sort === 'priority' ? 'priority' : 'due date'}`}
                >
                  <SortAscIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="right" align="start">
                <DropdownMenuLabel>Sort tasks</DropdownMenuLabel>
                <DropdownMenuGroup>
                  <DropdownMenuItem onSelect={() => setSort('priority')}>
                    Priority {sort === 'priority' ? '✓' : ''}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setSort('due')}>
                    Due date {sort === 'due' ? '✓' : ''}
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {featuredTask && (
          <SidebarGroup className="pt-1 pb-1">
            <SidebarGroupLabel className="h-6 px-1 text-[10px] font-semibold text-primary">
              Next up
            </SidebarGroupLabel>
            <div className="rounded-md border border-primary/20 bg-primary/5 p-2">
              <button
                type="button"
                onClick={() => navigateToTaskAction('start', featuredTask)}
                className="block w-full truncate text-left text-xs font-medium text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title={featuredTask.title}
              >
                {featuredTask.title}
              </button>
              <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-muted-foreground">
                {recommendation.rationale}
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="mt-2 h-7 w-full gap-1.5 text-xs"
                onClick={() => navigateToTaskAction('start', featuredTask)}
              >
                <FocusIcon data-icon="inline-start" />
                {featuredTask.status === 'active' ? 'Continue' : 'Start'}
              </Button>
            </div>
          </SidebarGroup>
        )}

        <SidebarGroup className="min-h-0 flex-1 pt-1">
          <SidebarGroupLabel className="h-6 justify-between px-1 text-[10px] font-semibold uppercase tracking-wide text-sidebar-foreground/60">
            <span>{filter === 'all' ? 'Queue' : FILTERS.find((item) => item.value === filter)?.label}</span>
            <span>{filteredTasks.length}</span>
          </SidebarGroupLabel>
          <SidebarGroupContent className="min-h-0 flex-1">
            <SidebarMenu>
              {queueTasks.length === 0 && (
                <p className="px-2 py-2 text-xs text-muted-foreground">
                  {search
                    ? 'No matching tasks.'
                    : filter === 'completed'
                      ? 'Completed tasks will appear here.'
                      : 'No tasks in this view.'}
                </p>
              )}

              {queueTasks.map((task) => {
                const StatusIcon = STATUS_META[task.status].icon;
                const priorityLabel =
                  task.priority === 1
                    ? 'High priority'
                    : task.priority === 2
                      ? 'Medium priority'
                      : 'Low priority';

                return (
                  <SidebarMenuItem key={task.id}>
                    <SidebarMenuButton
                      size="sm"
                      onClick={() => navigateToTaskAction('edit', task)}
                      tooltip={task.title}
                      className="h-auto min-h-9 items-start gap-2 py-1.5 pr-7"
                    >
                      <StatusIcon
                        className={cn(
                          'mt-0.5 shrink-0',
                          task.status === 'done' && 'text-muted-foreground',
                        )}
                        aria-label={STATUS_META[task.status].label}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs leading-snug">
                          {task.title}
                        </span>
                        <span className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                          <span
                            className={cn(
                              'size-1.5 shrink-0 rounded-full',
                              PRIORITY_CLASS[task.priority],
                            )}
                            title={priorityLabel}
                            aria-label={priorityLabel}
                          />
                          <span className="truncate">
                            {STATUS_META[task.status].label} ·{' '}
                            {dueLabel(task.due_at)}
                          </span>
                        </span>
                      </span>
                    </SidebarMenuButton>

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <SidebarMenuAction
                          showOnHover
                          aria-label={`Actions for ${task.title}`}
                        >
                          <MoreHorizontalIcon />
                        </SidebarMenuAction>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent side="right" align="start">
                        <DropdownMenuGroup>
                          {task.status !== 'done' && (
                            <DropdownMenuItem
                              onSelect={() =>
                                navigateToTaskAction('start', task)
                              }
                            >
                              <FocusIcon />
                              {task.status === 'active' ? 'Continue' : 'Start'}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            onSelect={() => navigateToTaskAction('edit', task)}
                          >
                            <PencilIcon />
                            Edit task
                          </DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                          {task.status === 'done' ? (
                            <DropdownMenuItem
                              onSelect={() =>
                                navigateToTaskAction('move', task, 'backlog')
                              }
                            >
                              <PlayIcon />
                              Reopen
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              onSelect={() =>
                                navigateToTaskAction('move', task, 'done')
                              }
                            >
                              <CheckIcon />
                              Mark complete
                            </DropdownMenuItem>
                          )}
                          {task.status !== 'backlog' && task.status !== 'done' && (
                            <DropdownMenuItem
                              onSelect={() =>
                                navigateToTaskAction('move', task, 'backlog')
                              }
                            >
                              <CircleDashedIcon />
                              Move to Backlog
                            </DropdownMenuItem>
                          )}
                          {task.status !== 'active' && task.status !== 'done' && (
                            <DropdownMenuItem
                              onSelect={() =>
                                navigateToTaskAction('move', task, 'active')
                              }
                            >
                              <PlayIcon />
                              Move to In progress
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </>
  );
}