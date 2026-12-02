/**
 * components/builder/BuilderCodeEditor.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The Monaco host for one Builder document.
 *
 * Models are keyed by `path`, so switching tabs restores the caret/scroll
 * position and keeps per-file undo history instead of sharing one buffer.
 * `keepCurrentModel` is deliberate: a tab is a document, and closing it is the
 * only thing that should end its model.
 *
 * SAVE IS A COMMAND, NOT A BUTTON-ONLY AFFORDANCE
 * ───────────────────────────────────────────────
 * `Ctrl/Cmd+S` is registered on the editor itself so it works while the caret
 * is in the code and is offered to the OS/browser only after we handle it.
 * The parent owns what "save" means (an IPC write); this component only routes
 * the keystroke.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useRef } from 'react';
import Editor, { loader, type OnMount } from '@monaco-editor/react';
import { Loader2Icon } from 'lucide-react';
import { useTheme } from 'next-themes';
import { monaco } from '@/renderer/monaco';

// Hand the component the bundled instance instead of letting it download one.
loader.config({ monaco });

interface BuilderCodeEditorProps {
  /** Workspace-relative path; doubles as the Monaco model URI. */
  path: string;
  value: string;
  language?: string;
  readOnly?: boolean;
  onChange?: (value: string) => void;
  onSave?: () => void;
}

export function BuilderCodeEditor({
  path,
  value,
  language,
  readOnly = false,
  onChange,
  onSave,
}: BuilderCodeEditorProps) {
  const { resolvedTheme } = useTheme();
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  const handleMount: OnMount = (editor) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () =>
      onSaveRef.current?.(),
    );
  };

  return (
    <Editor
      path={`file:///${path}`}
      value={value}
      language={language || 'plaintext'}
      theme={resolvedTheme === 'dark' ? 'vs-dark' : 'light'}
      onChange={(next) => onChange?.(next ?? '')}
      onMount={handleMount}
      keepCurrentModel
      loading={
        <span className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2Icon className="size-3.5 animate-spin" />
          Loading editor…
        </span>
      }
      options={{
        readOnly,
        automaticLayout: true,
        ariaLabel: `Code editor for ${path}`,
        fontSize: 12,
        lineHeight: 20,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        renderLineHighlight: 'line',
        fontFamily:
          '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
        fontLigatures: false,
        tabSize: 2,
        smoothScrolling: true,
        padding: { top: 10, bottom: 10 },
        fixedOverflowWidgets: true,
        scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
      }}
    />
  );
}
