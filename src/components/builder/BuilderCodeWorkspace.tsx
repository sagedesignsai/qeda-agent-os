/**
 * components/builder/BuilderCodeWorkspace.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Code explorer + editable document surface for the active Builder workspace.
 *
 * EVERY OPEN FILE IS A DOCUMENT, NOT A SELECTION
 * ──────────────────────────────────────────────
 * Selecting a file opens a tab; the buffer, its saved baseline, and its dirty
 * state live per path. Moving between tabs therefore keeps unsaved edits, and
 * Monaco keeps a model per path so undo history and view state survive the
 * switch. The tree is a navigator, not the editor's value source after the
 * first read — the document state is.
 *
 * SAVE GOES THROUGH ELECTRON, NOT A BROWSER DOWNLOAD
 * ──────────────────────────────────────────────────
 * `Ctrl/Cmd+S` (registered by `BuilderCodeEditor`) and the toolbar button call
 * `builder:workspace-file-write`. Main resolves the path inside the active
 * worktree, refuses symlinks/outside paths/binary content/over-large files, and
 * writes atomically. The renderer never imports Node; it only asks.
 *
 * The workspace is the agent's worktree, so an edit made here is an edit the
 * agent can see — and vice versa. Clean open documents are re-read when the
 * tree refreshes after a tool completes, so the editor does not keep showing
 * pre-agent contents. A dirty document is never overwritten by that refresh.
 *
 * Files the read IPC had to truncate are opened read-only. Saving a partial
 * buffer would delete the bytes that were never loaded.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BracesIcon,
  FileCode2Icon,
  FileIcon,
  FileJson2Icon,
  FileTextIcon,
  FolderClosedIcon,
  Loader2Icon,
  RotateCcwIcon,
  SaveIcon,
  SearchIcon,
  XIcon,
} from 'lucide-react';
import {
  FileTree,
  FileTreeFile,
  FileTreeFolder,
} from '@/components/ai-elements/file-tree';
import { BuilderCodeEditor } from '@/components/builder/BuilderCodeEditor';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { BuilderFile, BuilderFileNode } from '@/lib/builder/workspace';

interface BuilderCodeWorkspaceProps {
  files?: BuilderFileNode[];
  selectedPath?: string;
  onSelectFile?: (path: string) => void;
  loading?: boolean;
  /** Called after a successful save so the host can refresh tree + diff. */
  onFileSaved?: () => void;
}

interface BuilderDocument {
  path: string;
  content: string;
  /** Last content known to be on disk; the dirty baseline. */
  savedContent: string;
  language?: string;
  truncated: boolean;
  loading: boolean;
  error: string | null;
}

type FileReadResult = {
  content: string;
  language?: string;
  truncated: boolean;
};

function readBuilderDocument(path: string): Promise<FileReadResult> {
  return window.electron.ipc.invoke<FileReadResult>(
    'builder:workspace-file-read',
    { filePath: path },
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function BuilderCodeWorkspace({
  files = [],
  selectedPath,
  onSelectFile,
  loading = false,
  onFileSaved,
}: BuilderCodeWorkspaceProps) {
  const [query, setQuery] = useState('');
  const [internalSelectedPath, setInternalSelectedPath] = useState('');
  const activePath = selectedPath ?? internalSelectedPath;
  const visibleFiles = useMemo(
    () => filterFileTree(files, query),
    [files, query],
  );
  const selectedFile = findFile(files, activePath);
  const totalFiles = countFiles(files);

  const [documents, setDocuments] = useState<Record<string, BuilderDocument>>(
    {},
  );
  const [tabOrder, setTabOrder] = useState<string[]>([]);
  const [savingPath, setSavingPath] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const documentsRef = useRef(documents);
  documentsRef.current = documents;
  const tabOrderRef = useRef(tabOrder);
  tabOrderRef.current = tabOrder;

  const activeDocument = activePath ? documents[activePath] : undefined;

  const openDocument = useCallback(async (path: string) => {
    setDocuments((current) => {
      const existing = current[path];
      if (existing && !existing.error) return current;
      return {
        ...current,
        [path]: {
          path,
          content: existing?.content ?? '',
          savedContent: existing?.savedContent ?? '',
          language: existing?.language,
          truncated: existing?.truncated ?? false,
          loading: true,
          error: null,
        },
      };
    });
    try {
      const result = await readBuilderDocument(path);
      setDocuments((current) => {
        const latest = current[path];
        // Closed (or replaced) while the read was in flight.
        if (!latest || !latest.loading) return current;
        return {
          ...current,
          [path]: {
            ...latest,
            content: result.content,
            savedContent: result.content,
            language: result.language,
            truncated: result.truncated,
            loading: false,
            error: null,
          },
        };
      });
    } catch (error) {
      setDocuments((current) => {
        const latest = current[path];
        if (!latest) return current;
        return {
          ...current,
          [path]: {
            ...latest,
            loading: false,
            error: errorMessage(error),
          },
        };
      });
    }
  }, []);

  // Open (or switch to) the file the tree selected.
  useEffect(() => {
    if (!activePath) return;
    setTabOrder((order) =>
      order.includes(activePath) ? order : [...order, activePath],
    );
    if (!documentsRef.current[activePath]) {
      void openDocument(activePath);
    }
  }, [activePath, openDocument]);

  // After a tool completes, the tree reloads. Re-read clean documents so the
  // editor reflects the agent's edits; never clobber a buffer with unsaved work.
  useEffect(() => {
    for (const path of tabOrderRef.current) {
      const doc = documentsRef.current[path];
      if (!doc || doc.loading || doc.error) continue;
      if (doc.content !== doc.savedContent) continue;
      void readBuilderDocument(path)
        .then((result) => {
          setDocuments((current) => {
            const latest = current[path];
            if (!latest || latest.content !== latest.savedContent)
              return current;
            if (latest.content === result.content) return current;
            return {
              ...current,
              [path]: {
                ...latest,
                content: result.content,
                savedContent: result.content,
                language: result.language,
                truncated: result.truncated,
              },
            };
          });
          return undefined;
        })
        .catch(() => {
          // Keep the last known contents; a failed refresh is not a save.
        });
    }
    // Only a new tree means the workspace may have changed underneath us; the
    // refs above carry the open documents without retriggering this effect.
  }, [files]);

  const selectFile = (path: string) => {
    // FileTreeFolder also emits onSelect when its label is clicked. Directories
    // are navigable tree nodes, not editor documents; only select paths that
    // resolve to an actual file in the loaded workspace tree.
    if (!findFile(files, path)) return;
    setInternalSelectedPath(path);
    onSelectFile?.(path);
  };

  const updateContent = (path: string, content: string) => {
    setDocuments((current) => {
      const doc = current[path];
      if (!doc || doc.content === content) return current;
      return { ...current, [path]: { ...doc, content } };
    });
  };

  const saveDocument = useCallback(
    async (path: string) => {
      const doc = documentsRef.current[path];
      if (!doc || doc.loading || doc.truncated) return;
      if (doc.content === doc.savedContent) return;
      const contentToSave = doc.content;
      setSavingPath(path);
      setSaveError(null);
      try {
        await window.electron.ipc.invoke('builder:workspace-file-write', {
          filePath: path,
          content: contentToSave,
        });
        setDocuments((current) => {
          const latest = current[path];
          if (!latest) return current;
          return {
            ...current,
            [path]: {
              ...latest,
              // Keep the newest buffer: if it changed while the write was in
              // flight, the document stays dirty instead of claiming the newer
              // text was saved.
              savedContent: contentToSave,
            },
          };
        });
        onFileSaved?.();
      } catch (error) {
        setSaveError(errorMessage(error));
      } finally {
        setSavingPath(null);
      }
    },
    [onFileSaved],
  );

  const revertDocument = async (path: string) => {
    const doc = documentsRef.current[path];
    if (!doc) return;
    setSaveError(null);
    setDocuments((current) => ({
      ...current,
      [path]: { ...doc, loading: true },
    }));
    try {
      const result = await readBuilderDocument(path);
      setDocuments((current) => {
        const latest = current[path];
        if (!latest) return current;
        return {
          ...current,
          [path]: {
            ...latest,
            content: result.content,
            savedContent: result.content,
            language: result.language,
            truncated: result.truncated,
            loading: false,
            error: null,
          },
        };
      });
    } catch (error) {
      setDocuments((current) => {
        const latest = current[path];
        if (!latest) return current;
        return {
          ...current,
          [path]: { ...latest, loading: false, error: errorMessage(error) },
        };
      });
    }
  };

  const revealDocument = async (path: string) => {
    try {
      await window.electron.ipc.invoke('builder:workspace-file-reveal', {
        filePath: path,
      });
    } catch (error) {
      setSaveError(errorMessage(error));
    }
  };

  const closeDocument = (path: string) => {
    const doc = documentsRef.current[path];
    if (
      doc &&
      doc.content !== doc.savedContent &&
      !window.confirm(`Discard unsaved changes to ${path}?`)
    ) {
      return;
    }
    setDocuments((current) => {
      const next = { ...current };
      delete next[path];
      return next;
    });
    setTabOrder((order) => order.filter((entry) => entry !== path));
    if (activePath === path) {
      const index = tabOrder.indexOf(path);
      const nextPath = tabOrder[index + 1] ?? tabOrder[index - 1] ?? '';
      setInternalSelectedPath(nextPath);
      onSelectFile?.(nextPath);
    }
  };

  const dirty = activeDocument
    ? activeDocument.content !== activeDocument.savedContent
    : false;
  const saving = Boolean(activePath && savingPath === activePath);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-background">
      <aside className="flex w-[min(34%,248px)] min-w-[168px] shrink-0 flex-col border-r border-border/60 bg-card/25 sm:w-[min(31%,280px)]">
        {/* Explorer header: a label and the file count. */}
        <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border/50 px-3">
          <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Files
          </span>
          <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-muted px-1 text-xs leading-none tabular-nums text-muted-foreground">
            {loading ? '—' : totalFiles}
          </span>
        </div>

        <div className="p-2">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-2 top-1/2 size-3 -translate-y-1/2 text-muted-foreground/70" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter files"
              aria-label="Filter workspace files"
              className="h-7 border-border/50 bg-background/70 pl-7 pr-7 text-xs shadow-none focus-visible:ring-1"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                aria-label="Clear file filter"
              >
                <XIcon className="size-3" />
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-1.5 pb-2">
          {loading ? (
            <div className="space-y-2 px-2 py-3" aria-label="Loading files">
              {[0, 1, 2, 3].map((item) => (
                <div
                  key={item}
                  className="h-5 animate-pulse rounded bg-muted/60"
                  style={{ width: `${88 - item * 9}%` }}
                />
              ))}
            </div>
          ) : visibleFiles.length > 0 ? (
            <FileTree
              defaultExpanded={new Set(['src'])}
              selectedPath={activePath}
              onSelect={selectFile}
              className="border-0 bg-transparent px-0 py-1 text-xs"
            >
              {visibleFiles.map((node) => (
                <FileNodeView key={node.path} node={node} />
              ))}
            </FileTree>
          ) : (
            <div className="flex flex-col items-center px-3 py-8 text-center">
              <div className="mb-2 flex size-8 items-center justify-center rounded-lg border border-border/50 bg-background/70 text-muted-foreground">
                {query ? (
                  <SearchIcon className="size-3.5" />
                ) : (
                  <FolderClosedIcon className="size-3.5" />
                )}
              </div>
              <p className="text-sm font-medium">
                {query ? 'No matching files' : 'Workspace is empty'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {query
                  ? 'Try a shorter name or path.'
                  : 'Project files will appear here when a build workspace is ready.'}
              </p>
            </div>
          )}
        </div>
      </aside>

      <section
        className="flex min-w-0 flex-1 flex-col"
        aria-label="Code editor"
      >
        {/* Document header: path, language, and the write/reveal actions. */}
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border/50 px-3">
          <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {selectedFile ? (
              <>
                <span className="truncate font-mono text-foreground/85">
                  {selectedFile.path}
                </span>
                {selectedFile.change && (
                  <ChangeBadge kind={selectedFile.change} />
                )}
                {dirty && (
                  <span
                    className="size-1.5 shrink-0 rounded-full bg-amber-500"
                    title="Unsaved changes"
                  />
                )}
              </>
            ) : (
              <>
                <BracesIcon className="size-3.5" />
                <span>Editor</span>
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {saving && (
              <Loader2Icon className="size-3 animate-spin text-muted-foreground/50" />
            )}
            <Badge
              variant="outline"
              className="h-5 px-1.5 text-xs font-normal text-muted-foreground"
            >
              {activeDocument?.language ??
                selectedFile?.language ??
                'plain text'}
            </Badge>
            {activeDocument?.truncated && (
              <Badge
                variant="outline"
                className="h-5 px-1.5 text-xs font-normal text-amber-600 dark:text-amber-400"
                title="This file is larger than the editor's read limit; it is open read-only so saving cannot drop the unloaded part."
              >
                truncated · read-only
              </Badge>
            )}
            {activePath && (
              <>
                <Button
                  size="xs"
                  variant="ghost"
                  className="h-6 gap-1 px-1.5 text-xs"
                  onClick={() => void revealDocument(activePath)}
                  title="Show this file in the OS file manager"
                >
                  <FolderClosedIcon className="size-3" />
                  Reveal
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className="h-6 gap-1 px-1.5 text-xs"
                  onClick={() => void revertDocument(activePath)}
                  disabled={!dirty || saving || activeDocument?.loading}
                  title="Discard unsaved changes and reload from disk"
                >
                  <RotateCcwIcon className="size-3" />
                  Revert
                </Button>
                <Button
                  size="xs"
                  variant="default"
                  className="h-6 gap-1 px-1.5 text-xs"
                  onClick={() => void saveDocument(activePath)}
                  disabled={
                    !dirty ||
                    saving ||
                    activeDocument?.loading ||
                    activeDocument?.truncated ||
                    Boolean(activeDocument?.error)
                  }
                  title="Save (⌘S / Ctrl+S)"
                >
                  <SaveIcon className="size-3" />
                  {saving ? 'Saving…' : 'Save'}
                </Button>
              </>
            )}
          </div>
        </div>

        {tabOrder.length > 0 && (
          <div
            role="tablist"
            aria-label="Open files"
            className="flex h-8 shrink-0 items-stretch gap-px overflow-x-auto border-b border-border/50 bg-card/30"
          >
            {tabOrder.map((path) => {
              const doc = documents[path];
              const isActive = path === activePath;
              const tabDirty = doc ? doc.content !== doc.savedContent : false;
              return (
                <div
                  key={path}
                  className={cn(
                    'group flex min-w-0 shrink-0 items-center border-r border-border/40 pl-2 pr-1',
                    isActive
                      ? 'bg-background text-foreground'
                      : 'text-muted-foreground hover:bg-card/60',
                  )}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => selectFile(path)}
                    className="flex min-w-0 items-center gap-1.5 text-xs"
                    title={path}
                  >
                    <FileTypeIcon
                      file={{
                        path,
                        name: path.split('/').pop() ?? path,
                        kind: 'file',
                      }}
                    />
                    <span className="max-w-[140px] truncate font-mono">
                      {path.split('/').pop()}
                    </span>
                    {tabDirty && (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-amber-500"
                        aria-label="Unsaved changes"
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => closeDocument(path)}
                    className="ml-1 flex size-4 items-center justify-center rounded text-muted-foreground/70 hover:bg-muted hover:text-foreground"
                    aria-label={`Close ${path}`}
                  >
                    <XIcon className="size-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {saveError && (
          <div className="flex shrink-0 items-start gap-1.5 border-b border-destructive/20 bg-destructive/5 px-3 py-1.5 text-xs text-destructive">
            <span className="min-w-0 break-words">{saveError}</span>
            <button
              type="button"
              onClick={() => setSaveError(null)}
              className="ml-auto shrink-0 rounded p-0.5 hover:bg-destructive/10"
              aria-label="Dismiss save error"
            >
              <XIcon className="size-3" />
            </button>
          </div>
        )}

        {activeDocument?.error ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center">
            <p className="max-w-xs text-sm leading-relaxed text-destructive">
              {activeDocument.error}
            </p>
          </div>
        ) : activeDocument?.loading ? (
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <Loader2Icon className="size-5 animate-spin text-muted-foreground/40" />
          </div>
        ) : activeDocument ? (
          <div className="min-h-0 flex-1">
            <BuilderCodeEditor
              path={activeDocument.path}
              value={activeDocument.content}
              language={activeDocument.language ?? selectedFile?.language}
              readOnly={activeDocument.truncated}
              onChange={(value) => updateContent(activeDocument.path, value)}
              onSave={() => void saveDocument(activeDocument.path)}
            />
          </div>
        ) : selectedFile ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center">
            <p className="text-sm text-muted-foreground">
              Loading file contents&hellip;
            </p>
          </div>
        ) : (
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-background px-6 py-10">
            <div className="pointer-events-none absolute inset-0 opacity-30 [background-image:radial-gradient(var(--border)_0.65px,transparent_0.65px)] [background-size:15px_15px]" />
            <div className="relative flex max-w-xs flex-col items-center text-center">
              <div className="mb-3 flex size-10 items-center justify-center rounded-xl border border-border/60 bg-card text-muted-foreground shadow-sm">
                <FileCode2Icon className="size-4" />
              </div>
              <p className="text-sm font-medium">
                {totalFiles > 0
                  ? 'Choose a file to edit'
                  : 'Nothing to inspect yet'}
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {totalFiles > 0
                  ? 'Select a file from the explorer to open it. Edits save straight to the workspace.'
                  : 'When the workspace is created, source files will be available here for review.'}
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function FileNodeView({ node }: { node: BuilderFileNode }) {
  if (node.kind === 'file') {
    return (
      <FileTreeFile
        path={node.path}
        name={node.name}
        icon={<FileTypeIcon file={node} />}
        className="text-xs"
      />
    );
  }

  return (
    <FileTreeFolder path={node.path} name={node.name} className="text-xs">
      {node.children.map((child) => (
        <FileNodeView key={child.path} node={child} />
      ))}
    </FileTreeFolder>
  );
}

function FileTypeIcon({ file }: { file: BuilderFile }) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const className = cn(
    'size-3.5',
    file.change === 'added'
      ? 'text-emerald-500'
      : file.change === 'modified'
        ? 'text-amber-500'
        : file.change === 'deleted'
          ? 'text-destructive'
          : 'text-muted-foreground/75',
  );
  if (extension === 'json') return <FileJson2Icon className={className} />;
  if (['tsx', 'ts', 'jsx', 'js', 'css', 'html'].includes(extension ?? '')) {
    return <FileCode2Icon className={className} />;
  }
  if (['md', 'mdx', 'txt'].includes(extension ?? '')) {
    return <FileTextIcon className={className} />;
  }
  return <FileIcon className={className} />;
}

function ChangeBadge({ kind }: { kind: NonNullable<BuilderFile['change']> }) {
  const label = kind === 'added' ? 'A' : kind === 'deleted' ? 'D' : 'M';
  return (
    <span
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded text-xs font-semibold leading-none',
        kind === 'added'
          ? 'bg-emerald-500/10 text-emerald-600'
          : kind === 'deleted'
            ? 'bg-destructive/10 text-destructive'
            : 'bg-amber-500/10 text-amber-600',
      )}
    >
      {label}
    </span>
  );
}

function filterFileTree(
  nodes: BuilderFileNode[],
  query: string,
): BuilderFileNode[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return nodes;
  const filtered: BuilderFileNode[] = [];
  for (const node of nodes) {
    if (node.kind === 'file') {
      if (`${node.path} ${node.name}`.toLowerCase().includes(normalized)) {
        filtered.push(node);
      }
      continue;
    }
    const children = filterFileTree(node.children, normalized);
    if (
      `${node.path} ${node.name}`.toLowerCase().includes(normalized) ||
      children.length
    ) {
      filtered.push({ ...node, children });
    }
  }
  return filtered;
}

function findFile(
  nodes: BuilderFileNode[],
  path: string,
): BuilderFile | undefined {
  for (const node of nodes) {
    if (node.path === path && node.kind === 'file') return node;
    if (node.kind === 'directory') {
      const file = findFile(node.children, path);
      if (file) return file;
    }
  }
  return undefined;
}

function countFiles(nodes: BuilderFileNode[]): number {
  return nodes.reduce(
    (total, node) =>
      total + (node.kind === 'file' ? 1 : countFiles(node.children)),
    0,
  );
}
