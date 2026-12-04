/**
 * components/studio/voiceover/VoiceoverCopilotDialog.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Studio Voiceover Copilot — Chat-based AI agent for generating voiceovers
 *
 * Features:
 *   - Multi-turn conversation with streaming messages
 *   - Script generation and TTS production
 *   - Audio preview playback
 *   - Approval and timeline placement workflow
 *   - Track notes context integration
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  SendIcon,
  LoaderIcon,
  VolumeIcon,
  CheckIcon,
  XIcon,
  MicIcon,
  AlertCircleIcon,
} from 'lucide-react';
import { timelineStore, useTimelineState } from '@/hooks/use-timeline-store';
import { useVoiceoverCopilotChat } from '@/hooks/use-voiceover-copilot-chat';
import { toast } from 'sonner';

export interface VoiceoverCopilotDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedTrackId?: string;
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
}: VoiceoverCopilotDialogProps) {
  // Get track notes for context
  const trackNotes = useMemo(() => {
    if (!selectedTrackId) return '';
    return timelineStore.getTrackNotes(selectedTrackId) || '';
  }, [selectedTrackId]);

  // Chat state using copilot hook
  const { messages, status, error, sendMessage, clearMessages } =
    useVoiceoverCopilotChat({
      trackNotes,
    });

  // Local state
  const [inputValue, setInputValue] = useState('');

  // Voiceover generation state
  const [generatedVoiceover, setGeneratedVoiceover] =
    useState<GeneratedVoiceover | null>(null);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);

  // Audio playback
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  // Clear messages when dialog opens
  useEffect(() => {
    if (open) {
      clearMessages();
      setInputValue('');
      setGeneratedVoiceover(null);
      setIsPreviewPlaying(false);
    }
  }, [open, clearMessages]);

  const handleSendMessage = async () => {
    if (!inputValue.trim()) return;

    // Send message via copilot chat hook
    await sendMessage(inputValue);
    setInputValue('');
  };

  const handlePlayPreview = () => {
    if (!generatedVoiceover) return;

    if (!audioRef.current) {
      audioRef.current = new Audio();
    }

    if (isPreviewPlaying) {
      audioRef.current.pause();
      setIsPreviewPlaying(false);
    } else {
      const blob = new Blob([generatedVoiceover.audioBuffer], {
        type: 'audio/mp3',
      });
      const url = URL.createObjectURL(blob);
      audioRef.current.src = url;
      audioRef.current.play();
      setIsPreviewPlaying(true);

      audioRef.current.onended = () => {
        setIsPreviewPlaying(false);
      };
    }
  };

  const handleApproveVoiceover = () => {
    if (!generatedVoiceover) return;

    // TODO: Implement timeline placement workflow
    toast.success('Voiceover approved! (Timeline placement coming next)');
  };

  const handleDiscardVoiceover = () => {
    setGeneratedVoiceover(null);
    setIsPreviewPlaying(false);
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
                Generate voiceovers using AI and TTS. Provide context via track
                notes.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Messages Area */}
        <ScrollArea className="flex-1 px-6 py-4">
          <div ref={scrollRef} className="flex flex-col gap-4">
            {messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                <MicIcon className="w-8 h-8 text-muted-foreground/50" />
                <div>
                  <p className="font-medium text-sm text-foreground">
                    Start a conversation
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Describe the voiceover you want, and the copilot will
                    generate it
                  </p>
                  {trackNotes && (
                    <p className="text-xs text-muted-foreground mt-2 italic">
                      Using track notes for context
                    </p>
                  )}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const content = msg.parts
                  .map((part: any) =>
                    part.type === 'text' ? part.text : ''
                  )
                  .join('');

                return (
                  <div
                    key={msg.id}
                    className={`flex gap-3 ${
                      msg.role === 'user' ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    <div
                      className={`max-w-xs px-3 py-2 rounded-lg text-sm ${
                        msg.role === 'user'
                          ? 'bg-primary text-primary-foreground rounded-br-none'
                          : 'bg-secondary text-secondary-foreground rounded-bl-none'
                      }`}
                    >
                      {content}
                    </div>
                  </div>
                );
              })
            )}
            {status === 'streaming' && (
              <div className="flex gap-3 justify-start">
                <div className="bg-secondary text-secondary-foreground rounded-lg rounded-bl-none px-3 py-2">
                  <LoaderIcon className="w-4 h-4 animate-spin" />
                </div>
              </div>
            )}
            {error && (
              <div className="flex gap-3 justify-start">
                <div className="bg-destructive/20 text-destructive rounded-lg px-3 py-2 text-sm flex gap-2 items-start">
                  <AlertCircleIcon className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-medium text-xs">Error</p>
                    <p className="text-xs">{error.message}</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </ScrollArea>

        {/* Generated Voiceover Preview */}
        {generatedVoiceover && (
          <div className="border-t border-border/40 px-6 py-4 bg-secondary/20">
            <div className="rounded-lg border border-border/40 p-4 space-y-3">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">
                  Generated Script
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {generatedVoiceover.script}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={isPreviewPlaying ? 'default' : 'outline'}
                  onClick={handlePlayPreview}
                  className="gap-2"
                >
                  <VolumeIcon className="w-3 h-3" />
                  {isPreviewPlaying ? 'Pause' : 'Preview'}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {generatedVoiceover.duration.toFixed(1)}s
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Input & Action Buttons */}
        <div className="border-t border-border/40 px-6 py-4 space-y-3">
          <div className="flex gap-2">
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              placeholder="Describe your voiceover... (or ask for changes)"
              disabled={status === 'streaming'}
              className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            />
            <Button
              onClick={handleSendMessage}
              disabled={status === 'streaming' || !inputValue.trim()}
              size="sm"
              className="gap-2"
            >
              <SendIcon className="w-3 h-3" />
              Send
            </Button>
          </div>

          {/* Voiceover Action Buttons */}
          {generatedVoiceover && (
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
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
