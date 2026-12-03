/**
 * components/studio/copilot/StudioCopilotSessionBrowser.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Modal dialog for browsing and loading previous Studio Copilot chat sessions.
 *
 * Shows all sessions for a take, with timestamps, message counts, and quick
 * actions to load, rename, or delete a session.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React, { useState, useEffect } from 'react';
import {
  MessageSquareIcon,
  Clock3Icon,
  TrashIcon,
  CheckIcon,
  LoaderIcon,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useIpcInvoke } from '@/hooks/use-ipc';
import type { Session } from '@/main/db/sessions';
import type { UIMessage } from 'ai';

export interface StudioCopilotSessionBrowserProps {
  sessions: Session[];
  currentSessionId: string;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => Promise<boolean>;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

interface SessionWithMessageCount extends Session {
  messageCount: number;
}

export function StudioCopilotSessionBrowser({
  sessions,
  currentSessionId,
  onSelectSession,
  onDeleteSession,
  open: controlledOpen,
  onOpenChange: onControlledOpenChange,
}: StudioCopilotSessionBrowserProps) {
  const ipcInvoke = useIpcInvoke();
  const [internalOpen, setInternalOpen] = useState(false);
  const [isOpen, setIsOpen] = controlledOpen !== undefined
    ? [controlledOpen, onControlledOpenChange || (() => {})]
    : [internalOpen, setInternalOpen];
  const [sessionsWithCounts, setSessionsWithCounts] = useState<
    SessionWithMessageCount[]
  >([]);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState('');
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());
  const [loadingId, setLoadingId] = useState<string | null>(null);

  // Load message counts for each session
  useEffect(() => {
    const loadCounts = async () => {
      const withCounts = await Promise.all(
        sessions.map(async (session) => {
          try {
            const messages = await ipcInvoke<UIMessage[]>(
              'sessions:messages',
              { id: session.id },
            );
            return {
              ...session,
              messageCount: messages.length,
            };
          } catch {
            return { ...session, messageCount: 0 };
          }
        }),
      );
      // Sort by most recent first
      setSessionsWithCounts(
        withCounts.sort(
          (a, b) => (b.updated_at || 0) - (a.updated_at || 0),
        ),
      );
    };
    if (isOpen && sessions.length > 0) {
      loadCounts();
    }
  }, [isOpen, sessions, ipcInvoke]);

  const handleSelectSession = async (sessionId: string) => {
    setLoadingId(sessionId);
    try {
      onSelectSession(sessionId);
      setIsOpen(false);
    } finally {
      setLoadingId(null);
    }
  };

  const handleDelete = async (sessionId: string) => {
    setDeletingIds((prev) => new Set(prev).add(sessionId));
    try {
      const removed = await onDeleteSession(sessionId);
      if (removed) {
        setSessionsWithCounts((prev) =>
          prev.filter((s) => s.id !== sessionId),
        );
      }
    } finally {
      setDeletingIds((prev) => {
        const next = new Set(prev);
        next.delete(sessionId);
        return next;
      });
    }
  };

  const handleRename = async (sessionId: string) => {
    if (!renamingValue.trim()) return;
    try {
      await ipcInvoke('sessions:rename', {
        id: sessionId,
        title: renamingValue.trim(),
      });
      setSessionsWithCounts((prev) =>
        prev.map((s) =>
          s.id === sessionId ? { ...s, title: renamingValue.trim() } : s,
        ),
      );
      setRenamingId(null);
      setRenamingValue('');
    } catch (err) {
      console.error('Failed to rename session:', err);
    }
  };

  const formatDate = (timestamp: number) => {
    const date = new Date(timestamp * 1000);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="text-xs text-muted-foreground hover:text-foreground transition-colors"
          title="Browse chat sessions"
        >
          <MessageSquareIcon className="w-3.5 h-3.5" />
          <span className="sr-only">Browse sessions</span>
        </button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">
            Chat Sessions
          </DialogTitle>
          <DialogDescription className="text-xs">
            Browse and manage Studio Copilot chat history for this take.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-1">
          {sessionsWithCounts.length === 0 ? (
            <div className="flex h-32 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border/60 p-4 text-center">
              <MessageSquareIcon className="h-5 w-5 text-muted-foreground/50" />
              <p className="text-xs text-muted-foreground">
                No chat sessions yet. Start a conversation to create one.
              </p>
            </div>
          ) : (
            sessionsWithCounts.map((session) => (
              <div
                key={session.id}
                className={cn(
                  'group flex items-center gap-2 rounded-md border p-2 transition-all hover:border-primary/50',
                  session.id === currentSessionId
                    ? 'border-primary/60 bg-primary/5'
                    : 'border-border/40 hover:bg-secondary/40',
                )}
              >
                <button
                  type="button"
                  onClick={() => handleSelectSession(session.id)}
                  disabled={loadingId === session.id || session.id === currentSessionId}
                  className="flex-1 min-w-0 text-left transition-opacity disabled:opacity-50"
                >
                  <div className="flex items-start gap-2">
                    <div className="flex-1 min-w-0 pt-0.5">
                      {renamingId === session.id ? (
                        <Input
                          autoFocus
                          value={renamingValue}
                          onChange={(e) => setRenamingValue(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleRename(session.id);
                            } else if (e.key === 'Escape') {
                              setRenamingId(null);
                              setRenamingValue('');
                            }
                            e.stopPropagation();
                          }}
                          className="h-6 text-xs"
                          placeholder="Rename session..."
                        />
                      ) : (
                        <>
                          <p className="text-xs font-medium text-foreground truncate">
                            {session.title}
                          </p>
                          <div className="flex items-center gap-1.5 mt-1">
                            <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground">
                              <MessageSquareIcon className="w-2.5 h-2.5" />
                              {session.messageCount}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground">
                              <Clock3Icon className="w-2.5 h-2.5" />
                              {formatDate(session.updated_at)}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                    {loadingId === session.id && (
                      <LoaderIcon className="w-3.5 h-3.5 text-primary animate-spin shrink-0" />
                    )}
                  </div>
                </button>

                {session.id === currentSessionId && (
                  <CheckIcon className="w-3.5 h-3.5 text-primary shrink-0" />
                )}

                <div className="hidden group-hover:flex items-center gap-1">
                  {renamingId === session.id ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-5 w-5 p-0 text-muted-foreground hover:text-foreground"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRename(session.id);
                      }}
                    >
                      <CheckIcon className="w-3 h-3" />
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-5 w-5 p-0 text-muted-foreground hover:text-foreground"
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenamingId(session.id);
                        setRenamingValue(session.title);
                      }}
                    >
                      <span className="sr-only">Rename</span>
                      <span className="text-[10px] font-semibold">✎</span>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-5 w-5 p-0 text-muted-foreground hover:text-destructive disabled:opacity-50"
                    disabled={
                      deletingIds.has(session.id) ||
                      session.id === currentSessionId
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(session.id);
                    }}
                  >
                    <TrashIcon className="w-3 h-3" />
                    <span className="sr-only">Delete</span>
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>

        <Button
          size="sm"
          variant="outline"
          className="w-full text-xs mt-2"
          onClick={() => {
            setIsOpen(false);
          }}
        >
          Close
        </Button>
      </DialogContent>
    </Dialog>
  );
}
