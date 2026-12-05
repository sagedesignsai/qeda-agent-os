/**
 * components/studio/voiceover/VoiceoverScriptStage.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The large script surface.
 *
 * A real textarea sits invisibly on top of a rendered preview of the same text.
 * The preview owns the typography, section dimming and marker treatment; the
 * textarea owns the caret, selection, wrapping and native editing behaviour.
 * Both share identical font metrics so the caret lines up with the preview.
 */

import { memo, useEffect, useRef, useState } from 'react';
import { cn } from 'cn';
import type { VoiceoverScriptAnalysis } from '@/lib/studio/voiceover/script';

export interface VoiceoverScriptStageProps {
  script: string;
  analysis: VoiceoverScriptAnalysis;
  activeSectionIndex: number;
  onScriptChange: (script: string) => void;
  className?: string;
}

export const VoiceoverScriptStage = memo(function VoiceoverScriptStage({
  script,
  analysis,
  activeSectionIndex,
  onScriptChange,
  className,
}: VoiceoverScriptStageProps) {
  const [editing, setEditing] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (editing || activeSectionIndex < 0) return;
    const container = scrollRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(
      `[data-section-index="${activeSectionIndex}"]`,
    );
    if (!target) return;
    const top = Math.max(0, target.offsetTop - container.clientHeight * 0.3);
    container.scrollTo({ top, behavior: 'smooth' });
  }, [activeSectionIndex, editing]);

  return (
    <div
      ref={scrollRef}
      className={cn(
        'relative min-h-[18rem] flex-1 overflow-y-auto overscroll-contain px-6 py-6 md:px-8 md:py-8',
        className,
      )}
    >
      <div
        className="relative mx-auto min-h-[18rem] w-full max-w-[62rem]"
        style={{
          fontSize: 'clamp(1.5rem, 2.1vw, 2.35rem)',
          lineHeight: 'calc(clamp(1.5rem, 2.1vw, 2.35rem) * 1.32)',
          fontWeight: 600,
          letterSpacing: '-0.02em',
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none select-none whitespace-pre-wrap break-words text-foreground"
        >
          {analysis.lines.length === 0 ? (
            <span className="text-muted-foreground/30">
              Write or draft your voiceover script…
            </span>
          ) : (
            analysis.lines.map((line) => {
              const active =
                editing ||
                activeSectionIndex < 0 ||
                line.sectionIndex === activeSectionIndex;
              return (
                <div
                  key={line.index}
                  data-section-index={line.sectionIndex}
                  className="transition-opacity duration-300"
                  style={{ opacity: active ? 1 : 0.26 }}
                >
                  {line.kind === 'marker' ? (
                    <span
                      className="text-muted-foreground/70"
                      style={{
                        fontSize: '0.34em',
                        lineHeight: 'inherit',
                        letterSpacing: '0.08em',
                      }}
                    >
                      {line.text}
                    </span>
                  ) : (
                    <span>{line.text || '\u00a0'}</span>
                  )}
                </div>
              );
            })
          )}
        </div>

        <textarea
          aria-label="Voiceover script"
          value={script}
          onChange={(event) => onScriptChange(event.target.value)}
          onFocus={() => setEditing(true)}
          onBlur={() => setEditing(false)}
          spellCheck={false}
          className="absolute inset-0 h-full min-h-[18rem] w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-transparent caret-sky-300 selection:bg-primary/35 focus:outline-none focus-visible:ring-0"
          style={{
            fontFamily: 'inherit',
            fontSize: 'inherit',
            lineHeight: 'inherit',
            fontWeight: 'inherit',
            letterSpacing: 'inherit',
          }}
        />
      </div>
    </div>
  );
});
