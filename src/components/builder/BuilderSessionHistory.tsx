/**
 * components/builder/BuilderSessionHistory.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Recent session recovery and orphaned-worktree cleanup in the Builder's empty
 * conversation state.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useState } from 'react';
import {
  AlertTriangleIcon,
  ArchiveRestoreIcon,
  Loader2Icon,
  Trash2Icon,
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useBuilderSessionHistory } from '@/hooks/use-builder-session-history';
import { cn } from '@/lib/utils';

function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  return `${days}d ago`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function BuilderSessionHistory() {
  const {
    sessions,
    worktrees,
    loading,
    restoreSession,
    deleteSession,
    cleanupWorktree,
  } = useBuilderSessionHistory();
  const [deleteConfirm, setDeleteConfirm] = useState<{
    id: string;
    title: string;
  } | null>(null);

  const orphanedWorktrees = worktrees.filter((worktree) => worktree.orphaned);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground/60">
        <Loader2Icon className="size-3 animate-spin" />
        <span>Loading session history…</span>
      </div>
    );
  }

  if (sessions.length === 0 && orphanedWorktrees.length === 0) return null;

  return (
    <div className="flex w-full flex-col gap-3">
      {sessions.length > 0 && (
        <section className="flex flex-col gap-2 border-t border-border/50 pt-3">
          <h3 className="text-xs font-medium text-muted-foreground">
            Recent sessions
          </h3>
          <div className="flex flex-col gap-1">
            {sessions.slice(0, 5).map((session) => (
              <div
                key={session.id}
                className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-accent/30"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-foreground">
                    {session.title || session.workspace_name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {session.repo_directory}
                    {session.branch ? ` · ${session.branch}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="text-[10px] text-muted-foreground/70">
                    {formatRelativeTime(session.created_at * 1000)}
                  </span>
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[10px] font-medium',
                      session.status === 'detached'
                        ? 'bg-blue-500/10 text-blue-600'
                        : session.status === 'discarded'
                          ? 'bg-muted text-muted-foreground'
                          : 'bg-green-500/10 text-green-600',
                    )}
                  >
                    {session.status}
                  </span>
                  {session.status === 'detached' && (
                    <button
                      type="button"
                      aria-label={`Restore ${session.title || session.workspace_name}`}
                      onClick={() => void restoreSession(session.id)}
                      className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                      title="Restore session"
                    >
                      <ArchiveRestoreIcon className="size-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Delete ${session.title || session.workspace_name}`}
                    onClick={() =>
                      setDeleteConfirm({
                        id: session.id,
                        title: session.title || session.workspace_name,
                      })
                    }
                    className="rounded p-1 text-muted-foreground/60 hover:bg-destructive/10 hover:text-destructive"
                    title="Delete session and worktree"
                  >
                    <Trash2Icon className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {orphanedWorktrees.length > 0 && (
        <section className="flex flex-col gap-2 rounded-md border border-amber-500/20 bg-amber-500/5 p-3">
          <h3 className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            <AlertTriangleIcon className="size-3" />
            Orphaned worktrees
          </h3>
          <p className="text-xs text-muted-foreground">
            These worktrees are not linked to an active session. Remove one to
            free disk space.
          </p>
          <div className="flex flex-col gap-1">
            {orphanedWorktrees.map((worktree) => (
              <div
                key={worktree.path}
                className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-accent/30"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-foreground">
                    {worktree.path.split('/').pop()}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {formatSize(worktree.sizeBytes)} ·{' '}
                    {formatRelativeTime(Date.now() - worktree.ageMs)}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Remove worktree ${worktree.path}`}
                  onClick={() => void cleanupWorktree(worktree.path)}
                  className="shrink-0 rounded p-1 text-muted-foreground/60 hover:bg-destructive/10 hover:text-destructive"
                  title="Remove worktree"
                >
                  <Trash2Icon className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <AlertDialog
        open={deleteConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete session?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete{' '}
              <span className="font-medium text-foreground">
                {deleteConfirm?.title}
              </span>{' '}
              and remove its isolated worktree. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={async () => {
                if (!deleteConfirm) return;
                await deleteSession(deleteConfirm.id, true);
                setDeleteConfirm(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}