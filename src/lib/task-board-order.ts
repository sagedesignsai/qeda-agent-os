export type TaskBoardStatus = 'backlog' | 'active' | 'done';

export interface TaskBoardOrderRow {
  id: string;
  status: TaskBoardStatus;
  position: number;
}

export interface TaskBoardDropTarget {
  taskId: string;
  placement: 'before' | 'after';
}

export interface TaskBoardOrderUpdate {
  id: string;
  status: TaskBoardStatus;
  position: number;
}

/** Build the persisted position updates for a card dropped into a board lane. */
export function getTaskBoardOrderUpdates<T extends TaskBoardOrderRow>(
  tasks: readonly T[],
  taskId: string,
  to: TaskBoardStatus,
  target?: TaskBoardDropTarget,
): TaskBoardOrderUpdate[] {
  const task = tasks.find((row) => row.id === taskId);
  if (!task || target?.taskId === taskId) return [];

  const destination = tasks.filter(
    (row) => row.status === to && row.id !== taskId,
  );
  const targetIndex = target
    ? destination.findIndex((row) => row.id === target.taskId)
    : -1;
  const insertAt =
    targetIndex < 0
      ? destination.length
      : targetIndex + (target?.placement === 'after' ? 1 : 0);
  destination.splice(insertAt, 0, task);

  const source =
    task.status === to
      ? []
      : tasks.filter((row) => row.status === task.status && row.id !== taskId);

  const updates = [
    ...source.map((row, position) => ({
      id: row.id,
      status: row.status,
      position,
    })),
    ...destination.map((row, position) => ({
      id: row.id,
      status: to,
      position,
    })),
  ];

  return updates.filter((update) => {
    const current = tasks.find((row) => row.id === update.id);
    return (
      current &&
      (current.status !== update.status || current.position !== update.position)
    );
  });
}