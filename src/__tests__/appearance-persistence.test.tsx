import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ThemeProvider } from 'next-themes';
import { ColorField } from '@/components/motion/inspector/controls/color-field';
import { AppearanceProvider, useAppearance } from '@/hooks/use-appearance';

const invoke = jest.fn(() => Promise.resolve(undefined));

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

function AppearanceHarness() {
  const { state, preset, setPreset, setOverride, resetOverrides } =
    useAppearance();
  const background = state.overrides.dark?.background ?? preset.dark.background;

  return (
    <>
      <ColorField
        id="background"
        label="background"
        value={background}
        onChange={(value) => setOverride('dark', 'background', value)}
      />
      <button onClick={() => setPreset('rose')}>Use Rose preset</button>
      <button onClick={resetOverrides}>Reset overrides</button>
    </>
  );
}

function renderAppearance() {
  return render(
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
      <AppearanceProvider>
        <AppearanceHarness />
      </AppearanceProvider>
    </ThemeProvider>,
  );
}

describe('AppearanceProvider persistence', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    document.getElementById('qeda-appearance')?.remove();
    invoke.mockClear();
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: () => ({ fillStyle: '' }),
    });
    Object.defineProperty(window, 'electron', {
      configurable: true,
      value: { ipc: { invoke } },
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('updates CSS immediately and coalesces rapid picker, preset, and reset changes', () => {
    renderAppearance();

    const picker = screen.getByLabelText('background color picker');
    fireEvent.change(picker, { target: { value: '#112233' } });
    fireEvent.change(picker, { target: { value: '#223344' } });
    fireEvent.change(picker, { target: { value: '#334455' } });

    expect(document.getElementById('qeda-appearance')?.textContent).toContain(
      '--background: #334455;',
    );
    expect(localStorage.getItem('qeda:appearance')).toBeNull();
    expect(invoke).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(180);
    });

    expect(
      JSON.parse(localStorage.getItem('qeda:appearance') ?? '{}').overrides.dark
        .background,
    ).toBe('#334455');
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenLastCalledWith('theme:save', {
      mode: 'dark',
      background: '#334455',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Use Rose preset' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset overrides' }));
    expect(localStorage.getItem('qeda:appearance')).not.toContain('rose');

    act(() => {
      jest.advanceTimersByTime(180);
    });
    expect(JSON.parse(localStorage.getItem('qeda:appearance') ?? '{}')).toEqual(
      {
        presetId: 'rose',
        overrides: {},
      },
    );
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('flushes the latest pending appearance when the provider unmounts', () => {
    const { unmount } = renderAppearance();

    fireEvent.change(screen.getByLabelText('background color picker'), {
      target: { value: '#abcdef' },
    });
    expect(localStorage.getItem('qeda:appearance')).toBeNull();

    unmount();

    expect(
      JSON.parse(localStorage.getItem('qeda:appearance') ?? '{}').overrides.dark
        .background,
    ).toBe('#abcdef');
    expect(invoke).toHaveBeenCalledTimes(1);
    act(() => {
      jest.runOnlyPendingTimers();
    });
    expect(invoke).toHaveBeenCalledTimes(1);
  });
});
