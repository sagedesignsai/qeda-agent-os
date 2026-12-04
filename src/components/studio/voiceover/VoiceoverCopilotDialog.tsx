/**
 * components/studio/voiceover/VoiceoverCopilotDialog.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Studio Voiceover Copilot — Chat-based AI agent for generating voiceovers
 * Built with ai-elements for consistent messaging UI.
 *
 * Features:
 *   - Multi-turn conversation with streaming messages (via Conversation component)
 *   - Script generation and TTS production
 *   - Generated voiceover asset capture from chat tool results
 *   - Track notes context integration
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React, { useMemo, useCallback, type FormEvent } from 'react';
import { type UIMessage } from 'ai';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
} from '@/components/ai-elements/conversation';
import { Message, MessageContent } from '@/components/ai-elements/message';
import { PromptInput, type PromptInputMessage } from '@/components/ai-elements/prompt-input';
import { MicIcon } from 'lucide-react';
import { timelineStore } from '@/hooks/use-timeline-store';
import { useVoiceoverCopilotChat } from '@/hooks/use-voiceover-copilot-chat';

export interface VoiceoverCopilotDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedTrackId?: string;
  projectId?: string;
}

interface GeneratedVoiceover {
  assetId: string;
  durationMs: number;
  script: string;
}

function getGeneratedVoiceovers(messages: UIMessage[]): GeneratedVoiceover[] {
  const assets = new Map<string, GeneratedVoiceover>();

  for (const message of messages) {
    if (message.role !== 'assistant') continue;

    for (const rawPart of message.parts as unknown as Array<Record<string, unknown>>) {
      if (
        rawPart.type !== 'tool-generateVoiceover' &&
        rawPart.toolName !== 'generateVoiceover'
      ) continue;
      if (rawPart.state !== 'output-available') continue;

      const output = rawPart.output;
      if (!output || typeof output !== 'object') continue;
      const result = output as Record<string, unknown>;
      if (
        result.success !== true ||
        typeof result.assetId !== 'string' ||
        typeof result.script !== 'string'
      ) continue;

      assets.set(result.assetId, {
        assetId: result.assetId,
        durationMs: typeof result.durationMs === 'number' ? result.durationMs : 0,
        script: result.script,
      });
    }
  }

  return [...assets.values()];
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
  const { messages, status, error, sendMessage } =
    useVoiceoverCopilotChat({
      projectId,
      trackNotes,
    });

  // Tool results live in the chat message parts, so this also restores assets
  // when the persisted conversation is hydrated after reopening the dialog.
  const generatedVoiceovers = useMemo(
    () => getGeneratedVoiceovers(messages),
    [messages],
  );

  const handleSendMessage = useCallback(
    (promptMessage: PromptInputMessage, _event: FormEvent<HTMLFormElement>): void | Promise<void> => {
      if (!promptMessage.text.trim()) return;
      return sendMessage(promptMessage.text);
    },
    [sendMessage],
  );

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

        {/* Generated voiceovers captured from tool results in this session */}
        {generatedVoiceovers.length > 0 && (
          <div className="border-t border-border/40 px-6 py-4 bg-secondary/20 space-y-3">
            <p className="text-xs font-semibold text-foreground">Generated voiceovers</p>
            {generatedVoiceovers.map((voiceover) => (
              <div
                key={voiceover.assetId}
                className="rounded-lg border border-border/40 p-3 space-y-2"
              >
                <p className="text-xs text-muted-foreground leading-relaxed">{voiceover.script}</p>
                <p className="text-xs text-muted-foreground">
                  {voiceover.durationMs > 0
                    ? `${(voiceover.durationMs / 1000).toFixed(1)}s · `
                    : ''}
                  Asset {voiceover.assetId}
                </p>
              </div>
            ))}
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
