import type { Task } from '@/main/ipc/channels';
import { getTaskQueueCounts, getTaskQueueTasks } from '@/lib/task-queue';

const today = new Date(2026, 11, 5, 12);
const startOfToday = new Date(2026, 11, 5).getTime() / 1000;
const endOfToday = new Date(2026, 11, 6).getTime() / 1000;

const tasks: Task[] = [
  {
    id: 'overdue',
    title: 'Overdue',
    description: '',
    status: 'backlog',
    priority: 2,
    due_at: startOfToday - 60,
    estimate_mins: null,
    project_id: 'project',
    pomodoro_count: 0,
    autonomous: 0,
    position: 0,
    created_at: 1,
    updated_at: 1,
  },
  {
    id: 'today',
    title: 'Due today',
    description: '',
    status: 'backlog',
    priority: 1,
    due_at: startOfToday + 60 * 60,
    estimate_mins: null,
    project_id: 'project',
    pomodoro_count: 0,
    autonomous: 0,
    position: 1,
    created_at: 1,
    updated_at: 1,
  },
  {
    id: 'active',
    title: 'In progress',
    description: '',
    status: 'active',
    priority: 3,
    due_at: null,
    estimate_mins: null,
    project_id: 'project',
    pomodoro_count: 0,
    autonomous: 0,
    position: 0,
    created_at: 1,
    updated_at: 1,
  },
  {
    id: 'upcoming',
    title: 'Due tomorrow',
    description: '',
    status: 'backlog',
    priority: 1,
    due_at: endOfToday + 60,
    estimate_mins: null,
    project_id: 'project',
    pomodoro_count: 0,
    autonomous: 0,
    position: 2,
    created_at: 1,
    updated_at: 1,
  },
  {
    id: 'done',
    title: 'Finished',
    description: '',
    status: 'done',
    priority: 1,
    due_at: startOfToday,
    estimate_mins: null,
    project_id: 'project',
    pomodoro_count: 0,
    autonomous: 0,
    position: 0,
    created_at: 1,
    updated_at: 1,
  },
];

describe('task queue', () => {
  it('counts due and active tasks in Today, future-dated tasks in Upcoming', () => {
    expect(getTaskQueueCounts(tasks, today)).toEqual({
      all: 5,
      today: 3,
      upcoming: 1,
      completed: 1,
    });
    expect(
      getTaskQueueTasks(tasks, 'today', 'priority', today).map((task) => task.id),
    ).toEqual(['today', 'overdue', 'active']);
    expect(
      getTaskQueueTasks(tasks, 'upcoming', 'priority', today).map(
        (task) => task.id,
      ),
    ).toEqual(['upcoming']);
  });

  it('sorts by priority or due date, leaving undated tasks last', () => {
    expect(
      getTaskQueueTasks(tasks, 'all', 'priority', today).map(
        (task) => task.id,
      ),
    ).toEqual(['done', 'today', 'upcoming', 'overdue', 'active']);
    expect(
      getTaskQueueTasks(tasks, 'all', 'due', today).map((task) => task.id),
    ).toEqual(['overdue', 'done', 'today', 'upcoming', 'active']);
  });
});