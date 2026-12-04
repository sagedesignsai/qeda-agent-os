/**
 * components/studio/voiceover/VoiceoverCopilotDialog.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Studio Voiceover Copilot — Chat-based AI agent for generating voiceovers
 * Built with ai-elements for consistent messaging UI.
 *
 * Features:
 *   - Multi-turn conversation with streaming messages (via Conversation component)
 *   - Script generation and TTS production
 *   - Audio preview playback (via AudioPlayer)
 *   - Approval and timeline placement workflow
 *   - Track notes context integration
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React, { useState, useMemo, useCallback, type FormEvent } from 'react';
import { type UIMessage } from 'ai';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
} from '@/components/ai-elements/conversation';
import { Message, MessageContent } from '@/components/ai-elements/message';
import { PromptInput, type PromptInputMessage } from '@/components/ai-elements/prompt-input';
import { AudioPlayer } from '@/components/ai-elements/audio-player';
import { CheckIcon, XIcon, MicIcon } from 'lucide-react';
import { timelineStore, useTimelineState } from '@/hooks/use-timeline-store';
import { useVoiceoverCopilotChat } from '@/hooks/use-voiceover-copilot-chat';
import { toast } from 'sonner';

export interface VoiceoverCopilotDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedTrackId?: string;
  projectId?: string;
}

interface GeneratedVoiceover {
  audioBuffer: ArrayBuffer;
  duration: number;
  script: string;
}

export function VoiceoverCopilotDialog({
  open,
  onOpenChange,
  selectedTrackId,
  projectId,
}: VoiceoverCopilotDialogProps) {
  // Get track notes for context
  const trackNotes = useMemo(() => {
    if (!selectedTrackId) return '';
    return timelineStore.getTrackNotes(selectedTrackId) || '';
  }, [selectedTrackId]);

  // Chat state using copilot hook - with persistence scoped to project
  const { messages, status, error, sendMessage, clearMessages } =
    useVoiceoverCopilotChat({
      projectId,
      trackNotes,
    });

  // Voiceover generation state
  const [generatedVoiceover, setGeneratedVoiceover] =
    useState<GeneratedVoiceover | null>(null);

  // Clear messages when dialog opens
  React.useEffect(() => {
    if (open) {
      clearMessages();
      setGeneratedVoiceover(null);
    }
  }, [open, clearMessages]);

  const handleSendMessage = useCallback(
    (promptMessage: PromptInputMessage, _event: FormEvent<HTMLFormElement>): void | Promise<void> => {
      if (!promptMessage.text.trim()) return;
      return sendMessage(promptMessage.text);
    },
    [sendMessage],
  );

  const handleApproveVoiceover = useCallback(() => {
    if (!generatedVoiceover || !selectedTrackId) return;

    try {
      // TODO: Integrate with actual timeline store API to add audio clip
      // For now, just show success feedback
      toast.success('Voiceover approved! Add to timeline workflow ready.');
      setGeneratedVoiceover(null);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Failed to add voiceover to timeline'
      );
    }
  }, [generatedVoiceover, selectedTrackId]);

  const handleDiscardVoiceover = () => {
    setGeneratedVoiceover(null);
    toast.info('Voiceover discarded');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[80vh] flex flex-col gap-0 p-0">
        <DialogHeader className="border-b border-border/40 px-6 py-4">
          <div className="flex items-center gap-2">
            <MicIcon className="w-4 h-4 text-primary" />
            <div>
              <DialogTitle>Voiceover Copilot</DialogTitle>
              <DialogDescription className="mt-1">
                Generate voiceovers using AI and TTS. Provide context via track notes.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Conversation using ai-elements */}
        <Conversation className="flex-1">
          <ConversationContent>
            {messages.length === 0 ? (
              <ConversationEmptyState
                title="Start a conversation"
                description="Describe the voiceover you want, and the copilot will generate it"
                icon={<MicIcon className="w-8 h-8" />}
              >
                {trackNotes && (
                  <p className="text-xs text-muted-foreground italic mt-2">
                    Using track notes for context
                  </p>
                )}
              </ConversationEmptyState>
            ) : (
              messages.map((msg) => (
                <Message key={msg.id} from={msg.role}>
                  <MessageContent>
                    {msg.parts
                      .map((part: any) =>
                        part.type === 'text' ? part.text : ''
                      )
                      .join('')}
                  </MessageContent>
                </Message>
              ))
            )}
            {status === 'streaming' && (
              <Message from="assistant">
                <MessageContent>
                  <div className="flex gap-2 items-center">
                    <div className="animate-pulse">●</div>
                    Generating voiceover...
                  </div>
                </MessageContent>
              </Message>
            )}
            {error && (
              <Message from="assistant">
                <MessageContent className="text-destructive">
                  {error.message}
                </MessageContent>
              </Message>
            )}
          </ConversationContent>
        </Conversation>

        {/* Generated Voiceover Preview */}
        {generatedVoiceover && (
          <div className="border-t border-border/40 px-6 py-4 bg-secondary/20 space-y-3">
            <div className="rounded-lg border border-border/40 p-4 space-y-3">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">Generated Script</p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {generatedVoiceover.script}
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">Preview</p>
                <AudioPlayer>
                  <audio
                    slot="media"
                    src={URL.createObjectURL(
                      new Blob([generatedVoiceover.audioBuffer], {
                        type: 'audio/mp3',
                      }),
                    )}
                    controls
                  />
                </AudioPlayer>
                <p className="text-xs text-muted-foreground text-right">
                  Duration: {generatedVoiceover.duration.toFixed(1)}s
                </p>
              </div>
            </div>

            {/* Voiceover Action Buttons */}
            <div className="flex gap-2 justify-end">
              <Button
                size="sm"
                variant="outline"
                onClick={handleDiscardVoiceover}
                className="gap-2"
              >
                <XIcon className="w-3 h-3" />
                Discard
              </Button>
              <Button
                size="sm"
                onClick={handleApproveVoiceover}
                className="gap-2"
              >
                <CheckIcon className="w-3 h-3" />
                Approve & Add to Timeline
              </Button>
            </div>
          </div>
        )}

        {/* Input using PromptInput component */}
        <div className="border-t border-border/40 px-6 py-4">
          <PromptInput onSubmit={handleSendMessage} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
