/**
 * components/builder/BuilderConsole.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Live output of the commands Qeda itself runs for the Local Builder agent.
 *
 * WHY THIS EXISTS
 * ───────────────
 * The terminal service streams stdout/stderr while a command is still running,
 * but the activity feed can only show the result once the tool call completes.
 * Install and build steps are exactly when a user wants to watch progress, so
 * this surface renders the coalesced `console-output` chunks grouped by tool
 * call and keeps the newest line in view.
 *
 * WHAT IT DOES NOT SHOW
 * ─────────────────────
 * Commands the agent runs through another engine (OpenCode, ACP) do not emit
 * `console-output`, and neither do commands the user types in Shell Mode. Those
 * already have their own surfaces. The empty state says so instead of implying
 * a broken stream.
 *
 * GROUPING
 * ────────
 * A block starts at the first output chunk, takes its command label from the
 * matching `tool-started` / `tool-input` event, and closes on
 * `tool-completed` / `tool-failed`. Consecutive chunks on the same stream are
 * merged so a `pre` per line count does not balloon the DOM.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useEffect, useMemo, useRef } from 'react';
import {
  CheckCircle2Icon,
  CircleDashedIcon,
  TerminalSquareIcon,
  TriangleAlertIcon,
} from 'lucide-react';
import type { BuilderSessionEvent } from '@/lib/builder/session';

interface ConsoleSegment {
  stream: 'stdout' | 'stderr';
  text: string;
}

interface ConsoleBlock {
  callId: string;
  command: string | null;
  segments: ConsoleSegment[];
  failed: string | null;
  done: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The command behind a shell tool call, when the input carries one. */
function commandOf(input: unknown): string | null {
  if (!isRecord(input)) return null;
  const command = input.command;
  return typeof command === 'string' && command.trim() ? command.trim() : null;
}

function buildBlocks(events: BuilderSessionEvent[]): ConsoleBlock[] {
  const commands = new Map<string, string>();
  for (const event of events) {
    if (event.type !== 'tool-started' && event.type !== 'tool-input') continue;
    const command = commandOf(event.input);
    if (command) commands.set(event.callId, command);
  }

  const blocks: ConsoleBlock[] = [];
  const index = new Map<string, number>();

  for (const event of events) {
    if (event.type === 'console-output') {
      let position = index.get(event.callId);
      if (position === undefined) {
        position = blocks.length;
        index.set(event.callId, position);
        blocks.push({
          callId: event.callId,
          command: commands.get(event.callId) ?? null,
          segments: [],
          failed: null,
          done: false,
        });
      }
      const block = blocks[position];
      const last = block.segments[block.segments.length - 1];
      if (last && last.stream === event.stream) {
        last.text += event.text;
      } else {
        block.segments.push({ stream: event.stream, text: event.text });
      }
      continue;
    }

    const position = index.get(
      event.type === 'tool-completed' || event.type === 'tool-failed'
        ? event.callId
        : '',
    );
    if (position === undefined) continue;
    if (event.type === 'tool-completed') {
      blocks[position].done = true;
    } else if (event.type === 'tool-failed') {
      blocks[position].failed = event.error;
    }
  }

  return blocks;
}

export function BuilderConsole({
  events = [],
}: {
  events?: BuilderSessionEvent[];
}) {
  const blocks = useMemo(() => buildBlocks(events), [events]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Follow the tail while output streams. The console is the one surface where
  // jumping to the newest line is the expected behaviour, not a scroll hijack.
  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [events]);

  const running = blocks.some((block) => !block.done && !block.failed);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      aria-label="Command console"
    >
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/50 bg-primary/[0.035] px-3">
        <div className="flex min-w-0 items-center gap-1.5 text-xs">
          <TerminalSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="shrink-0 font-medium">Console</span>
          <span className="shrink-0 text-muted-foreground/40">&middot;</span>
          <span className="truncate text-muted-foreground">
            {blocks.length === 0
              ? 'No commands yet'
              : `${blocks.length} command${blocks.length === 1 ? '' : 's'}`}
          </span>
        </div>
        {running && (
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <CircleDashedIcon className="size-3 animate-spin text-primary" />
            Live
          </span>
        )}
      </div>

      {blocks.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-background px-6 py-10">
          <div className="max-w-sm text-center">
            <TerminalSquareIcon className="mx-auto mb-2 size-4 text-muted-foreground" />
            <p className="text-sm font-medium">No command output yet</p>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              When Qeda runs a command for the agent — installs, tests, builds —
              its output streams here while it runs. Shell Mode has its own
              terminal, and commands run by OpenCode or an ACP agent report in
              their own surfaces.
            </p>
          </div>
        </div>
      ) : (
        <div
          ref={scrollRef}
          role="log"
          aria-label="Streamed command output"
          className="min-h-0 flex-1 overflow-auto bg-background px-3 py-2 font-mono text-xs leading-relaxed"
        >
          {blocks.map((block) => {
            const failed = Boolean(block.failed);
            const done = block.done && !failed;
            return (
              <section key={block.callId} className="mb-3 last:mb-0">
                <div className="flex min-w-0 items-center gap-1.5">
                  {failed ? (
                    <TriangleAlertIcon className="size-3 shrink-0 text-destructive" />
                  ) : done ? (
                    <CheckCircle2Icon className="size-3 shrink-0 text-emerald-500/80" />
                  ) : (
                    <CircleDashedIcon className="size-3 shrink-0 animate-spin text-primary" />
                  )}
                  <span
                    className="min-w-0 truncate text-foreground/80"
                    title={block.command ?? undefined}
                  >
                    <span className="mr-1 text-muted-foreground/60">$</span>
                    {block.command ?? 'command'}
                  </span>
                  {failed && (
                    <span className="shrink-0 text-destructive">failed</span>
                  )}
                </div>
                {block.segments.length === 0 ? (
                  <p className="mt-1 pl-4.5 text-muted-foreground/60">
                    Waiting for output…
                  </p>
                ) : (
                  <pre className="mt-1 whitespace-pre-wrap break-words pl-4.5 text-foreground/85">
                    {block.segments.map((segment, segmentIndex) => (
                      <span
                        key={segmentIndex}
                        className={
                          segment.stream === 'stderr'
                            ? 'text-red-500 dark:text-red-400'
                            : undefined
                        }
                      >
                        {segment.text}
                      </span>
                    ))}
                  </pre>
                )}
                {block.failed && (
                  <p className="mt-1 pl-4.5 text-destructive">{block.failed}</p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
