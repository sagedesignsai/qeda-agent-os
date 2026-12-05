import {
  getTaskBoardOrderUpdates,
  type TaskBoardOrderRow,
} from '../lib/task-board-order';

const tasks: TaskBoardOrderRow[] = [
  { id: 'backlog-a', status: 'backlog', position: 0 },
  { id: 'backlog-b', status: 'backlog', position: 1 },
  { id: 'active-a', status: 'active', position: 0 },
  { id: 'active-b', status: 'active', position: 1 },
];

describe('getTaskBoardOrderUpdates', () => {
  it('reorders a card before another card in the same lane', () => {
    expect(
      getTaskBoardOrderUpdates(tasks, 'backlog-b', 'backlog', {
        taskId: 'backlog-a',
        placement: 'before',
      }),
    ).toEqual([
      { id: 'backlog-b', status: 'backlog', position: 0 },
      { id: 'backlog-a', status: 'backlog', position: 1 },
    ]);
  });

  it('moves a card into another lane and compacts both lane positions', () => {
    const withMiddleTask = [
      ...tasks.slice(0, 2),
      { id: 'backlog-c', status: 'backlog' as const, position: 2 },
      ...tasks.slice(2),
    ];
    expect(
      getTaskBoardOrderUpdates(withMiddleTask, 'backlog-b', 'active', {
        taskId: 'active-a',
        placement: 'after',
      }),
    ).toEqual([
      { id: 'backlog-c', status: 'backlog', position: 1 },
      { id: 'backlog-b', status: 'active', position: 1 },
      { id: 'active-b', status: 'active', position: 2 },
    ]);
  });

  it('appends when dropped on empty lane space and ignores no-op order', () => {
    expect(getTaskBoardOrderUpdates(tasks, 'backlog-a', 'active')).toEqual([
      { id: 'backlog-b', status: 'backlog', position: 0 },
      { id: 'backlog-a', status: 'active', position: 2 },
    ]);
    expect(getTaskBoardOrderUpdates(tasks, 'backlog-b', 'backlog')).toEqual([]);
  });
});