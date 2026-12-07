/**
 * components/chat/ChatWelcome.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The empty state: a single centred question, the composer as the centrepiece,
 * and a row of suggestion chips.
 *
 * The composer moves *into* this view rather than sitting in a docked bar, so
 * on an empty conversation there is exactly one input and it is the focal
 * point. `Chat.tsx` hides the docked composer while this is shown.
 *
 * Chips carry a short label but send a full prompt, which keeps the row
 * scannable while still giving the agent real instructions to work from.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { ChatInput } from './ChatInput';
import { cn } from '@/lib/utils';
import {
  CompassIcon,
  FileTextIcon,
  FolderIcon,
  ListTodoIcon,
  SparklesIcon,
  NotebookPenIcon,
  type LucideIcon,
} from 'lucide-react';
import { useGenerateNotebook } from '@/components/GenerateNotebookDialog';
import { QedaLogomark } from '@/components/QedaLogo';

interface ChatWelcomeProps {
  onSend: (text: string) => void;
  onStop?: () => void;
  disabled?: boolean;
  isStreaming?: boolean;
  /** Context selector component to render in footer */
  contextControls?: React.ReactNode;
  /** Web assets selector component to render in footer */
  assetControls?: React.ReactNode;
}

interface Suggestion {
  label: string;
  prompt: string;
  icon: LucideIcon;
}

/**
 * Chips mirror chat's four rings: the app index, the user's own context,
 * research/authoring, and delegation. They deliberately do NOT offer shell,
 * clipboard or screen work — chat has no tools for those, and a chip that
 * produces "I can't do that" is the cheapest way to lose a user's trust.
 */
const SUGGESTIONS: Suggestion[] = [
  {
    label: 'What can Qeda do?',
    icon: CompassIcon,
    prompt:
      'What can Qeda do, and which workspace should I use for research, documents, video, 3D and code?',
  },
  {
    label: 'Plan my day',
    icon: ListTodoIcon,
    prompt:
      'Look at my open tasks and schedule blocks for today, most important work first.',
  },
  {
    label: 'Inspect project',
    icon: FolderIcon,
    prompt:
      'Summarize the active project: what it is for, its open tasks, and what changed recently in its repository.',
  },
  {
    label: 'Draft a document',
    icon: FileTextIcon,
    prompt:
      'Draft a one-page document for the active project, then tell me where to review it.',
  },
  {
    label: 'Deep research',
    icon: SparklesIcon,
    prompt:
      'Conduct a deep research investigation on a topic of your choice, gathering sources and evidence with citations.',
  },
];

export function ChatWelcome({
  onSend,
  onStop,
  disabled,
  isStreaming,
  contextControls,
  assetControls,
}: ChatWelcomeProps) {
  const { open: openGenerateNotebook } = useGenerateNotebook();

  return (
    <div className="flex flex-col items-center justify-center px-4 py-8 min-h-screen">
      <div className="mb-4 flex size-12 items-center justify-center rounded-2xl bg-card border border-border/80 shadow-sm text-foreground">
        <QedaLogomark
          size="md"
          ringClassName="text-foreground"
          boltClassName="text-sky-400"
          animated
        />
      </div>
      <h1 className="text-balance text-center text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
        What do you want to work on?
      </h1>

      {/* Composer — the single input for an empty conversation. */}
      <div className="mt-6 w-full max-w-2xl">
        <ChatInput
          onSend={onSend}
          onStop={onStop}
          disabled={disabled}
          isStreaming={isStreaming}
          tall
          contextControls={contextControls}
          assetControls={assetControls}
          placeholder="Research a topic, summarize your notes, or ask Qeda anything…"
        />
      </div>

      {/* Suggestions. Notebook generation is a peer of the prompts here rather
          than a separate call to action, so the row stays one uniform rhythm. */}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        {SUGGESTIONS.map((item) => (
          <SuggestionChip
            key={item.label}
            icon={item.icon}
            label={item.label}
            onClick={() => onSend(item.prompt)}
          />
        ))}
        <SuggestionChip
          icon={NotebookPenIcon}
          label="Generate notebook"
          onClick={openGenerateNotebook}
        />
      </div>
    </div>
  );
}

function SuggestionChip({
  icon: Icon,
  label,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-2 rounded-full border bg-card/40 px-3 py-1.5',
        'text-xs text-muted-foreground transition-colors',
        'hover:border-primary/40 hover:bg-accent/40 hover:text-foreground',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
      )}
    >
      <Icon className="size-3.5 shrink-0" />
      <span>{label}</span>
    </button>
  );
}
