/**
 * __tests__/handoff-tool-renderers.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Tests for the workspace handoff card in components/chat/tool-renderers.tsx.
 *
 * A handoff tool performs nothing — it names the destination and returns its
 * route. The regression this file guards is the card silently doing neither:
 * every handoff tool must name the workspace and expose a working way to get
 * there, and a rejected handoff must fall back to the raw result so its error
 * stays visible.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ToolCard } from '../components/chat/ToolCard';
import { renderSpecializedTool } from '../components/chat/tool-renderers';

const HANDOFF = {
  status: 'handoff',
  destination: { module: 'motion', label: 'Motion', route: '/motion' },
  task: 'Set up the camera and key the turntable.',
  message: 'Motion owns this. Open /motion to continue.',
};

function renderCard(props: {
  toolName: string;
  input?: Record<string, unknown>;
  output?: unknown;
}) {
  return render(
    <MemoryRouter initialEntries={['/chat']}>
      <Routes>
        <Route path="/motion" element={<div>motion route</div>} />
        <Route
          path="*"
          element={
            <ToolCard
              toolName={props.toolName}
              input={props.input ?? {}}
              output={props.output}
              state="output-available"
            />
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Workspace handoff card', () => {
  it.each(['motionEdit', 'traceEdit', 'presenceCoach', 'openWorkspace'])(
    'renders %s as a named destination with its task',
    (toolName) => {
      renderCard({ toolName, output: HANDOFF });

      expect(screen.getByText('Handed to Motion')).toBeInTheDocument();
      expect(screen.getByText('nothing edited here')).toBeInTheDocument();
      expect(
        screen.getByText('Set up the camera and key the turntable.'),
      ).toBeInTheDocument();
    },
  );

  it('navigates to the destination route', () => {
    renderCard({ toolName: 'openWorkspace', output: HANDOFF });

    fireEvent.click(screen.getByRole('button', { name: /open motion/i }));

    expect(screen.getByText('motion route')).toBeInTheDocument();
  });

  it('has no destination button when the result carries no route', () => {
    renderCard({
      toolName: 'openWorkspace',
      output: {
        status: 'handoff',
        destination: { module: 'motion', label: 'Motion' },
        task: 'Do the thing.',
      },
    });

    expect(screen.queryByRole('button', { name: /open/i })).toBeNull();
    expect(screen.getByText('Do the thing.')).toBeInTheDocument();
  });

  it('falls back to the generic card when the handoff is refused', () => {
    // `openWorkspace` refuses the tasks module and unknown ids with success:false;
    // that error must stay visible rather than render an empty destination card.
    expect(
      renderSpecializedTool('openWorkspace', {
        success: false,
        error: 'That work belongs to Tasks itself',
      }),
    ).toBeNull();
  });
});
