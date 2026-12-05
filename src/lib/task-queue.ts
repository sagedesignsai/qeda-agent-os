import type { Task } from '@/main/ipc/channels';

export type TaskQueueFilter = 'all' | 'today' | 'upcoming' | 'completed';
export type TaskQueueSort = 'priority' | 'due';

export interface TaskQueueCounts {
  all: number;
  today: number;
  upcoming: number;
  completed: number;
}

function endOfToday(now: Date): number {
  const tomorrow = new Date(now);
  tomorrow.setHours(24, 0, 0, 0);
  return Math.floor(tomorrow.getTime() / 1000);
}

export function getTaskQueueCounts(
  tasks: readonly Task[],
  now = new Date(),
): TaskQueueCounts {
  const tomorrow = endOfToday(now);
  const openTasks = tasks.filter((task) => task.status !== 'done');

  return {
    all: tasks.length,
    today: openTasks.filter(
      (task) => task.status === 'active' || (task.due_at ?? Infinity) < tomorrow,
    ).length,
    upcoming: openTasks.filter(
      (task) => task.due_at !== null && task.due_at >= tomorrow,
    ).length,
    completed: tasks.filter((task) => task.status === 'done').length,
  };
}

export function getTaskQueueTasks(
  tasks: readonly Task[],
  filter: TaskQueueFilter,
  sort: TaskQueueSort,
  now = new Date(),
): Task[] {
  const tomorrow = endOfToday(now);
  const filtered = tasks.filter((task) => {
    switch (filter) {
      case 'today':
        return (
          task.status !== 'done' &&
          (task.status === 'active' || (task.due_at ?? Infinity) < tomorrow)
        );
      case 'upcoming':
        return (
          task.status !== 'done' &&
          task.due_at !== null &&
          task.due_at >= tomorrow
        );
      case 'completed':
        return task.status === 'done';
      default:
        return true;
    }
  });

  return filtered.sort((a, b) => {
    const dueA = a.due_at ?? Number.MAX_SAFE_INTEGER;
    const dueB = b.due_at ?? Number.MAX_SAFE_INTEGER;
    const dueOrder = dueA - dueB;
    const priorityOrder = a.priority - b.priority;

    if (sort === 'due' && dueOrder !== 0) return dueOrder;
    if (priorityOrder !== 0) return priorityOrder;
    if (dueOrder !== 0) return dueOrder;
    return a.position - b.position;
  });
}