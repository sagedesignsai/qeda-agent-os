import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { MotionWorldbuilderDialog } from '@/components/motion/MotionWorldbuilderDialog';
import { MotionViewport } from '@/components/motion/MotionViewport';
import { motionStore } from '@/hooks/use-motion-store';
import { createStarterMotionDocument } from '@/lib/motion/defaults';

jest.mock('@/components/motion/scene/MotionSceneCanvas', () => ({
  MotionSceneCanvas: (props: { viewMode: string }) => (
    <div data-testid="mock-scene-canvas" data-view-mode={props.viewMode} />
  ),
}));
jest.mock('../../systems/motion/src/renderer/components/motion/scene/MotionSceneCanvas', () => ({
  MotionSceneCanvas: (props: { viewMode: string }) => (
    <div data-testid="mock-scene-canvas" data-view-mode={props.viewMode} />
  ),
}));

describe('Worldbuilder UI & Play Mode', () => {
  beforeEach(() => {
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    (window as unknown as { electron?: unknown }).electron = {
      ipc: {
        invoke: jest.fn(async (channel: string) => {
          if (channel === 'motion:worldbuilder-tile') return null;
          if (channel === 'motion:worldbuilder-geocode') {
            return [
              { label: 'Soweto Sports Precinct', lat: -26.235, lon: 27.943 },
            ];
          }
          if (channel === 'motion:worldbuilder-build') {
            return {
              ops: [],
              assets: [],
              stats: { residentialCount: 12, roadCount: 3, foliageCount: 8 },
            };
          }
          if (channel === 'motion:worldbuilder-preview') {
            return {
              bounds: { width: 420, depth: 330 },
              datumMeters: 12,
              stats: {
                roadCount: 3,
                buildingFootprints: 14,
                residentialCount: 12,
                foliageCount: 8,
              },
            };
          }
          return null;
        }),
      },
    };
  });

  it('renders map setup and keeps the final generate action visible', () => {
    render(
      <MotionWorldbuilderDialog
        open
        onOpenChange={() => {}}
        mode="editor"
        projectId="prj_1"
        projectAssets={[]}
      />,
    );

    expect(
      screen.getByRole('heading', { name: 'Worldbuilder' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Area/i })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Hero parcel \(0\)/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Data source' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Generate World' }),
    ).toBeInTheDocument();
  });

  it('allows only one settings section open and flags missing provider credentials', () => {
    render(
      <MotionWorldbuilderDialog
        open
        onOpenChange={() => {}}
        mode="editor"
        projectId="prj_1"
        projectAssets={[]}
      />,
    );

    expect(
      screen.getByRole('combobox', { name: 'Data source' }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Model replacements/i }),
    );
    expect(
      screen.queryByRole('combobox', { name: 'Data source' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Houses' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Data source/i }));
    expect(
      screen.queryByRole('combobox', { name: 'Houses' }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Data source' }), {
      target: { value: 'mapbox' },
    });

    expect(screen.getByRole('alert')).toHaveTextContent(/Mapbox access token/i);
    expect(
      screen.getByRole('button', { name: 'Generate World' }),
    ).toBeDisabled();
  });

  it('generates a preview only when the preview tab is opened', async () => {
    const invoke = jest.mocked(window.electron.ipc.invoke);
    render(
      <MotionWorldbuilderDialog
        open
        onOpenChange={() => {}}
        mode="editor"
        projectId="prj_1"
        projectAssets={[]}
      />,
    );

    expect(invoke).not.toHaveBeenCalledWith(
      'motion:worldbuilder-preview',
      expect.anything(),
    );
    const previewTab = screen.getByRole('tab', { name: 'Preview' });
    fireEvent.mouseDown(previewTab, { button: 0 });
    expect(previewTab).toHaveAttribute('aria-selected', 'true');
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'motion:worldbuilder-preview',
        expect.anything(),
      ),
    );
    expect(await screen.findByText(/Area footprint/i)).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Configure' }), {
      button: 0,
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Data source' }), {
      target: { value: 'mapbox' },
    });
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Preview' }), {
      button: 0,
    });
    expect(screen.getByText('Settings have changed')).toBeInTheDocument();
  });

  it('does not retry a failed preview on tab changes but allows a manual retry', async () => {
    const invoke = jest.mocked(window.electron.ipc.invoke);
    let previewCalls = 0;
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'motion:worldbuilder-preview') {
        previewCalls += 1;
        if (previewCalls === 1) throw new Error('Overpass is unavailable.');
        return {
          bounds: { width: 420, depth: 330 },
          datumMeters: 12,
          stats: {
            roadCount: 3,
            buildingFootprints: 14,
            residentialCount: 12,
            foliageCount: 8,
          },
        };
      }
      return null;
    });

    render(
      <MotionWorldbuilderDialog
        open
        onOpenChange={() => {}}
        mode="editor"
        projectId="prj_1"
        projectAssets={[]}
      />,
    );

    const selectTab = (name: 'Configure' | 'Preview') =>
      fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });

    selectTab('Preview');
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        'motion:worldbuilder-preview',
        expect.anything(),
      ),
    );
    expect(
      await screen.findByText('Overpass is unavailable.'),
    ).toBeInTheDocument();
    expect(previewCalls).toBe(1);

    selectTab('Configure');
    selectTab('Preview');
    expect(previewCalls).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: 'Retry preview' }));
    expect(await screen.findByText(/Area footprint/i)).toBeInTheDocument();
    expect(previewCalls).toBe(2);
  });

  it('switches MotionViewport into Interactive Play mode and displays hotspot/lighting controls', () => {
    const doc = createStarterMotionDocument('2026-01-01T00:00:00.000Z');
    motionStore.loadDocument(doc);
    motionStore.commit('Add world sky and hotspot', [
      {
        op: 'scene.node.add',
        nodeId: 'wb_sky',
        type: 'world.sky',
        name: 'World Sky & Sun',
      },
      {
        op: 'scene.node.add',
        nodeId: 'wb_hs',
        type: 'world.hotspot',
        name: 'Main Arena',
        props: {
          title: 'Main Arena',
          description: 'Hero sports complex',
          category: 'sports',
          cameraPosition: [40, 25, 40],
          cameraTarget: [0, 0, 0],
        },
      },
    ]);

    render(<MotionViewport />);

    const playToggle = screen.getByRole('radio', {
      name: /Interactive Play view/i,
    });
    fireEvent.click(playToggle);

    expect(screen.getByTestId('mock-scene-canvas')).toHaveAttribute(
      'data-view-mode',
      'play',
    );
    expect(
      screen.getByRole('button', { name: 'Main Arena' }),
    ).toBeInTheDocument();
    expect(screen.getByTitle('Night (21:30)')).toBeInTheDocument();
  });
});
