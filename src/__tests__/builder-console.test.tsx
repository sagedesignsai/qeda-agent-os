/**
 * __tests__/builder-console.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The Console surface groups streamed chunks under the command that produced
 * them and keeps stderr distinguishable.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { BuilderConsole } from '@/components/builder/BuilderConsole';
import type { BuilderSessionEvent } from '@/lib/builder/session';

const base = { sessionId: 'session-1', createdAt: 1 };

function event(partial: Record<string, unknown>, id: string): BuilderSessionEvent {
  return {
    ...base,
    eventId: id,
    ...partial,
  } as BuilderSessionEvent;
}

describe('BuilderConsole', () => {
  it('says plainly that nothing has run yet', () => {
    render(<BuilderConsole events={[]} />);

    expect(screen.getByText('No command output yet')).toBeInTheDocument();
  });

  it('groups streamed chunks under the command that produced them', () => {
    render(
      <BuilderConsole
        events={[
          event(
            {
              type: 'tool-started',
              callId: 'call-1',
              name: 'runShellCommand',
              input: { command: 'npm test' },
            },
            'e1',
          ),
          event(
            {
              type: 'console-output',
              callId: 'call-1',
              stream: 'stdout',
              text: 'PASS suite\n',
            },
            'e2',
          ),
          event(
            {
              type: 'console-output',
              callId: 'call-1',
              stream: 'stderr',
              text: 'a warning\n',
            },
            'e3',
          ),
          event(
            { type: 'tool-completed', callId: 'call-1', output: 'done' },
            'e4',
          ),
        ]}
      />,
    );

    expect(screen.getByText(/npm test/)).toBeInTheDocument();
    expect(screen.getByText(/PASS suite/)).toBeInTheDocument();
    expect(screen.getByText(/a warning/)).toBeInTheDocument();
    expect(screen.getByText('1 command')).toBeInTheDocument();
  });

  it('marks a failed command without hiding its output', () => {
    render(
      <BuilderConsole
        events={[
          event(
            {
              type: 'tool-started',
              callId: 'call-2',
              name: 'runShellCommand',
              input: { command: 'npm run build' },
            },
            'e1',
          ),
          event(
            {
              type: 'console-output',
              callId: 'call-2',
              stream: 'stderr',
              text: 'TS2304: cannot find name\n',
            },
            'e2',
          ),
          event(
            {
              type: 'tool-failed',
              callId: 'call-2',
              error: 'Command exited with code 1',
            },
            'e3',
          ),
        ]}
      />,
    );

    expect(screen.getByText('failed')).toBeInTheDocument();
    expect(screen.getByText(/cannot find name/)).toBeInTheDocument();
    expect(screen.getByText(/Command exited with code 1/)).toBeInTheDocument();
  });
});
