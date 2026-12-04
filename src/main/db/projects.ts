/**
 * db/projects.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The Projects spine.
 *
 * A project is the unit of *intent* the whole productivity system hangs off:
 * it carries a deadline, a repo path, an optional notebook, and every task,
 * time block, chat, and terminal session can point back at it.
 *
 * `listProjectRollups` is what makes the Projects page useful at a glance — it
 * answers "how far along is this, what's overdue, and how much focus has it
 * actually received?" without the UI stitching four queries together.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { nanoid } from 'nanoid';
import { getDb } from './client.js';
import { rehomeStudioTakesForProjectDisposal } from '../studio-media-rehome.js';
import { INBOX_PROJECT_ID } from './schema.js';
import { dayKey, startOfDay } from './focus-sessions.js';
import { forgetPages } from './knowledge-index.js';
import type { Task } from './tasks.js';

export { INBOX_PROJECT_ID };

// ─── Domain types ─────────────────────────────────────────────────────────────

export type ProjectStatus = 'active' | 'paused' | 'done' | 'archived';

export interface Project {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  color: string;
  icon: string;
  /**
   * Unix epoch seconds; nullable. Retained for compatibility but no longer a
   * UI affordance: project urgency is derived from task due dates
   * (`ProjectRollup.nextDueAt`), so this is not set from the app's project UI.
   */
  deadline: number | null;
  /** Working directory terminal sessions in this project inherit. */
  repo_path: string | null;
  /** Optional knowledge-base notebook holding this project's documents. */
  notebook_id: string | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
}

/** A project with the numbers the Projects page renders on each card. */
export interface ProjectRollup {
  project: Project;
  taskTotal: number;
  taskDone: number;
  taskActive: number;
  taskBacklog: number;
  /** Open tasks past their due date. */
  overdue: number;
  /**
   * The soonest due date among open tasks, or null when none is scheduled.
   * This is what makes a project "at risk" — urgency comes from the tasks that
   * do the work, not a hand-set project deadline.
   */
  nextDueAt: number | null;
  /** Seconds of completed-or-attempted work focus applied today. */
  focusSecToday: number;
  /** Total seconds of work focus across the project's life. */
  focusSecTotal: number;
  /** Time blocks scheduled today (project-owned or via one of its tasks). */
  blocksToday: number;
  /**
   * Latest sign of life in the project — the newest of a task edit, a focus
   * session, or a project edit. Null when the project has never seen any.
   * Drives the "stale" health signal, so it deliberately ignores reordering
   * (moving a card is not work).
   */
  lastActivityAt: number | null;
}

/** One calendar day of focus, for the project's trailing trend. */
export interface ProjectFocusDay {
  /** Local `YYYY-MM-DD`. */
  day: string;
  /** Seconds of work focus that started on the day. */
  sec: number;
}

/** How much other work is attached to a project. */
export interface ProjectLinkedCounts {
  documents: number;
  studioTakes: number;
  terminalSessions: number;
  chatSessions: number;
  /** Bodies the project writes to. */
  contacts: number;
  /** Sent, still owed a reply — the number the correspondence system exists for. */
  awaitingReplies: number;
  /** Completed or running research investigations. */
  researchRuns: number;
  /** SoundLab music sessions. */
  soundLabSessions: number;
  /** Linked code repositories. */
  codeProjects: number;
  /** Knowledge-base pages scoped to this project. */
  knowledgePages: number;
}

// ─── Delete-with-options types ────────────────────────────────────────────────

/** What to do with a category of data when a project is deleted. */
export type DisposalAction =
  | 'inbox' // Re-home to the Inbox.
  | 'detach' // Set `project_id = NULL` (ephemeral data).
  | 'delete' // Permanently remove the rows.
  | { migrate: string }; // Migrate to another project by id.

/** Per-category disposal instructions for `deleteProjectWithOptions()`. */
export interface DeleteOptions {
  tasks?: DisposalAction;
  documents?: DisposalAction;
  studioTakes?: DisposalAction;
  terminalSessions?: DisposalAction;
  chatSessions?: DisposalAction;
  researchRuns?: DisposalAction;
  soundLabSessions?: DisposalAction;
  codeProjects?: DisposalAction;
  knowledgePages?: DisposalAction;
}

// ─── Resource summary types ───────────────────────────────────────────────────

/** Compact studio take summary for context rendering. */
export interface StudioTakeSummary {
  id: string;
  title: string;
  durationMs: number;
  sourceType: string;
}

/** Compact document summary for context rendering. */
export interface DocumentSummary {
  id: string;
  title: string;
  templateId: string;
}

/** Compact research run summary for context rendering. */
export interface ResearchRunSummary {
  id: string;
  question: string;
  status: string;
}

/** Compact terminal session summary for context rendering. */
export interface TerminalSessionSummary {
  id: string;
  title: string;
  goal: string;
  status: string;
}

/** Compact SoundLab session summary for context rendering. */
export interface SoundLabSessionSummary {
  id: string;
  title: string;
  bpm: number;
  keySignature: string;
}

/** Compact knowledge page summary for context rendering. */
export interface KnowledgePageSummary {
  id: string;
  title: string;
}

/** Compact code project summary for context rendering. */
export interface CodeProjectSummary {
  id: string;
  name: string;
  directory: string;
  indexStatus: string;
}

/** Compact chat session summary for context rendering. */
export interface ChatSessionSummary {
  id: string;
  title: string;
}

/** All workspace resources belonging to a project, capped for context rendering. */
export interface ProjectResources {
  studioTakes: StudioTakeSummary[];
  documents: DocumentSummary[];
  researchRuns: ResearchRunSummary[];
  terminalSessions: TerminalSessionSummary[];
  soundLabSessions: SoundLabSessionSummary[];
  knowledgePages: KnowledgePageSummary[];
  codeProjects: CodeProjectSummary[];
  chatSessions: ChatSessionSummary[];
}

/** Everything the project detail page needs, in one read. */
export interface ProjectOverview {
  project: Project;
  rollup: ProjectRollup;
  /** Trailing per-day work focus, oldest first. */
  focusByDay: ProjectFocusDay[];
  /** The most recently updated tasks in the project. */
  recentTasks: Task[];
  linked: ProjectLinkedCounts;
}

// ─── Reads ────────────────────────────────────────────────────────────────────

/** List projects, newest-significant first by sort order. */
export function listProjects(opts?: {
  status?: ProjectStatus;
  includeArchived?: boolean;
}): Project[] {
  const where: string[] = [];
  const values: unknown[] = [];

  if (opts?.status) {
    where.push('status = ?');
    values.push(opts.status);
  } else if (!opts?.includeArchived) {
    where.push("status != 'archived'");
  }

  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return getDb()
    .prepare(
      `SELECT * FROM projects ${clause} ORDER BY sort_order ASC, created_at ASC`,
    )
    .all(...values) as Project[];
}

/** A single project by id. */
export function getProject(id: string): Project | null {
  return (
    (getDb().prepare(`SELECT * FROM projects WHERE id = ?`).get(id) as
      Project | undefined) ?? null
  );
}

/**
 * Per-project progress, overdue count, focus time and today's block count.
 * Returns null for an unknown project.
 */
export function projectRollup(
  id: string,
  now: number = Math.floor(Date.now() / 1000),
): ProjectRollup | null {
  const project = getProject(id);
  if (!project) return null;

  const db = getDb();

  const tasks = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN status = 'done'    THEN 1 ELSE 0 END), 0) AS done,
         COALESCE(SUM(CASE WHEN status = 'active'  THEN 1 ELSE 0 END), 0) AS active,
         COALESCE(SUM(CASE WHEN status = 'backlog' THEN 1 ELSE 0 END), 0) AS backlog,
         COALESCE(SUM(CASE WHEN status != 'done'
                            AND due_at IS NOT NULL
                            AND due_at < ? THEN 1 ELSE 0 END), 0) AS overdue,
         MIN(CASE WHEN status != 'done' AND due_at IS NOT NULL
                  THEN due_at END) AS next_due
       FROM tasks WHERE project_id = ?`,
    )
    .get(now, id) as {
    total: number;
    done: number;
    active: number;
    backlog: number;
    overdue: number;
    next_due: number | null;
  };

  const dayStart = startOfDay(now);
  const focus = db
    .prepare(
      `SELECT
         COALESCE(SUM(f.actual_sec), 0) AS total,
         COALESCE(SUM(CASE WHEN f.started_at >= ? AND f.started_at < ?
                           THEN f.actual_sec ELSE 0 END), 0) AS today
       FROM focus_sessions f
       JOIN tasks t ON t.id = f.task_id
       WHERE t.project_id = ? AND f.kind = 'work'`,
    )
    .get(dayStart, dayStart + 86_400, id) as { total: number; today: number };

  const blocks = db
    .prepare(
      `SELECT COUNT(*) AS n
         FROM task_blocks b
         LEFT JOIN tasks t ON t.id = b.task_id
        WHERE (b.project_id = ? OR t.project_id = ?)
          AND b.start_at >= ? AND b.start_at < ?`,
    )
    .get(id, id, dayStart, dayStart + 86_400) as { n: number };

  const activity = db
    .prepare(
      `SELECT MAX(ts) AS last FROM (
         SELECT MAX(updated_at) AS ts FROM tasks WHERE project_id = ?
         UNION ALL
         SELECT MAX(COALESCE(f.ended_at, f.started_at)) AS ts
           FROM focus_sessions f
           JOIN tasks t ON t.id = f.task_id
          WHERE t.project_id = ?
         UNION ALL
         SELECT updated_at AS ts FROM projects WHERE id = ?
       )`,
    )
    .get(id, id, id) as { last: number | null };

  return {
    project,
    taskTotal: tasks.total,
    taskDone: tasks.done,
    taskActive: tasks.active,
    taskBacklog: tasks.backlog,
    overdue: tasks.overdue,
    nextDueAt: tasks.next_due ?? null,
    focusSecToday: focus.today,
    focusSecTotal: focus.total,
    blocksToday: blocks.n,
    lastActivityAt: activity.last ?? null,
  };
}

/**
 * Everything the project detail page renders, resolved in one round-trip:
 * the rollup, a trailing focus trend, the most recently touched tasks, and the
 * counts of adjacent work (docs, studio takes, terminals, chats).
 *
 * Returns null for an unknown project.
 */
export function projectOverview(
  id: string,
  opts?: { now?: number; days?: number },
): ProjectOverview | null {
  const now = opts?.now ?? Math.floor(Date.now() / 1000);
  const days = opts?.days ?? 14;

  const project = getProject(id);
  if (!project) return null;
  const rollup = projectRollup(id, now);
  if (!rollup) return null;

  const db = getDb();

  // The trailing window as calendar days ending today. Built with Date so a
  // DST transition cannot duplicate or skip a day key (adding 86_400s can).
  const start = new Date(now * 1000);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const windowStart = Math.floor(start.getTime() / 1000);

  const focusRows = db
    .prepare(
      `SELECT f.started_at AS started_at, f.actual_sec AS actual_sec
         FROM focus_sessions f
         JOIN tasks t ON t.id = f.task_id
        WHERE t.project_id = ? AND f.kind = 'work' AND f.started_at >= ?`,
    )
    .all(id, windowStart) as Array<{ started_at: number; actual_sec: number }>;

  const byDay = new Map<string, number>();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now * 1000);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    byDay.set(dayKey(Math.floor(d.getTime() / 1000)), 0);
  }
  for (const row of focusRows) {
    const key = dayKey(row.started_at);
    byDay.set(key, (byDay.get(key) ?? 0) + row.actual_sec);
  }

  const recentTasks = db
    .prepare(
      `SELECT * FROM tasks WHERE project_id = ? ORDER BY updated_at DESC LIMIT 8`,
    )
    .all(id) as Task[];

  const count = (sql: string): number =>
    (db.prepare(sql).get(id) as { n: number }).n;

  return {
    project,
    rollup,
    focusByDay: [...byDay.entries()].map(([day, sec]) => ({ day, sec })),
    recentTasks,
    linked: {
      documents: count(
        `SELECT COUNT(*) AS n FROM documents WHERE project_id = ?`,
      ),
      studioTakes: count(
        `SELECT COUNT(*) AS n FROM studio_takes WHERE project_id = ?`,
      ),
      terminalSessions: count(
        `SELECT COUNT(*) AS n FROM terminal_sessions WHERE project_id = ?`,
      ),
      chatSessions: count(
        `SELECT COUNT(*) AS n FROM sessions WHERE project_id = ?`,
      ),
      contacts: count(`SELECT COUNT(*) AS n FROM contacts WHERE project_id = ?`),
      // Sent and still owing a reply. Queued and withdrawn rows are excluded on
      // purpose: nothing left the building, so nothing is owed. `not_expected` is
      // excluded too — a SARS filing has no clock, and counting it as an open loop
      // would manufacture the anxiety the state exists to prevent.
      awaitingReplies: count(
        `SELECT COUNT(*) AS n
           FROM message_recipients r
           JOIN correspondence_messages m ON m.id = r.message_id
          WHERE m.project_id = ?
            AND r.dispatch_state = 'sent'
            AND r.reply_state = 'awaiting'`,
      ),
      researchRuns: count(
        `SELECT COUNT(*) AS n FROM research_runs WHERE project_id = ?`,
      ),
      soundLabSessions: count(
        `SELECT COUNT(*) AS n FROM soundlab_sessions WHERE project_id = ?`,
      ),
      codeProjects: count(
        `SELECT COUNT(*) AS n FROM code_projects WHERE project_id = ?`,
      ),
      knowledgePages: count(
        `SELECT COUNT(*) AS n FROM pages WHERE project_id = ?`,
      ),
    },
  };
}

/** Rollups for every listed project — one pass for the Projects page. */
export function listProjectRollups(opts?: {
  status?: ProjectStatus;
  includeArchived?: boolean;
  now?: number;
}): ProjectRollup[] {
  const now = opts?.now ?? Math.floor(Date.now() / 1000);
  const projects = listProjects(opts);
  if (projects.length === 0) return [];
  
  // FIX: Instead of N×4 queries, batch all stats in one pass
  // Single query for each stat type across all projects, then merge results
  const db = getDb();
  const projectIds = projects.map(p => p.id);
  const dayStart = startOfDay(now);
  
  // All task stats in one query
  const taskStats = db
    .prepare(`
      SELECT
        project_id,
        COUNT(*) AS total,
        COALESCE(SUM(CASE WHEN status = 'done'    THEN 1 ELSE 0 END), 0) AS done,
        COALESCE(SUM(CASE WHEN status = 'active'  THEN 1 ELSE 0 END), 0) AS active,
        COALESCE(SUM(CASE WHEN status = 'backlog' THEN 1 ELSE 0 END), 0) AS backlog,
        COALESCE(SUM(CASE WHEN status != 'done'
                           AND due_at IS NOT NULL
                           AND due_at < ? THEN 1 ELSE 0 END), 0) AS overdue,
        MIN(CASE WHEN status != 'done' AND due_at IS NOT NULL
                 THEN due_at END) AS next_due
      FROM tasks 
      WHERE project_id IN (${projectIds.map(() => '?').join(',')})
      GROUP BY project_id
    `)
    .all(now, ...projectIds) as Array<{
      project_id: string;
      total: number;
      done: number;
      active: number;
      backlog: number;
      overdue: number;
      next_due: number | null;
    }>;
  
  // All focus stats in one query
  const focusStats = db
    .prepare(`
      SELECT
        t.project_id,
        COALESCE(SUM(f.actual_sec), 0) AS total,
        COALESCE(SUM(CASE WHEN f.started_at >= ? AND f.started_at < ?
                           THEN f.actual_sec ELSE 0 END), 0) AS today
      FROM focus_sessions f
      JOIN tasks t ON t.id = f.task_id
      WHERE t.project_id IN (${projectIds.map(() => '?').join(',')}) 
        AND f.kind = 'work'
      GROUP BY t.project_id
    `)
    .all(dayStart, dayStart + 86_400, ...projectIds) as Array<{
      project_id: string;
      total: number;
      today: number;
    }>;
  
  // All block counts in one query
  const blockStats = db
    .prepare(`
      SELECT
        COALESCE(b.project_id, t.project_id) AS project_id,
        COUNT(*) AS n
      FROM task_blocks b
      LEFT JOIN tasks t ON t.id = b.task_id
      WHERE (b.project_id IN (${projectIds.map(() => '?').join(',')}) 
             OR t.project_id IN (${projectIds.map(() => '?').join(',')}))
        AND b.start_at >= ? AND b.start_at < ?
      GROUP BY COALESCE(b.project_id, t.project_id)
    `)
    .all(...projectIds, ...projectIds, dayStart, dayStart + 86_400) as Array<{
      project_id: string;
      n: number;
    }>;
  
  // All activity timestamps in one query
  const activityStats = db
    .prepare(`
      SELECT project_id, MAX(ts) AS last FROM (
        SELECT project_id, MAX(updated_at) AS ts FROM tasks 
        WHERE project_id IN (${projectIds.map(() => '?').join(',')})
        GROUP BY project_id
        UNION ALL
        SELECT t.project_id, MAX(COALESCE(f.ended_at, f.started_at)) AS ts
        FROM focus_sessions f
        JOIN tasks t ON t.id = f.task_id
        WHERE t.project_id IN (${projectIds.map(() => '?').join(',')})
        GROUP BY t.project_id
        UNION ALL
        SELECT id AS project_id, MAX(updated_at) AS ts FROM projects 
        WHERE id IN (${projectIds.map(() => '?').join(',')})
        GROUP BY id
      )
      GROUP BY project_id
    `)
    .all(...projectIds, ...projectIds, ...projectIds) as Array<{
      project_id: string;
      last: number | null;
    }>;
  
  // Build lookup maps for O(1) joins
  const taskMap = new Map(taskStats.map(s => [s.project_id, s]));
  const focusMap = new Map(focusStats.map(s => [s.project_id, s]));
  const blockMap = new Map(blockStats.map(s => [s.project_id, s]));
  const activityMap = new Map(activityStats.map(s => [s.project_id, s]));
  
  return projects.map((project): ProjectRollup => {
    const tasks = taskMap.get(project.id) || { total: 0, done: 0, active: 0, backlog: 0, overdue: 0, next_due: null };
    const focus = focusMap.get(project.id) || { total: 0, today: 0 };
    const blocks = blockMap.get(project.id) || { n: 0 };
    const activity = activityMap.get(project.id) || { last: null };
    
    return {
      project,
      taskTotal: tasks.total,
      taskDone: tasks.done,
      taskActive: tasks.active,
      taskBacklog: tasks.backlog,
      overdue: tasks.overdue,
      nextDueAt: tasks.next_due ?? null,
      focusSecToday: focus.today,
      focusSecTotal: focus.total,
      blocksToday: blocks.n,
      lastActivityAt: activity.last ?? null,
    };
  });
}

// ─── Writes ───────────────────────────────────────────────────────────────────

/**
 * Move the knowledge side of the project link.
 *
 * `projects.notebook_id` is the pointer the project UI writes (ProjectDialog's
 * "Linked notebook"), and `notebooks.project_id` / `pages.project_id` /
 * `research_runs.project_id` are the copies a project reads its own knowledge
 * through. Re-pointing a project at a different notebook therefore has to move
 * those copies in both directions — otherwise the project page keeps showing the
 * previous notebook's pages and 100-block research output as its own, or shows
 * nothing at all when `notebook_id` is the only link that was ever set.
 *
 * Plain SQL here rather than a call into `db/workspace.ts`, so the two stores
 * stay independent of each other. `projectId: null` un-scopes the notebook.
 */
function linkNotebookToProject(
  notebookId: string | null,
  projectId: string | null,
): void {
  if (!notebookId) return;
  const db = getDb();
  db.prepare('UPDATE notebooks SET project_id = ? WHERE id = ?').run(
    projectId,
    notebookId,
  );
  db.prepare('UPDATE pages SET project_id = ? WHERE notebook_id = ?').run(
    projectId,
    notebookId,
  );
  db.prepare(
    'UPDATE research_runs SET project_id = ? WHERE notebook_id = ?',
  ).run(projectId, notebookId);
}

/** Create a project. */
export function createProject(opts: {
  name: string;
  description?: string;
  status?: ProjectStatus;
  color?: string;
  icon?: string;
  deadline?: number | null;
  repo_path?: string | null;
  notebook_id?: string | null;
}): Project {
  const id = nanoid();
  const now = Math.floor(Date.now() / 1000);

  const maxSort = (
    getDb()
      .prepare(`SELECT COALESCE(MAX(sort_order), 0) AS m FROM projects`)
      .get() as { m: number }
  ).m;

  getDb()
    .prepare(
      `INSERT INTO projects
         (id, name, description, status, color, icon, deadline, repo_path, notebook_id, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      opts.name,
      opts.description ?? '',
      opts.status ?? 'active',
      opts.color ?? '',
      opts.icon ?? 'folder',
      opts.deadline ?? null,
      opts.repo_path ?? null,
      opts.notebook_id ?? null,
      maxSort + 1,
      now,
      now,
    );

  // Linking an existing notebook at creation time adopts its pages and research
  // as this project's knowledge — the path a user takes to repair a notebook
  // that was never attached.
  linkNotebookToProject(opts.notebook_id ?? null, id);

  return getProject(id)!;
}

/** Patch a project. Only provided fields change. */
export function updateProject(
  id: string,
  patch: Partial<
    Pick<
      Project,
      | 'name'
      | 'description'
      | 'status'
      | 'color'
      | 'icon'
      | 'deadline'
      | 'repo_path'
      | 'notebook_id'
      | 'sort_order'
    >
  >,
): void {
  const now = Math.floor(Date.now() / 1000);
  const sets: string[] = ['updated_at = ?'];
  const values: unknown[] = [now];

  // Read before the write: re-pointing a project at a notebook is a move, so the
  // notebook it is moving away from has to be released afterwards.
  const previousNotebookId =
    patch.notebook_id !== undefined
      ? (getProject(id)?.notebook_id ?? null)
      : null;

  for (const [key, val] of Object.entries(patch)) {
    if (val !== undefined) {
      sets.push(`${key} = ?`);
      values.push(val);
    }
  }

  values.push(id);
  getDb()
    .prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`)
    .run(...values);

  // Re-homing is a move, not a relabel: the previous notebook is released and
  // the new one adopts this project, in one step, after the row is written.
  if (patch.notebook_id !== undefined) {
    const nextNotebookId = patch.notebook_id ?? null;
    if (previousNotebookId !== nextNotebookId) {
      linkNotebookToProject(previousNotebookId, null);
      linkNotebookToProject(nextNotebookId, id);
    }
  }
}

/**
 * Persist a manual project order. Writes `sort_order` by array index in one
 * transaction so a multi-row drag lands atomically — a crash partway through
 * cannot leave two projects claiming the same slot.
 *
 * Deliberately does not touch `updated_at`: moving a card is not work, and
 * `projectRollup.lastActivityAt` uses it to decide whether a project is stale.
 */
export function reorderProjects(orderedIds: string[]): void {
  const db = getDb();
  const stmt = db.prepare(`UPDATE projects SET sort_order = ? WHERE id = ?`);
  const tx = db.transaction(() => {
    orderedIds.forEach((id, index) => stmt.run(index, id));
  });
  tx();
}

/**
 * Apply a disposal action to a single table.
 * - `inbox` → re-home to the Inbox.
 * - `detach` → set `project_id = NULL`.
 * - `delete` → permanently remove rows.
 * - `{ migrate }` → re-home to another project.
 */
function applyDisposal(
  db: ReturnType<typeof getDb>,
  table: string,
  fromId: string,
  action: DisposalAction,
) {
  if (action === 'inbox') {
    db.prepare(
      `UPDATE ${table} SET project_id = ? WHERE project_id = ?`,
    ).run(INBOX_PROJECT_ID, fromId);
  } else if (action === 'detach') {
    db.prepare(
      `UPDATE ${table} SET project_id = NULL WHERE project_id = ?`,
    ).run(fromId);
  } else if (action === 'delete') {
    db.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(fromId);
  } else if (typeof action === 'object' && 'migrate' in action) {
    db.prepare(
      `UPDATE ${table} SET project_id = ? WHERE project_id = ?`,
    ).run(action.migrate, fromId);
  }
}

/**
 * Delete a project with per-category disposal instructions.
 * Every operation runs inside a transaction so the delete is atomic.
 *
 * The Inbox itself cannot be deleted.
 */
export function deleteProjectWithOptions(
  id: string,
  opts: DeleteOptions,
): boolean {
  if (id === INBOX_PROJECT_ID) return false;

  const db = getDb();

  // Studio media lives in per-project folders, so changing `project_id` alone
  // would leave relative paths pointing into the deleted project. Move files
  // and rewrite paths before the project row disappears. Default matches the
  // other user-authored work: re-home to the Inbox.
  const studioDisposal = opts.studioTakes ?? 'inbox';
  if (studioDisposal === 'delete') {
    rehomeStudioTakesForProjectDisposal({
      fromProjectId: id,
      deleteFiles: true,
    });
  } else if (studioDisposal === 'detach') {
    rehomeStudioTakesForProjectDisposal({
      fromProjectId: id,
      toProjectId: null,
    });
  } else if (studioDisposal === 'inbox') {
    rehomeStudioTakesForProjectDisposal({
      fromProjectId: id,
      toProjectId: INBOX_PROJECT_ID,
    });
  } else {
    rehomeStudioTakesForProjectDisposal({
      fromProjectId: id,
      toProjectId: studioDisposal.migrate,
    });
  }

  const tx = db.transaction(() => {
    // User-authored work — defaults to Inbox.
    if (opts.tasks) applyDisposal(db, 'tasks', id, opts.tasks);
    else db.prepare(`UPDATE tasks SET project_id = ? WHERE project_id = ?`).run(
      INBOX_PROJECT_ID,
      id,
    );

    if (opts.documents)
      applyDisposal(db, 'documents', id, opts.documents);
    else
      db.prepare(
        `UPDATE documents SET project_id = ? WHERE project_id = ?`,
      ).run(INBOX_PROJECT_ID, id);

    // Studio takes were already re-homed (or deleted) above, including their
    // project-local files and stored paths.

    // Ephemeral associations — defaults to detach.
    if (opts.terminalSessions)
      applyDisposal(db, 'terminal_sessions', id, opts.terminalSessions);
    else
      db.prepare(
        `UPDATE terminal_sessions SET project_id = NULL WHERE project_id = ?`,
      ).run(id);

    if (opts.chatSessions)
      applyDisposal(db, 'sessions', id, opts.chatSessions);
    else
      db.prepare(
        `UPDATE sessions SET project_id = NULL WHERE project_id = ?`,
      ).run(id);

    // Task blocks are always detached (not user-configurable).
    db.prepare(
      `UPDATE task_blocks SET project_id = NULL WHERE project_id = ?`,
    ).run(id);

    // Optional categories — detach by default.
    if (opts.researchRuns)
      applyDisposal(db, 'research_runs', id, opts.researchRuns);
    else
      db.prepare(
        `UPDATE research_runs SET project_id = NULL WHERE project_id = ?`,
      ).run(id);

    if (opts.soundLabSessions)
      applyDisposal(db, 'soundlab_sessions', id, opts.soundLabSessions);
    else
      db.prepare(
        `UPDATE soundlab_sessions SET project_id = NULL WHERE project_id = ?`,
      ).run(id);

    if (opts.codeProjects)
      applyDisposal(db, 'code_projects', id, opts.codeProjects);
    else
      db.prepare(
        `UPDATE code_projects SET project_id = NULL WHERE project_id = ?`,
      ).run(id);

    // Pages removed by a `delete` disposal also have rows in the FTS5 and RAG
    // indexes, which are not foreign-keyed to `pages`. Collect their ids before
    // the delete so the content stops being searchable (deleted pages were
    // still answering `searchDocs`).
    let doomedPageIds: string[] = [];
    if (opts.knowledgePages === 'delete') {
      doomedPageIds = db
        .prepare<[string], { id: string }>(
          'SELECT id FROM pages WHERE project_id = ?',
        )
        .all(id)
        .map((row) => row.id);
    }

    if (opts.knowledgePages)
      applyDisposal(db, 'pages', id, opts.knowledgePages);
    else
      db.prepare(`UPDATE pages SET project_id = NULL WHERE project_id = ?`).run(
        id,
      );

    if (doomedPageIds.length) forgetPages(doomedPageIds);

    // Finally, remove the project row.
    db.prepare(`DELETE FROM projects WHERE id = ?`).run(id);
  });
  tx();
  return true;
}

/**
 * Delete a project. User-authored work is re-homed to the Inbox rather than
 * deleted; ephemeral associations (blocks, chats, terminal sessions) detach.
 *
 * The Inbox itself cannot be deleted.
 *
 * Delegates to `deleteProjectWithOptions()` with default options for backward
 * compatibility.
 */
export function deleteProject(id: string): boolean {
  return deleteProjectWithOptions(id, {});
}

/** Count tasks in a project (cheap helper for guards and the UI). */
export function countProjectTasks(id: string): number {
  return (
    getDb()
      .prepare(`SELECT COUNT(*) AS n FROM tasks WHERE project_id = ?`)
      .get(id) as { n: number }
  ).n;
}

/**
 * Fetch all workspace resources scoped to a project, capped at 5 items per
 * category. Used by the context renderer to surface cross-workspace awareness
 * to agents — so a copilot can say "I see 3 studio takes for this project"
 * rather than flying blind.
 *
 * Best-effort: returns an empty object on any query failure rather than
 * throwing, so a broken table never breaks a turn.
 */
export function projectResources(id: string): ProjectResources {
  const db = getDb();
  const limit = 5;

  try {
    const studioTakes = db
      .prepare(
        `SELECT id, title, duration_ms, source_type
           FROM studio_takes
          WHERE project_id = ?
       ORDER BY created_at DESC
          LIMIT ?`,
      )
      .all(id, limit) as Array<{
        id: string;
        title: string;
        duration_ms: number;
        source_type: string;
      }>;

    const documents = db
      .prepare(
        `SELECT id, title, template_id
           FROM documents
          WHERE project_id = ?
       ORDER BY updated_at DESC
          LIMIT ?`,
      )
      .all(id, limit) as Array<{
        id: string;
        title: string;
        template_id: string;
      }>;

    const researchRuns = db
      .prepare(
        `SELECT id, question, status
           FROM research_runs
          WHERE project_id = ?
       ORDER BY created_at DESC
          LIMIT ?`,
      )
      .all(id, limit) as Array<{
        id: string;
        question: string;
        status: string;
      }>;

    const terminalSessions = db
      .prepare(
        `SELECT id, title, goal, status
           FROM terminal_sessions
          WHERE project_id = ?
       ORDER BY updated_at DESC
          LIMIT ?`,
      )
      .all(id, limit) as Array<{
        id: string;
        title: string;
        goal: string;
        status: string;
      }>;

    const soundLabSessions = db
      .prepare(
        `SELECT id, title, bpm, key_signature
           FROM soundlab_sessions
          WHERE project_id = ?
       ORDER BY updated_at DESC
          LIMIT ?`,
      )
      .all(id, limit) as Array<{
        id: string;
        title: string;
        bpm: number;
        key_signature: string;
      }>;

    const knowledgePages = db
      .prepare(
        `SELECT id, title
           FROM pages
          WHERE project_id = ?
       ORDER BY updated_at DESC
          LIMIT ?`,
      )
      .all(id, limit) as Array<{ id: string; title: string }>;

    const codeProjects = db
      .prepare(
        `SELECT id, name, directory, index_status
           FROM code_projects
          WHERE project_id = ?
       ORDER BY updated_at DESC`,
      )
      .all(id) as Array<{
        id: string;
        name: string;
        directory: string;
        index_status: string;
      }>;

    const chatSessions = db
      .prepare(
        `SELECT id, title
           FROM sessions
          WHERE project_id = ?
       ORDER BY updated_at DESC
          LIMIT ?`,
      )
      .all(id, limit) as Array<{ id: string; title: string }>;

    return {
      studioTakes: studioTakes.map((r) => ({
        id: r.id,
        title: r.title,
        durationMs: r.duration_ms,
        sourceType: r.source_type,
      })),
      documents: documents.map((r) => ({
        id: r.id,
        title: r.title,
        templateId: r.template_id,
      })),
      researchRuns: researchRuns.map((r) => ({
        id: r.id,
        question: r.question,
        status: r.status,
      })),
      terminalSessions: terminalSessions.map((r) => ({
        id: r.id,
        title: r.title,
        goal: r.goal,
        status: r.status,
      })),
      soundLabSessions: soundLabSessions.map((r) => ({
        id: r.id,
        title: r.title,
        bpm: r.bpm,
        keySignature: r.key_signature,
      })),
      knowledgePages: knowledgePages.map((r) => ({
        id: r.id,
        title: r.title,
      })),
      codeProjects: codeProjects.map((r) => ({
        id: r.id,
        name: r.name,
        directory: r.directory,
        indexStatus: r.index_status,
      })),
      chatSessions: chatSessions.map((r) => ({
        id: r.id,
        title: r.title,
      })),
    };
  } catch {
    // Best-effort: a broken table must not break a turn.
    return {
      studioTakes: [],
      documents: [],
      researchRuns: [],
      terminalSessions: [],
      soundLabSessions: [],
      knowledgePages: [],
      codeProjects: [],
      chatSessions: [],
    };
  }
}
