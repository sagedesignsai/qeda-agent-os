import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useTheme } from 'next-themes';
import {
  getPreset,
  loadAppearance,
  mergeTokens,
  saveAppearance,
} from '@/lib/theme-presets';
import type { AppearanceState } from '@/lib/theme-presets';

interface AppearanceContextValue {
  state: AppearanceState;
  preset: ReturnType<typeof getPreset>;
  setPreset: (id: string) => void;
  setOverride: (mode: 'light' | 'dark', token: string, value: string) => void;
  resetOverrides: () => void;
}

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

const APPEARANCE_PERSIST_DEBOUNCE_MS = 180;

interface PendingAppearanceWrite {
  state: AppearanceState;
  mode: 'light' | 'dark';
  background: string;
}

function toHex(color: string): string {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return color;
    ctx.fillStyle = color;
    return String(ctx.fillStyle);
  } catch {
    return color;
  }
}

function applyAppearance(state: AppearanceState): void {
  const preset = getPreset(state.presetId);
  const light = mergeTokens(preset.light, state.overrides.light);
  const dark = mergeTokens(preset.dark, state.overrides.dark);

  const radius = preset.radius ? `--radius: ${preset.radius};` : '';
  const spacing = preset.spacing ? `--spacing: ${preset.spacing};` : '';

  const lightCss = Object.entries(light)
    .map(([k, v]) => `--${k}: ${v};`)
    .join(' ');
  const darkCss = Object.entries(dark)
    .map(([k, v]) => `--${k}: ${v};`)
    .join(' ');

  const css = `:root { ${lightCss} ${radius} ${spacing} }\n.dark { ${darkCss} ${radius} ${spacing} }`;

  let style = document.getElementById('qeda-appearance');
  if (!style) {
    style = document.createElement('style');
    style.id = 'qeda-appearance';
    document.head.appendChild(style);
  }
  style.textContent = css;
}

export function AppearanceProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [state, setState] = useState<AppearanceState>(loadAppearance);
  const { resolvedTheme } = useTheme();
  const pendingWrite = useRef<PendingAppearanceWrite | null>(null);
  const writeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    applyAppearance(state);
  }, [state]);

  const flushPersistence = useCallback(() => {
    if (writeTimer.current !== null) {
      clearTimeout(writeTimer.current);
      writeTimer.current = null;
    }
    const write = pendingWrite.current;
    pendingWrite.current = null;
    if (!write) return;

    saveAppearance(write.state);
    void window.electron.ipc
      .invoke('theme:save', {
        mode: write.mode,
        background: write.background,
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const preset = getPreset(state.presetId);
    const tokens =
      resolvedTheme === 'light'
        ? mergeTokens(preset.light, state.overrides.light)
        : mergeTokens(preset.dark, state.overrides.dark);
    pendingWrite.current = {
      state,
      mode: resolvedTheme === 'light' ? 'light' : 'dark',
      background: toHex(tokens.background),
    };
    if (writeTimer.current !== null) clearTimeout(writeTimer.current);
    writeTimer.current = setTimeout(
      flushPersistence,
      APPEARANCE_PERSIST_DEBOUNCE_MS,
    );

    return () => {
      if (writeTimer.current !== null) {
        clearTimeout(writeTimer.current);
        writeTimer.current = null;
      }
    };
  }, [state, resolvedTheme, flushPersistence]);

  useEffect(() => () => flushPersistence(), [flushPersistence]);

  const setPreset = useCallback((id: string) => {
    setState({ presetId: id, overrides: {} });
  }, []);

  const setOverride = useCallback(
    (mode: 'light' | 'dark', token: string, value: string) => {
      setState((prev) => ({
        ...prev,
        overrides: {
          ...prev.overrides,
          [mode]: { ...(prev.overrides[mode] ?? {}), [token]: value },
        },
      }));
    },
    [],
  );

  const resetOverrides = useCallback(() => {
    setState((prev) => ({ ...prev, overrides: {} }));
  }, []);

  const value: AppearanceContextValue = {
    state,
    preset: getPreset(state.presetId),
    setPreset,
    setOverride,
    resetOverrides,
  };

  return (
    <AppearanceContext.Provider value={value}>
      {children}
    </AppearanceContext.Provider>
  );
}

export function useAppearance(): AppearanceContextValue {
  const ctx = useContext(AppearanceContext);
  if (!ctx)
    throw new Error('useAppearance must be used within AppearanceProvider');
  return ctx;
}
