/**
 * components/copilot/CopilotPanel.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The Focus Copilot panel — a conversational agent over the task system.
 *
 * Uses CopilotShell for rendering, delegating presentation to the generic shell
 * and keeping this file focused on state management and project scoping.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { SparklesIcon } from 'lucide-react';
import {
  Sheet,
  SheetContent,
} from '@/components/ui/sheet';
import { CopilotShell } from '@/components/copilot/CopilotShell';
import { ActiveProjectNotice } from '@/components/projects/ActiveProjectNotice';
import { useCopilotChat } from '@/hooks/use-copilot-chat';
import { useIpcPlan } from '@/hooks/use-agent-plan';
import { useIpcEvent } from '@/hooks/use-ipc';

const SUGGESTIONS = [
  'What should I focus on first today, and why?',
  'Break down my most important task into steps I can start in two minutes.',
  'Look at my open tasks and plan a realistic day with breathing room.',
  'Check my focus progress and suggest one change to my workload.',
].map((prompt) => ({ prompt }));

export interface CopilotPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Scope the copilot to a project so it defaults new tasks there. */
  projectId?: string | null;
  /** Fired after a turn that may have changed tasks, blocks, or sessions. */
  onChanged?: () => void;
  /** Initial prompt to automatically dispatch when opened from a welcome card or shortcut. */
  initialPrompt?: string | null;
  onInitialPromptHandled?: () => void;
}

export function CopilotPanel({
  open,
  onOpenChange,
  projectId,
  onChanged,
  initialPrompt,
  onInitialPromptHandled,
}: CopilotPanelProps) {
  const {
    messages,
    status,
    error,
    fallbackNotice,
    dismissFallbackNotice,
    sendMessage,
    respondToApproval,
    clearMessages: rawClearMessages,
  } = useCopilotChat({ projectId: projectId ?? undefined });

  const { plan, clearPlan } = useIpcPlan('copilot:plan-event', messages);

  // Tool calls can mutate task data; let the board know after each turn.
  useIpcEvent('copilot:changed', () => onChanged?.());

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-lg"
      >
        <CopilotShell
          containerType="sheet"
          hookState={{
            messages,
            status,
            error,
            fallbackNotice,
            dismissFallbackNotice,
            sendMessage,
            respondToApproval,
            clearMessages: () => {
              clearPlan?.();
              rawClearMessages();
            },
            plan,
            clearPlan,
          }}
          title="Focus Copilot"
          titleIcon={<SparklesIcon className="size-4 text-amber-500" />}
          description="An agent with tools over your tasks, calendar, stats, and workspace."
          suggestions={SUGGESTIONS}
          initialPrompt={initialPrompt}
          onInitialPromptHandled={onInitialPromptHandled}
          onChanged={onChanged}
          headerExtra={
            <ActiveProjectNotice
              className="mt-2"
              compact
            />
          }
          headerClassName="border-b border-border/60 px-4 py-3"
        />
      </SheetContent>
    </Sheet>
  );
}
