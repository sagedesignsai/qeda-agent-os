/**
 * components/trace/copilot/TraceCopilotSheet.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The NovaTrace Copilot Sheet — an autonomous AI motion designer.
 *
 * Uses CopilotShell for rendering, delegating presentation to the generic shell
 * and keeping this file focused on state management and project scoping.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import {
  SparklesIcon,
  XIcon,
  Wand2Icon,
  TypeIcon,
  FilmIcon,
  LayoutIcon,
  BarChart3Icon,
} from 'lucide-react';
import {
  Sheet,
  SheetContent,
} from '@/components/ui/sheet';
import { CopilotShell } from '@/components/copilot/CopilotShell';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ActiveProjectNotice } from '@/components/projects/ActiveProjectNotice';
import { useTraceCopilot } from '@/hooks/use-trace-copilot';
import { useIpcEvent } from '@/hooks/use-ipc';
import { useTraceStore } from '@/stores/trace-store';

const SUGGESTIONS = [
  {
    icon: <Wand2Icon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />,
    label: 'Logo Stinger',
    prompt:
      'Generate a full-frame Logo Stinger / Sponsor Card template. The background should be dark slate with ambient light-glow accents along the screen edges. Center the main SVG logo graphic. Below the logo, add a two-column feature list block with bullet icons and light subtext. Animate the logo with a scale-up reveal from 90% to 100% (0.5s duration), followed by a 0.2s staggered fade-in for each sub-text bullet. Make it beautiful, professional and well designed.',
  },
  {
    icon: <FilmIcon className="w-3.5 h-3.5 text-purple-400 shrink-0" />,
    label: 'Lower Third',
    prompt:
      'Create a cinematic lower third card with a semi-transparent dark background, an animated accent bar that grows from 0 to full height, a title that slides in from the left, and a subtitle that fades in after. Use professional broadcast styling.',
  },
  {
    icon: <TypeIcon className="w-3.5 h-3.5 text-teal-400 shrink-0" />,
    label: 'Kinetic Headline',
    prompt:
      'Create a kinetic typography headline that animates word by word with a staggered slide-up and fade-in effect. The text should read "MOVE THE STORY" in large bold type. Include an accent rule that draws on beneath the headline and a subhead that fades in after.',
  },
  {
    icon: <BarChart3Icon className="w-3.5 h-3.5 text-amber-400 shrink-0" />,
    label: 'Metrics Infographic',
    prompt:
      'Create a key metrics infographic with a KPI counter that animates from 0 to $428K, a progress ring that draws on to 86%, and a bar chart with 4 quarterly bars that grow from 0 to their values. Use a dark background with a section label.',
  },
];

export interface TraceCopilotSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  traceProjectId?: string;
  initialPrompt?: string | null;
  onInitialPromptHandled?: () => void;
  onChanged?: () => void;
}

export function TraceCopilotSheet({
  open,
  onOpenChange,
  traceProjectId,
  initialPrompt,
  onInitialPromptHandled,
  onChanged,
}: TraceCopilotSheetProps) {
  const {
    messages,
    status,
    error,
    fallbackNotice,
    dismissFallbackNotice,
    driftNotice,
    dismissDriftNotice,
    sendMessage,
    respondToApproval,
    clearMessages,
    plan,
    clearPlan,
  } = useTraceCopilot({ traceProjectId });

  // Refresh canvas/timeline on changes
  useIpcEvent('trace:changed', () => onChanged?.());

  const projectName = useTraceStore((s) => s.project?.name ?? 'Trace');

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-lg bg-card/95 backdrop-blur-md border-l border-border/50"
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
              clearMessages();
            },
            plan,
            clearPlan,
          }}
          title="Trace Copilot"
          titleIcon={<SparklesIcon className="size-4 text-cyan-400" />}
          description="Autonomous motion designer over elements, tracks, recipes, and exports."
          suggestions={SUGGESTIONS}
          initialPrompt={initialPrompt}
          onInitialPromptHandled={onInitialPromptHandled}
          onChanged={onChanged}
          headerExtra={
            <div className="flex items-center justify-between gap-2 mt-2">
              <div>
                <Badge
                  variant="outline"
                  className="h-5 text-[9px] font-mono px-2 font-normal bg-background/50 border-border/60 text-muted-foreground"
                >
                  {projectName}
                </Badge>
              </div>
              <ActiveProjectNotice compact />
            </div>
          }
          headerClassName="border-b border-border/40 px-4 py-3 bg-card/80"
          conversationClassName="flex-1 overflow-hidden"
          conversationExtra={
            driftNotice && (
              <div className="mx-3 my-2 flex items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
                <span>{driftNotice.message}</span>
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-5 shrink-0 text-destructive hover:text-destructive/80"
                  onClick={dismissDriftNotice}
                >
                  <XIcon className="size-3" />
                </Button>
              </div>
            )
          }
        />
      </SheetContent>
    </Sheet>
  );
}
