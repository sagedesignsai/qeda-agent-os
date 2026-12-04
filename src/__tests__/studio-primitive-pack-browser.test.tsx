/**
 * __tests__/studio-primitive-pack-browser.test.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Pack browser (phase 6): packs load when the section opens, enablement and
 * removal go through IPC, built-in packs stay read-only, and a rejected install
 * reports its reason.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { PrimitivePackBrowser } from '../components/studio/content/primitives/PrimitivePackBrowser';
import type { PrimitivePackSummary } from '../lib/studio/primitives/packs';

jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn() },
}));

const CORE: PrimitivePackSummary = {
  packId: 'qeda.core',
  version: '1.0.0',
  name: 'Qeda Core',
  author: 'Qeda',
  license: 'MIT',
  source: 'builtin',
  status: 'builtin',
  enabled: true,
  error: null,
  primitiveCount: 42,
};

const SAMPLE: PrimitivePackSummary = {
  packId: 'qeda.sample',
  version: '1.0.0',
  name: 'Qeda Sample Pack',
  author: 'Qeda',
  license: 'MIT',
  source: 'installed',
  status: 'active',
  enabled: true,
  error: null,
  primitiveCount: 1,
};

type Handler = (payload?: unknown) => unknown;

function mockElectronIpc(handlers: Record<string, Handler>) {
  const invoke = jest.fn(async (channel: string, payload?: unknown) => {
    const handler = handlers[channel];
    if (!handler) throw new Error(`Unexpected IPC channel ${channel}`);
    return handler(payload);
  });
  Object.defineProperty(window, 'electron', {
    configurable: true,
    value: { ipc: { invoke, on: jest.fn(() => () => {}) } },
  });
  return invoke;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('PrimitivePackBrowser', () => {
  it('loads packs when opened and disables an installed pack through IPC', async () => {
    let packs: PrimitivePackSummary[] = [CORE, SAMPLE];
    const invoke = mockElectronIpc({
      'studio:primitive-pack-list': () => packs,
      'studio:primitive-pack-installed': () => [],
      'studio:primitive-pack-set-enabled': () => {
        packs = [CORE, { ...SAMPLE, enabled: false, status: 'disabled' }];
        return packs;
      },
    });

    render(<PrimitivePackBrowser />);
    expect(screen.queryByText(/Qeda Sample Pack/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Packs' }));
    expect(await screen.findByText(/Qeda Sample Pack/)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Disable Qeda Sample Pack 1.0.0' }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Enable Qeda Sample Pack 1.0.0' }),
      ).toBeInTheDocument(),
    );
    expect(invoke).toHaveBeenCalledWith('studio:primitive-pack-set-enabled', {
      packId: 'qeda.sample',
      version: '1.0.0',
      enabled: false,
    });
  });

  it('keeps built-in packs read-only', async () => {
    mockElectronIpc({
      'studio:primitive-pack-list': () => [CORE],
      'studio:primitive-pack-installed': () => [],
    });

    render(<PrimitivePackBrowser />);
    fireEvent.click(screen.getByRole('button', { name: 'Packs' }));

    expect(await screen.findByText('Built in')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Remove Qeda Core/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Disable Qeda Core/ }),
    ).not.toBeInTheDocument();
  });

  it('reports why a rejected pack was not installed', async () => {
    mockElectronIpc({
      'studio:primitive-pack-list': () => [CORE],
      'studio:primitive-pack-installed': () => [],
      'studio:primitive-pack-install': () => ({
        status: 'rejected',
        errors: [
          'primitives/pulse.json (qeda.sample/pulse): [unseeded-random] Math.random() is forbidden.',
        ],
        warnings: [],
      }),
    });

    render(<PrimitivePackBrowser />);
    fireEvent.click(screen.getByRole('button', { name: 'Packs' }));
    fireEvent.click(
      await screen.findByRole('button', { name: 'Install pack…' }),
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Pack was not installed',
        expect.objectContaining({
          description: expect.stringMatching(/Math\.random\(\) is forbidden/),
        }),
      ),
    );
  });
});
