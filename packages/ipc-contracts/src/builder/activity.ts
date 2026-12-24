/**
 * lib/builder/activity.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * One-line description of what the Builder agent is doing right now.
 *
 * The canvas needs a readable status while the user is in the Code surface —
 * otherwise an agent that is still working looks identical to an idle one, and
 * the editor starts to read as the primary surface. This is deliberately a
 * summary, not a second activity feed: the conversation keeps the detail.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { BuilderSessionEvent } from './session';

export interface BuilderAgentActivity {
  /** Short human sentence, safe to truncate in a bar. */
  label: string;
  tone: 'active' | 'attention' | 'error' | 'idle';
  running: boolean;
}

const LABEL_LIMIT = 90;

function truncate(value: string, limit = LABEL_LIMIT): string {
  const compact = value.replace(/\s+/g, ' ').trim();
  return compact.length > limit ? `${compact.slice(0, limit - 1)}…` : compact;
}

function activity(
  label: string,
  tone: BuilderAgentActivity['tone'],
  running: boolean,
): BuilderAgentActivity {
  return { label: truncate(label), tone, running };
}

/**
 * Derive the live status from the tail of the normalized feed.
 *
 * Later events win, except for an unresolved permission/form: those are
 * waiting on the user and must not be hidden behind the tool call that
 * triggered them. `interaction-resolved` marks them handled.
 */
export function describeBuilderActivity(
  events: BuilderSessionEvent[],
  running: boolean,
): BuilderAgentActivity {
  const recent = events.slice(-60);
  const resolved = new Set<string>();
  for (const event of recent) {
    if (event.type === 'interaction-resolved') {
      resolved.add(event.interactionId);
    }
  }

  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const event = recent[index];

    switch (event.type) {
      case 'permission':
        if (!resolved.has(event.request.id)) {
          return activity('Waiting for your approval', 'attention', running);
        }
        break;
      case 'form':
        if (!resolved.has(event.form.id)) {
          return activity('Waiting for your input', 'attention', running);
        }
        break;
      case 'error':
        return activity(event.message || 'The last turn failed', 'error', running);
      case 'status':
        if (event.status === 'failed') {
          return activity(event.message || 'The last turn failed', 'error', running);
        }
        if (event.status === 'retrying') {
          return activity(event.message || 'Retrying the last step', 'active', true);
        }
        if (event.status === 'interrupted') {
          return activity('Stopped by you', 'idle', false);
        }
        if (event.status === 'idle') {
          return activity('Ready for your next instruction', 'idle', false);
        }
        break;
      case 'tool-started':
        return activity(`Using ${event.name}`, 'active', running);
      case 'tool-completed': {
        const started = recent.find(
          (candidate): candidate is Extract<
            BuilderSessionEvent,
            { type: 'tool-started' }
          > =>
            candidate.type === 'tool-started' &&
            candidate.callId === event.callId,
        );
        return activity(
          `Finished ${started?.name ?? 'a step'}`,
          running ? 'active' : 'idle',
          running,
        );
      }
      case 'tool-failed':
        return activity('A tool failed', 'error', running);
      case 'file-changed':
        return activity(`Changed ${event.path}`, 'active', running);
      case 'plan-created':
        return activity(
          `Planning ${event.plan.items.length} step${event.plan.items.length === 1 ? '' : 's'}`,
          'active',
          running,
        );
      case 'plan-item-updated':
        return activity('Updating the plan', 'active', running);
      case 'text-delta':
        return activity('Writing a response', 'active', running);
      case 'user-prompt':
        return activity('Working on your request', 'active', running);
      default:
        break;
    }
  }

  return running
    ? activity('Working on your request', 'active', true)
    : activity('Ready for your next instruction', 'idle', false);
}
