/**
 * components/copilot/CopilotPanel.tsx
 * Focus Copilot panel. Presentation lives in `@qeda/copilot-ui`; this file
 * keeps the sheet chrome, project scoping, and task-board refresh.
 */

import { SparklesIcon } from 'lucide-react';
import {
  Sheet,
  SheetContent,
} from '@/components/ui/sheet';
import { CopilotShell } from '@qeda/copilot-ui';
import { ActiveProjectNotice } from '@/components/projects/ActiveProjectNotice';
import { useCopilotChat } from '@/hooks/use-copilot-chat';
import { useIpcPlan } from '@/hooks/use-agent-plan';
import { useIpcEvent } from '@/hooks/use-ipc';

const SUGGESTIONS = [
  'What should I focus on first today, and why?',
  'Break down my most important task into steps I can start in two minutes.',
  'Look at my open tasks and plan a realistic day with breathing room.',
  'Check my focus progress and suggest one change to my workload.',
];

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
  const chat = useCopilotChat({ projectId: projectId ?? undefined });
  const { plan, clearPlan } = useIpcPlan('copilot:plan-event', chat.messages);

  const clearMessages = () => {
    clearPlan();
    chat.clearMessages();
  };

  useIpcEvent('copilot:changed', () => onChanged?.());

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-lg"
      >
        <CopilotShell
          containerType="sheet"
          title="Focus Copilot"
          titleIcon={<SparklesIcon className="size-4 text-amber-500" />}
          description="An agent with tools over your tasks, calendar, stats, and workspace."
          suggestions={SUGGESTIONS}
          initialPrompt={open ? initialPrompt : null}
          onInitialPromptHandled={onInitialPromptHandled}
          placeholder="Ask, dump, plan, or break something down…"
          headerExtra={<ActiveProjectNotice className="mt-2" compact />}
          hookState={{
            ...chat,
            clearMessages,
            plan,
            clearPlan,
          }}
        />
      </SheetContent>
    </Sheet>
  );
}
