/**
 * components/studio/copilot/StudioCopilotPanel.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The Studio Copilot panel — an autonomous conversational video editor.
 *
 * Uses CopilotShell for rendering, delegating presentation to the generic shell
 * and keeping this file focused on state management, sign-in handling, and mode selection.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React, { useState } from 'react';
import {
  SparklesIcon,
  XIcon,
  Wand2Icon,
  FilmIcon,
  LayersIcon,
  Share2Icon,
  TypeIcon,
  VideoIcon,
  ShieldCheckIcon,
} from 'lucide-react';
import { CopilotShell } from '@/components/copilot/CopilotShell';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ActiveProjectNotice } from '@/components/projects/ActiveProjectNotice';
import {
  PromptInput,
  PromptInputBody,
  PromptInputFooter,
  PromptInputSelect,
  PromptInputSelectContent,
  PromptInputSelectItem,
  PromptInputSelectTrigger,
  PromptInputSelectValue,
  PromptInputTextarea,
  PromptInputTools,
} from '@/components/ai-elements/prompt-input';
import {
  useStudioCopilot,
  type StudioCopilotMode,
} from '@/hooks/use-studio-copilot';
import { useIpcEvent, useIpcInvoke } from '@/hooks/use-ipc';
import type { StudioTake } from '@/lib/studio-types';
import type {
  StudioSignInDecision,
  StudioSignInRequest,
} from '@/lib/studio/types';

const SHOWCASE_SUGGESTIONS = [
  {
    icon: <LayersIcon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />,
    label: 'Build Showcase',
    prompt:
      'Build a polished multi-track showcase from this recording: inspect the project, import the source, create video and audio lanes, place clips, and add captions.',
  },
  {
    icon: <Wand2Icon className="w-3.5 h-3.5 text-purple-400 shrink-0" />,
    label: 'Add Captions & Effects',
    prompt:
      'Add timed captions and a clip-attached spotlight effect with an animated intensity keyframe to the main video clip.',
  },
  {
    icon: <FilmIcon className="w-3.5 h-3.5 text-teal-400 shrink-0" />,
    label: 'Cut Vertical Teaser',
    prompt:
      'Create a 9:16 vertical teaser from this recording with the key moment in the middle, bold captions, and a vignette.',
  },
];

const EDIT_SUGGESTIONS = [
  {
    icon: <Wand2Icon className="w-3.5 h-3.5 text-indigo-400 shrink-0" />,
    label: 'Run Magic Draft',
    prompt:
      'Run a complete Magic Draft on this take: prune dead air pauses, calculate kinetic zooms from mouse dwell points, and polish canvas styling.',
  },
  {
    icon: <FilmIcon className="w-3.5 h-3.5 text-purple-400 shrink-0" />,
    label: 'Zoom at Playhead',
    prompt:
      'Add a kinetic zoom keyframe focused at the current playhead position to highlight this action.',
  },
  {
    icon: <TypeIcon className="w-3.5 h-3.5 text-teal-400 shrink-0" />,
    label: 'Generate Subtitles',
    prompt:
      'Generate punchy, timed subtitles for this walkthrough with clear phrasing.',
  },
  {
    icon: <Share2Icon className="w-3.5 h-3.5 text-amber-400 shrink-0" />,
    label: 'Draft Release Kit',
    prompt:
      'Draft an AI Social Release Kit for this take: viral X/Twitter thread, GitHub changelog markdown, and LinkedIn announcement.',
  },
];

export interface StudioCopilotPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeTake: StudioTake;
  projectId?: string;
  currentTimeMs?: number;
  initialPrompt?: string | null;
  onInitialPromptHandled?: () => void;
}

export function StudioCopilotPanel({
  open,
  onOpenChange,
  activeTake,
  projectId,
  currentTimeMs = 0,
  initialPrompt,
  onInitialPromptHandled,
}: StudioCopilotPanelProps) {
  const [mode, setMode] = useState<StudioCopilotMode>('edit');
  const {
    messages,
    status,
    error,
    fallbackNotice,
    dismissFallbackNotice,
    sendMessage,
    respondToApproval,
    clearMessages,
    plan,
    clearPlan,
  } = useStudioCopilot({
    takeId: activeTake.id,
    projectId: activeTake.projectId ?? projectId,
    currentTimeMs,
    mode,
  });

  const ipcInvoke = useIpcInvoke();
  const [signInRequest, setSignInRequest] =
    useState<StudioSignInRequest | null>(null);
  const [signInNotice, setSignInNotice] = useState<string | null>(null);
  const [replyingToSignIn, setReplyingToSignIn] = useState(false);

  useIpcEvent(
    'studio-copilot:sign-in-request',
    (payload) => {
      const request = payload as StudioSignInRequest;
      if (!open) {
        void ipcInvoke('studio-copilot:sign-in-reply', {
          requestId: request.requestId,
          decision: 'cancel',
        }).catch((error: unknown) => {
          setSignInNotice(
            error instanceof Error
              ? error.message
              : 'Could not cancel the sign-in request.',
          );
        });
        return;
      }
      setSignInNotice(null);
      setSignInRequest(request);
    },
    [open, ipcInvoke],
  );

  useIpcEvent(
    'studio-copilot:sign-in-expired',
    (payload) => {
      const { requestId } = payload as { requestId: string };
      if (signInRequest?.requestId === requestId) {
        setSignInRequest(null);
        setSignInNotice('Sign-in timed out. Ask Copilot to try again.');
      }
    },
    [signInRequest],
  );

  const respondToSignIn = async (decision: StudioSignInDecision) => {
    if (!signInRequest) return;
    const requestId = signInRequest.requestId;
    setReplyingToSignIn(true);
    setSignInNotice(null);
    try {
      const result = await ipcInvoke<{ accepted: boolean }>(
        'studio-copilot:sign-in-reply',
        { requestId, decision },
      );
      if (!result.accepted) {
        throw new Error('This sign-in request is no longer active.');
      }
      setSignInRequest((current) =>
        current?.requestId === requestId ? null : current,
      );
    } catch (error) {
      setSignInNotice(
        error instanceof Error
          ? error.message
          : 'Could not submit the sign-in confirmation.',
      );
    } finally {
      setReplyingToSignIn(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && signInRequest) {
      void respondToSignIn('cancel');
    }
    onOpenChange(nextOpen);
  };

  const handleModeChange = (nextMode: StudioCopilotMode) => {
    if (nextMode === mode) return;
    clearPlan?.();
    setMode(nextMode);
  };

  const suggestions =
    mode === 'showcase' ? SHOWCASE_SUGGESTIONS : EDIT_SUGGESTIONS;

  return (
    <aside
      aria-label="Studio Copilot"
      aria-hidden={!open}
      inert={!open}
      className={`h-full shrink-0 overflow-hidden transition-[width] duration-300 ease-in-out ${
        open ? 'w-[clamp(320px,35vw,420px)]' : 'w-0'
      }`}
    >
      <div className="flex h-full w-[clamp(320px,35vw,420px)] flex-col border-l border-border/60 bg-card/95 shadow-2xl backdrop-blur-md">
        <CopilotShell
          containerType="panel"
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
          title="Studio Copilot"
          titleIcon={<SparklesIcon className="size-4 text-indigo-400" />}
          description={
            mode === 'showcase'
              ? 'Build multi-track showcases from your media pool.'
              : 'Autonomous video editor: zoom, cut, caption, and style.'
          }
          suggestions={suggestions}
          initialPrompt={initialPrompt}
          onInitialPromptHandled={onInitialPromptHandled}
          headerExtra={
            <div className="flex items-center gap-2 mt-2">
              <Badge
                variant="outline"
                className="h-4 text-[9px] font-mono px-1 font-normal bg-background/50 border-border/60 text-muted-foreground truncate max-w-[200px]"
              >
                {activeTake.title}
              </Badge>
            </div>
          }
          headerClassName="flex h-9 shrink-0 items-center justify-between border-b border-border/40 bg-card/80 px-3 py-0 flex-col gap-2 h-auto py-3"
          conversationClassName="min-h-0 flex-1 overflow-hidden"
          conversationExtra={
            <>
              <div className="shrink-0 border-b border-border/40 px-3 py-1">
                <ActiveProjectNotice
                  className="rounded-none border-0 bg-transparent px-0 py-0 text-[10px]"
                  compact
                />
              </div>

              {signInRequest && (
                <div
                  role="alert"
                  aria-label="Sign-in confirmation"
                  className="mx-3 mt-3 rounded-lg border border-amber-500/35 bg-amber-500/8 p-3"
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldCheckIcon className="mt-0.5 size-4 shrink-0 text-amber-500" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground">
                        Sign in before recording
                      </p>
                      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                        Finish login or MFA in the focused browser window. Keep
                        credentials in the browser, not in chat. Recording stays
                        stopped until you confirm.
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      disabled={replyingToSignIn}
                      onClick={() => void respondToSignIn('cancel')}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 text-[11px]"
                      disabled={replyingToSignIn}
                      onClick={() => void respondToSignIn('continue')}
                    >
                      I'm signed in
                    </Button>
                  </div>
                </div>
              )}
              {signInNotice && (
                <p
                  role="status"
                  className="mx-3 mt-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive"
                >
                  {signInNotice}
                </p>
              )}
            </>
          }
          overrides={{
            renderFooter: () => (
              <div className="border-t border-border/40 p-3 bg-card/60">
                <PromptInput
                  onSubmit={({ text }) => {
                    const value = text.trim();
                    if (value) sendMessage(value);
                  }}
                >
                  <PromptInputBody>
                    <PromptInputTextarea
                      placeholder={
                        mode === 'showcase'
                          ? 'Build tracks, arrange clips, add effects...'
                          : 'Zoom, cut silence, subtitle, style...'
                      }
                      className="text-xs min-h-12"
                    />
                  </PromptInputBody>
                  <PromptInputFooter>
                    <PromptInputTools>
                      <PromptInputSelect
                        value={mode}
                        onValueChange={(nextMode) => {
                          if (
                            nextMode === 'edit' ||
                            nextMode === 'showcase'
                          ) {
                            handleModeChange(nextMode);
                          }
                        }}
                      >
                        <PromptInputSelectTrigger
                          aria-label="Copilot mode"
                          className="h-7 w-[112px] justify-between px-2 text-[10px]"
                        >
                          <PromptInputSelectValue />
                        </PromptInputSelectTrigger>
                        <PromptInputSelectContent>
                          <PromptInputSelectItem value="edit">
                            Edit
                          </PromptInputSelectItem>
                          <PromptInputSelectItem value="showcase">
                            Showcase
                          </PromptInputSelectItem>
                        </PromptInputSelectContent>
                      </PromptInputSelect>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 text-[11px] text-muted-foreground cursor-pointer"
                        onClick={() => {
                          clearPlan?.();
                          clearMessages();
                        }}
                        disabled={messages.length === 0}
                      >
                        Clear
                      </Button>
                    </PromptInputTools>
                  </PromptInputFooter>
                </PromptInput>
              </div>
            ),
          }}
        />
      </div>
    </aside>
  );
}
