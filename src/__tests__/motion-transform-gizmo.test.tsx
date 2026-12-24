import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import type { RefObject } from 'react';

const mockTransformControlProps: Array<Record<string, unknown>> = [];

jest.mock('@react-three/fiber', () => {
  const React = require('react');
  const state = {
    camera: {},
    controls: null,
    events: {},
    get: () => ({ controls: null }),
    gl: {},
    invalidate: jest.fn(),
    scene: {},
    set: jest.fn(),
  };

  return {
    Canvas: ({ children }: { children: unknown }) =>
      React.createElement(React.Fragment, null, children),
    useFrame: jest.fn(),
    useThree: (selector: (value: typeof state) => unknown) => selector(state),
  };
});

jest.mock('@react-three/drei', () => {
  const React = require('react');

  return {
    OrbitControls: () => null,
    TransformControls: ({ children, ...props }: { children: unknown }) => {
      mockTransformControlProps.push(props);
      return React.createElement(React.Fragment, null, children);
    },
  };
});

jest.mock('three', () => ({
  Color: class Color {},
  MOUSE: { ROTATE: 0, DOLLY: 1, PAN: 2 },
  SRGBColorSpace: 'srgb',
  Vector3: class Vector3 {},
}));

jest.mock('../../systems/motion/src/renderer/components/motion/scene/MotionNodeRenderers', () => ({
  getMotionThreeRenderer: () => () => null,
  MissingRenderer: () => null,
}));

jest.mock('../../systems/motion/src/renderer/components/motion/scene/MotionWorldBinding', () => ({
  MotionWorldBinding: () => null,
}));

jest.mock('../../systems/motion/src/renderer/components/motion/scene/MotionLookComposer', () => ({
  MotionLookComposer: () => null,
}));

jest.mock('../../systems/motion/src/renderer/components/motion/scene/motion-frame-clock', () => ({
  subscribeMotionFrameClock: () => () => {},
}));

import { MotionSceneCanvas } from '@/components/motion/scene/MotionSceneCanvas';
import { createStarterMotionDocument } from '@/lib/motion/defaults';

describe('Motion scene transform gizmo', () => {
  beforeEach(() => mockTransformControlProps.splice(0));

  it('attaches TransformControls to the selected node group', () => {
    Object.defineProperty(HTMLElement.prototype, 'userData', {
      configurable: true,
      value: {},
    });
    const { container } = render(
      <MotionSceneCanvas
        doc={createStarterMotionDocument('2026-01-01T00:00:00.000Z')}
        clock={{ subscribe: () => () => {} } as never}
        viewMode="editorial"
        stageColor="#171a22"
        gridVisible={false}
        zoom={1}
        selectedNodeId="product"
        showEditorStage={false}
      />,
    );

    const controlObject = mockTransformControlProps[0]?.object as
      RefObject<Element | null> | undefined;

    expect(controlObject?.current).toBe(
      container.querySelector('group[name="Product"]'),
    );
  });
});
