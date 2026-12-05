/**
 * lib/studio/voiceover/script.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Pure script helpers for the Voiceover Studio.
 *
 * A script may contain whole-line section markers such as `[Intro]` or
 * `[Verse 1]`. Those markers are a *visual* structure: they break the script
 * into timeline blocks and let the studio dim the part that is not playing.
 * They are never sent to the speech provider — `stripSectionMarkers` (and the
 * `plainText` returned by `analyseVoiceoverScript`) is what generation uses.
 */

export interface VoiceoverScriptSection {
  /** Stable index-based id — script text is the source of truth. */
  id: string;
  /** Section marker, e.g. `Intro`; `null` for text before the first marker. */
  tag: string | null;
  /** Body text, without the marker line. */
  text: string;
}

export interface TimedVoiceoverScriptSection extends VoiceoverScriptSection {
  startMs: number;
  endMs: number;
}

export interface VoiceoverScriptLine {
  index: number;
  sectionIndex: number;
  kind: 'marker' | 'body';
  text: string;
}

export interface VoiceoverScriptAnalysis {
  sections: VoiceoverScriptSection[];
  lines: VoiceoverScriptLine[];
  plainText: string;
  wordCount: number;
  charCount: number;
  /** Reading-time estimate at ~150 words per minute. */
  estimatedDurationMs: number;
}

const SECTION_MARKER = /^\s*\[([^[\]\r\n]{1,64})\]\s*$/;
const WORDS_PER_SECOND = 2.5;

function normalizeLines(script: string): string[] {
  return script.replace(/\r\n?/g, '\n').split('\n');
}

function trimBody(lines: string[]): string {
  return lines.join('\n').replace(/^\n+|\n+$/g, '');
}

export function splitVoiceoverScript(script: string): {
  sections: VoiceoverScriptSection[];
  lines: VoiceoverScriptLine[];
} {
  // An empty editor has no structure to show — the stage renders its own
  // placeholder instead of a phantom section block on the timeline.
  if (script.trim().length === 0) {
    return { sections: [], lines: [] };
  }

  const lines = normalizeLines(script);
  const sections: VoiceoverScriptSection[] = [];
  const scriptLines: VoiceoverScriptLine[] = [];

  let currentSectionIndex = -1;
  let currentTag: string | null = null;
  let currentBody: string[] = [];

  const flush = () => {
    if (currentSectionIndex < 0) return;
    sections.push({
      id: `section-${currentSectionIndex}`,
      tag: currentTag,
      text: trimBody(currentBody),
    });
  };

  for (const line of lines) {
    const marker = SECTION_MARKER.exec(line);
    if (marker) {
      flush();
      currentSectionIndex = sections.length;
      currentTag = marker[1].trim();
      currentBody = [];
      scriptLines.push({
        index: scriptLines.length,
        sectionIndex: currentSectionIndex,
        kind: 'marker',
        text: line,
      });
      continue;
    }

    if (currentSectionIndex < 0) {
      // Text before the first marker still needs a section so it can be styled,
      // timed and edited. Blank leading lines are kept so the invisible editor
      // and the rendered preview wrap identically.
      currentSectionIndex = 0;
      currentTag = null;
    }

    currentBody.push(line);
    scriptLines.push({
      index: scriptLines.length,
      sectionIndex: currentSectionIndex,
      kind: 'body',
      text: line,
    });
  }

  flush();
  return { sections, lines: scriptLines };
}

/** Rebuild the editable script after one section changed. */
export function composeVoiceoverScript(
  sections: Array<Pick<VoiceoverScriptSection, 'tag' | 'text'>>,
): string {
  return sections
    .map((section) => {
      const body = section.text.replace(/\s+$/g, '');
      if (!section.tag) return body;
      return `[${section.tag}]\n${body}`;
    })
    .join('\n\n')
    .replace(/^\n+|\n+$/g, '');
}

/** The spoken text: section marker lines are structural, never narrated. */
export function stripSectionMarkers(script: string): string {
  return normalizeLines(script)
    .filter((line) => !SECTION_MARKER.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function analyseVoiceoverScript(
  script: string,
): VoiceoverScriptAnalysis {
  const { sections, lines } = splitVoiceoverScript(script);
  const plainText = stripSectionMarkers(script);
  const wordCount = plainText ? (plainText.match(/\S+/g)?.length ?? 0) : 0;
  const charCount = plainText.replace(/\s/g, '').length;
  const estimatedDurationMs = Math.max(
    0,
    Math.round((wordCount / WORDS_PER_SECOND) * 1000),
  );

  return {
    sections,
    lines,
    plainText,
    wordCount,
    charCount,
    estimatedDurationMs,
  };
}

/**
 * Distribute a real audio duration across sections by spoken character count.
 * Character count (not word count) tracks how long a line takes to read closely
 * enough for a playhead highlight, and it keeps pauses/blank markup ignored.
 */
export function timeVoiceoverSections(
  sections: VoiceoverScriptSection[],
  durationMs: number,
  fallbackDurationMs = 0,
): TimedVoiceoverScriptSection[] {
  if (sections.length === 0) return [];

  const effective =
    Number.isFinite(durationMs) && durationMs > 0
      ? durationMs
      : fallbackDurationMs > 0
        ? fallbackDurationMs
        : 1000;

  const weights = sections.map((section) => {
    const body = section.text.replace(/\s/g, '').length;
    return Math.max(1, body);
  });
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);

  let cursor = 0;
  return sections.map((section, index) => {
    const isLast = index === sections.length - 1;
    const endMs = isLast
      ? effective
      : Math.round(cursor + (weights[index] / totalWeight) * effective);
    const timed: TimedVoiceoverScriptSection = {
      ...section,
      startMs: Math.round(cursor),
      endMs: Math.max(Math.round(cursor), endMs),
    };
    cursor = endMs;
    return timed;
  });
}

export function voiceoverSectionAtTime(
  sections: TimedVoiceoverScriptSection[],
  currentMs: number,
): number {
  if (sections.length === 0) return -1;
  const index = sections.findIndex((section) => currentMs < section.endMs);
  return index < 0 ? sections.length - 1 : index;
}

export function formatClock(ms: number): string {
  const safe = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  const totalSeconds = Math.floor(safe / 1000);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(
      seconds,
    ).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatRelativeTime(
  timestamp: number,
  now = Date.now(),
): string {
  const diff = Math.max(0, now - timestamp);
  const seconds = Math.round(diff / 1000);
  if (seconds < 10) return 'Just now';
  if (seconds < 60) {
    return `${seconds} second${seconds === 1 ? '' : 's'} ago`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  }
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function formatSecondsLabel(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const seconds = Math.max(1, Math.round(ms / 1000));
  return `${seconds}s`;
}
