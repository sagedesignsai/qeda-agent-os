import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { OllamaView } from '@/components/settings/views/OllamaView';

function installIpc(connectionStates: boolean[]) {
  let connectionCheck = 0;
  const invoke = jest.fn((channel: string) => {
    switch (channel) {
      case 'ollama:check-connection': {
        const isRunning =
          connectionStates[
            Math.min(connectionCheck, connectionStates.length - 1)
          ];
        connectionCheck += 1;
        return Promise.resolve({ isRunning });
      }
      case 'ollama:is-installed':
        return Promise.resolve(true);
      case 'ollama:get-version':
        return Promise.resolve('0.5.0');
      case 'ollama:list-models':
        return Promise.resolve({ models: ['llama3'] });
      case 'ollama:get-running':
        return Promise.resolve(['llama3']);
      case 'ollama:start-server':
        return Promise.resolve({ success: true, message: 'Ollama started' });
      default:
        return Promise.resolve(null);
    }
  });

  window.electron = {
    ipc: { invoke, on: jest.fn(() => () => {}) },
  } as unknown as typeof window.electron;

  return invoke;
}

describe('OllamaView model loading', () => {
  it('loads installed and running models after a successful initial check', async () => {
    const invoke = installIpc([true]);
    render(<OllamaView />);

    await screen.findByText('Installed Models');
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('ollama:list-models', {
        baseURL: undefined,
      });
      expect(invoke).toHaveBeenCalledWith('ollama:get-running', undefined);
    });
    expect(
      invoke.mock.calls.filter(([channel]) => channel === 'ollama:list-models'),
    ).toHaveLength(1);
    expect(
      invoke.mock.calls.filter(([channel]) => channel === 'ollama:get-running'),
    ).toHaveLength(1);
  });

  it('does not fetch connected-only model lists when the initial check is disconnected', async () => {
    const invoke = installIpc([false]);
    render(<OllamaView />);

    await screen.findByText('Ollama server is not reachable');
    expect(
      invoke.mock.calls.some(([channel]) => channel === 'ollama:list-models'),
    ).toBe(false);
    expect(
      invoke.mock.calls.some(([channel]) => channel === 'ollama:get-running'),
    ).toBe(false);
  });

  it('loads both model lists after reconnecting from a disconnected state', async () => {
    const invoke = installIpc([false, true]);
    render(<OllamaView />);

    await screen.findByText('Ollama server is not reachable');
    fireEvent.click(
      screen.getByRole('button', { name: 'Start Ollama Server' }),
    );
    await screen.findByText('Ollama started');

    await waitFor(
      () => {
        expect(
          invoke.mock.calls.filter(
            ([channel]) => channel === 'ollama:check-connection',
          ),
        ).toHaveLength(2);
        expect(
          invoke.mock.calls.filter(
            ([channel]) => channel === 'ollama:list-models',
          ),
        ).toHaveLength(1);
        expect(
          invoke.mock.calls.filter(
            ([channel]) => channel === 'ollama:get-running',
          ),
        ).toHaveLength(1);
      },
      { timeout: 5000 },
    );
  }, 10_000);
});
