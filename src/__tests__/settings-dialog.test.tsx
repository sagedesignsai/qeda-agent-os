/**
 * __tests__/settings-dialog.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * The multiview Settings dialog. Two behaviours are load-bearing enough to pin:
 *
 * 1. Switching sections must NOT discard in-progress work. The shell mounts a
 *    section on first visit, then keeps it mounted and hides it so a half-typed
 *    API key survives a trip to another section and back.
 * 2. Per-section saves must send ONLY their own fields, and an untouched key
 *    input must be omitted entirely so the encrypted key already on disk
 *    survives. `settings:save` merges rather than replaces, which is what makes
 *    both of these safe.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
  within,
} from '@testing-library/react';
import { ThemeProvider } from 'next-themes';
import { SettingsDialog } from '../components/settings/SettingsDialog';
import type { SettingsSectionId } from '../components/settings/settings-sections';

// jsdom lacks these; Radix (Dialog/Select/ToggleGroup) expects them.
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

global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

type ProviderModelResult = { models: string[]; error?: string };
type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolveDeferred!: (value: T) => void;
  let rejectDeferred!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    resolveDeferred = resolve;
    rejectDeferred = reject;
  });
  return {
    promise,
    resolve: resolveDeferred,
    reject: rejectDeferred,
  };
}

function provider(id: string, name: string) {
  return {
    id,
    name,
    apiKeySet: true,
    apiKeySource: 'environment',
    apiKeyPreference: 'environment',
    apiKeyEnvs: [],
    freeModels: [`${id}-default-model`],
  };
}

const defaultSettings = {
  activeProvider: 'groq',
  activeModel: 'openai/gpt-oss-120b',
  fallbackEnabled: true,
  embeddingProvider: '',
  embeddingModel: '',
  visionModel: '',
};
let settingsResult = { ...defaultSettings };
let providerList = [provider('groq', 'Groq')];
let providerModelLoader:
  ((providerId: string) => Promise<ProviderModelResult>) | null = null;

const invoke = jest.fn((channel: string, payload?: unknown) => {
  switch (channel) {
    case 'settings:get':
      return Promise.resolve(settingsResult);
    case 'providers:list':
      return Promise.resolve(providerList);
    case 'services:list':
      return Promise.resolve([
        {
          id: 'tavily',
          name: 'Tavily',
          category: 'search',
          configured: false,
          source: null,
          note: '',
          docsUrl: 'https://docs.tavily.com',
        },
      ]);
    case 'providers:models': {
      const providerId = (payload as { providerId: string }).providerId;
      if (providerModelLoader) return providerModelLoader(providerId);
      return Promise.resolve({ models: ['openai/gpt-oss-120b'] });
    }
    case 'vision-models:list':
      return Promise.resolve([]);
    default:
      return Promise.resolve(undefined);
  }
});

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    writable: true,
    value: jest.fn(),
  });
  Object.defineProperty(window, 'electron', {
    writable: true,
    value: {
      ipc: {
        invoke,
        on: () => () => {},
        once: () => {},
      },
    },
  });
});

beforeEach(() => {
  invoke.mockClear();
  settingsResult = { ...defaultSettings };
  providerList = [provider('groq', 'Groq')];
  providerModelLoader = null;
});

const TEST_TIMEOUT = 20_000;

function renderDialog(initialSection?: 'models' | 'builder') {
  return render(
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
      <SettingsDialog
        open
        onOpenChange={() => {}}
        initialSection={initialSection}
      />
    </ThemeProvider>,
  );
}

/** Every `settings:save` payload recorded so far. */
function savePayloads(): Record<string, unknown>[] {
  // The renderer passes payloads as a second argument, so widen the recorded
  // tuple to read the settings-save payload back.
  return invoke.mock.calls
    .filter((call) => call[0] === 'settings:save')
    .map((call) => (call as unknown as [string, Record<string, unknown>])[1]);
}

/**
 * Scope queries to one section. Visited sections stay mounted (inactive ones
 * are `hidden`), so an unscoped `getByRole('button', {name: 'Save'})` can be
 * ambiguous by design.
 */
function panel(id: SettingsSectionId) {
  const el = document.getElementById(`settings-panel-${id}`);
  if (!el) throw new Error(`settings panel "${id}" is not mounted`);
  return within(el);
}

function prepareProviderRace(activeProvider: string, visionModel: string) {
  const providerA = deferred<ProviderModelResult>();
  const providerB = deferred<ProviderModelResult>();
  const requests: string[] = [];
  settingsResult = {
    ...defaultSettings,
    activeProvider,
    activeModel: 'initial-model',
    visionModel,
  };
  providerList = [
    provider('provider-a', 'Provider A'),
    provider('provider-b', 'Provider B'),
  ];
  providerModelLoader = (providerId) => {
    requests.push(providerId);
    return providerId === 'provider-a' ? providerA.promise : providerB.promise;
  };
  return { providerA, providerB, requests };
}

async function chooseProvider(triggerId: string, label: string) {
  const trigger = document.getElementById(triggerId);
  if (!trigger) throw new Error(`Missing select trigger: ${triggerId}`);
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('option', { name: label }));
}

describe('SettingsDialog', () => {
  it(
    'renders a section rail and starts on AI & Models',
    async () => {
      renderDialog();

      const rail = screen.getByRole('navigation', {
        name: /settings sections/i,
      });
      expect(rail).toBeInTheDocument();

      for (const label of [
        'AI & Models',
        'Builder & MCP',
        'Skills',
        'Terminal',
        'Embeddings',
        'Appearance',
      ]) {
        expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
      }

      // The active section is the current page, and its panel is the visible one.
      expect(
        screen.getByRole('button', { name: 'AI & Models' }),
      ).toHaveAttribute('aria-current', 'page');
      expect(
        await screen.findByRole('heading', { name: 'AI & Models' }),
      ).toBeInTheDocument();
    },
    TEST_TIMEOUT,
  );

  it(
    'defers unvisited panels and shares settings and service reads',
    async () => {
      renderDialog();

      await screen.findByLabelText('Tavily');

      expect(
        panel('offline').queryByText(/models downloaded/i),
      ).not.toBeInTheDocument();
      expect(
        invoke.mock.calls.filter(([channel]) => channel === 'settings:get'),
      ).toHaveLength(1);
      expect(
        invoke.mock.calls.filter(([channel]) => channel === 'services:list'),
      ).toHaveLength(1);

      fireEvent.click(screen.getByRole('button', { name: 'Builder & MCP' }));
      await waitFor(() => {
        expect(panel('builder').getByText('Local Agent')).toBeInTheDocument();
      });
      expect(
        invoke.mock.calls.filter(([channel]) => channel === 'services:list'),
      ).toHaveLength(1);

      fireEvent.click(screen.getByRole('button', { name: 'Approvals' }));
      expect(
        panel('approvals').getByRole('heading', { name: 'Approval mode' }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Computer Use' }));
      expect(
        panel('computeruse').getByText('Enable computer use'),
      ).toBeInTheDocument();
      expect(
        invoke.mock.calls.filter(([channel]) => channel === 'settings:get'),
      ).toHaveLength(1);
    },
    TEST_TIMEOUT,
  );

  it(
    'mounts an initial deep-linked section without briefly mounting AI & Models',
    async () => {
      renderDialog('builder');

      await waitFor(() => {
        expect(panel('builder').getByText('Local Agent')).toBeInTheDocument();
      });
      expect(
        invoke.mock.calls.some(([channel]) => channel === 'providers:list'),
      ).toBe(false);
      expect(
        invoke.mock.calls.filter(([channel]) => channel === 'services:list'),
      ).toHaveLength(1);
    },
    TEST_TIMEOUT,
  );

  it(
    'exposes approval modes as one labeled native radio group',
    async () => {
      renderDialog();
      fireEvent.click(screen.getByRole('button', { name: 'Approvals' }));

      const group = await panel('approvals').findByRole('group', {
        name: 'Approval mode',
      });
      const radios = within(group).getAllByRole('radio');
      expect(radios).toHaveLength(3);
      expect(
        radios.every((radio) => radio.getAttribute('type') === 'radio'),
      ).toBe(true);
      expect(
        within(group).getByRole('radio', { name: 'Supervised' }),
      ).toBeChecked();
      expect(
        within(group).getByRole('radio', { name: 'Supervised' }),
      ).toHaveAccessibleDescription(/Ask before irreversible or metered work/);

      fireEvent.click(within(group).getByRole('radio', { name: 'Agent' }));
      expect(within(group).getByRole('radio', { name: 'Agent' })).toBeChecked();
      expect(
        within(group).getByRole('radio', { name: 'Supervised' }),
      ).not.toBeChecked();
    },
    TEST_TIMEOUT,
  );

  it(
    'keeps chat models from the selected provider when responses arrive out of order',
    async () => {
      const { providerA, providerB, requests } = prepareProviderRace(
        'provider-a',
        '',
      );
      renderDialog();
      await waitFor(() => expect(requests).toEqual(['provider-a']));

      await chooseProvider('provider-select', 'Provider B');
      await waitFor(() =>
        expect(requests).toEqual(['provider-a', 'provider-b']),
      );

      await act(async () => {
        providerB.resolve({ models: ['provider-b-model'] });
        await providerB.promise;
      });
      fireEvent.click(document.getElementById('model-select')!);
      expect(
        await screen.findByRole('option', { name: 'provider-b-model' }),
      ).toBeInTheDocument();

      await act(async () => {
        providerA.resolve({ models: ['provider-a-model'] });
        await providerA.promise;
      });
      expect(
        screen.getByRole('option', { name: 'provider-b-model' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('option', { name: 'provider-a-model' }),
      ).not.toBeInTheDocument();
    },
    TEST_TIMEOUT,
  );

  it(
    'ignores stale chat-model errors and loading completion',
    async () => {
      const { providerA, providerB, requests } = prepareProviderRace(
        'provider-a',
        '',
      );
      renderDialog();
      await waitFor(() => expect(requests).toEqual(['provider-a']));

      await chooseProvider('provider-select', 'Provider B');
      await waitFor(() =>
        expect(requests).toEqual(['provider-a', 'provider-b']),
      );
      const reload = screen.getByRole('button', { name: 'Reload' });

      await act(async () => {
        providerA.reject(new Error('stale provider error'));
        await providerA.promise.catch(() => undefined);
      });
      expect(reload).toBeDisabled();
      expect(
        screen.queryByText(/stale provider error/),
      ).not.toBeInTheDocument();

      await act(async () => {
        providerB.resolve({ models: ['provider-b-model'] });
        await providerB.promise;
      });
      expect(reload).not.toBeDisabled();
    },
    TEST_TIMEOUT,
  );

  it(
    'keeps vision models from the selected provider when responses arrive out of order',
    async () => {
      const { providerA, providerB, requests } = prepareProviderRace(
        '',
        'provider-a/initial-vision',
      );
      renderDialog();
      await waitFor(() => expect(requests).toEqual(['provider-a']));

      await chooseProvider('vision-provider-select', 'Provider B');
      await waitFor(() =>
        expect(requests).toEqual(['provider-a', 'provider-b']),
      );

      await act(async () => {
        providerB.resolve({ models: ['provider-b-vision'] });
        await providerB.promise;
      });
      fireEvent.click(document.getElementById('vision-model-select')!);
      expect(
        await screen.findByRole('option', { name: 'provider-b-vision' }),
      ).toBeInTheDocument();

      await act(async () => {
        providerA.resolve({ models: ['provider-a-vision'] });
        await providerA.promise;
      });
      expect(
        screen.getByRole('option', { name: 'provider-b-vision' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('option', { name: 'provider-a-vision' }),
      ).not.toBeInTheDocument();
    },
    TEST_TIMEOUT,
  );

  it(
    'does not clear vision-model loading when a superseded request finishes',
    async () => {
      const { providerA, providerB, requests } = prepareProviderRace(
        '',
        'provider-a/initial-vision',
      );
      renderDialog();
      await waitFor(() => expect(requests).toEqual(['provider-a']));

      await chooseProvider('vision-provider-select', 'Provider B');
      await waitFor(() =>
        expect(requests).toEqual(['provider-a', 'provider-b']),
      );
      const reload = screen.getAllByRole('button', { name: 'Reload' })[1];

      await act(async () => {
        providerA.resolve({ models: ['provider-a-vision'] });
        await providerA.promise;
      });
      expect(reload).toBeDisabled();

      await act(async () => {
        providerB.resolve({ models: ['provider-b-vision'] });
        await providerB.promise;
      });
      expect(reload).not.toBeDisabled();
    },
    TEST_TIMEOUT,
  );

  it(
    'saves Terminal preferences without replacing other settings',
    async () => {
      renderDialog();

      fireEvent.click(screen.getByRole('button', { name: 'Terminal' }));
      const shellPath =
        await panel('terminal').findByLabelText('Shell executable');
      fireEvent.change(shellPath, { target: { value: '/bin/zsh' } });
      fireEvent.blur(shellPath);

      await waitFor(() => {
        expect(savePayloads()).toHaveLength(1);
      });

      expect(savePayloads()[0]).toMatchObject({
        terminal: { shellPath: '/bin/zsh' },
      });
    },
    TEST_TIMEOUT,
  );

  it(
    'keeps a half-typed key when the user visits another section and returns',
    async () => {
      renderDialog();

      const tavily = await screen.findByLabelText('Tavily');
      fireEvent.change(tavily, { target: { value: 'typed-but-not-saved' } });

      // Leave and come back.
      fireEvent.click(screen.getByRole('button', { name: 'Appearance' }));
      expect(
        screen.getByRole('heading', { name: 'Appearance' }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'AI & Models' }));

      await waitFor(() => {
        expect(screen.getByLabelText('Tavily')).toHaveValue(
          'typed-but-not-saved',
        );
      });
    },
    TEST_TIMEOUT,
  );

  it(
    'omits untouched key fields so the stored key survives',
    async () => {
      renderDialog();

      await screen.findByLabelText('Tavily');
      fireEvent.click(panel('models').getByRole('button', { name: /^Save$/ }));

      await waitFor(() => {
        expect(savePayloads()).toHaveLength(1);
      });

      const payload = savePayloads()[0];
      // The provider/model selection is saved…
      expect(payload).toMatchObject({
        activeProvider: 'groq',
        activeModel: 'openai/gpt-oss-120b',
      });
      // …but the untouched key fields are not part of the payload at all. Sending
      // an empty string would clear the encrypted key on disk.
      expect(payload).not.toHaveProperty('serviceKeys');
    },
    TEST_TIMEOUT,
  );

  it(
    'saves embeddings without disturbing the chat model',
    async () => {
      renderDialog();

      fireEvent.click(screen.getByRole('button', { name: 'Embeddings' }));
      const model = await screen.findByLabelText('Embedding model');
      fireEvent.change(model, { target: { value: 'text-embedding-3-small' } });
      fireEvent.click(
        panel('embeddings').getByRole('button', { name: /^Save$/ }),
      );

      await waitFor(() => {
        expect(savePayloads()).toHaveLength(1);
      });

      // Only the embedding fields. No activeProvider/activeModel, so changing
      // the embedding model cannot reset the chat model.
      expect(savePayloads()[0]).toEqual({
        embeddingProvider: '',
        embeddingModel: 'text-embedding-3-small',
      });
    },
    TEST_TIMEOUT,
  );
});
