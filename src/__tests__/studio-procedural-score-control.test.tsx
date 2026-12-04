/**
 * __tests__/studio-procedural-score-control.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The timeline's procedural score control: it sends the configured score to the
 * main process and blocks requests the engine would reject.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProceduralScoreControl } from '../components/studio/content/primitives/ProceduralScoreControl';

function mockElectronInvoke(result: unknown) {
  const invoke = jest.fn(async () => result);
  Object.defineProperty(window, 'electron', {
    configurable: true,
    value: { ipc: { invoke } },
  });
  return invoke;
}

function openControl() {
  fireEvent.click(screen.getByRole('button', { name: 'Procedural score' }));
}

describe('ProceduralScoreControl', () => {
  it('keeps the submit button disabled until a project is open', () => {
    mockElectronInvoke({
      success: true,
      measuredLufs: -15,
      targetReached: true,
    });
    render(<ProceduralScoreControl takeId={null} />);
    openControl();

    expect(screen.getByText('Open a project to score it.')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add score to timeline' }),
    ).toBeDisabled();
  });

  it('sends the chosen mood, length and cue timings to the main process', async () => {
    const invoke = mockElectronInvoke({
      success: true,
      assetId: 'asset-1',
      measuredLufs: -15,
      targetReached: true,
    });
    render(<ProceduralScoreControl takeId="take-1" />);
    openControl();

    fireEvent.click(screen.getByRole('button', { name: 'Driving' }));
    fireEvent.change(screen.getByLabelText('Length (seconds)'), {
      target: { value: '12' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add cue' }));
    fireEvent.change(screen.getByLabelText('Cue 1 sound'), {
      target: { value: 'pop' },
    });
    fireEvent.change(screen.getByLabelText('Cue 1 start (seconds)'), {
      target: { value: '2.5' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Add score to timeline' }),
    );

    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('studio:procedural-score-add', {
        takeId: 'take-1',
        mood: 'driving',
        durationMs: 12000,
        cues: [{ sfx: 'pop', atMs: 2500 }],
      }),
    );
  });

  it('blocks a cue that starts after the score ends', () => {
    mockElectronInvoke({
      success: true,
      measuredLufs: -15,
      targetReached: true,
    });
    render(<ProceduralScoreControl takeId="take-1" />);
    openControl();

    fireEvent.click(screen.getByRole('button', { name: 'Add cue' }));
    fireEvent.change(screen.getByLabelText('Cue 1 start (seconds)'), {
      target: { value: '45' },
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Every cue must start inside the score.',
    );
    expect(
      screen.getByRole('button', { name: 'Add score to timeline' }),
    ).toBeDisabled();
  });
});
