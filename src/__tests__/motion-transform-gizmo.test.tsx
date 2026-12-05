import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import type { ForwardedRef, ReactElement, ReactNode, RefObject } from 'react';

const mockTransformControlProps: Array<Record<string, unknown>> = [];
const mockTransformControlsObject = { parent: null };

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
    TransformControls: React.forwardRef(
      (
        { children, ...props }: { children: ReactNode },
        ref: ForwardedRef<unknown>,
      ) => {
        mockTransformControlProps.push({ ...props, children });
        React.useImperativeHandle(ref, () => mockTransformControlsObject);
        return React.createElement(React.Fragment, null, children);
      },
    ),
  };
});

jest.mock('three', () => ({
  Color: class Color {},
  MOUSE: { ROTATE: 0, DOLLY: 1, PAN: 2 },
  SRGBColorSpace: 'srgb',
  Vector3: class Vector3 {},
}));

jest.mock('@/components/motion/scene/MotionNodeRenderers', () => ({
  getMotionThreeRenderer: () => () => null,
  MissingRenderer: () => null,
}));

jest.mock('@/components/motion/scene/MotionWorldBinding', () => ({
  MotionWorldBinding: () => null,
}));

jest.mock('@/components/motion/scene/MotionLookComposer', () => ({
  MotionLookComposer: () => null,
}));

jest.mock('@/components/motion/scene/motion-frame-clock', () => ({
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
      />,
    );

    const controlObject = mockTransformControlProps[0]?.object as
      RefObject<Element | null> | undefined;

    expect(controlObject?.current).toBe(
      container.querySelector('group[name="Product"]'),
    );
    expect(container.querySelector('mesh')).not.toBeInTheDocument();
  });

  it('ignores gizmo hits when selecting nodes without blocking normal selection', () => {
    const onSelectNode = jest.fn();
    render(
      <MotionSceneCanvas
        doc={createStarterMotionDocument('2026-01-01T00:00:00.000Z')}
        clock={{ subscribe: () => () => {} } as never}
        viewMode="editorial"
        stageColor="#171a22"
        gridVisible={false}
        zoom={1}
        selectedNodeId="product"
        onSelectNode={onSelectNode}
      />,
    );

    const nodeElement = mockTransformControlProps[0]?.children as
      | ReactElement<{ onPointerDown?: (event: unknown) => void }>
      | undefined;
    const onPointerDown = nodeElement?.props.onPointerDown;

    onPointerDown?.({
      intersections: [{ object: { parent: null } }],
      nativeEvent: { shiftKey: false, ctrlKey: false, metaKey: false },
      stopPropagation: jest.fn(),
    });
    expect(onSelectNode).toHaveBeenCalledWith('product', {
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
    });

    onPointerDown?.({
      intersections: [{ object: { parent: mockTransformControlsObject } }],
      nativeEvent: { shiftKey: false, ctrlKey: false, metaKey: false },
      stopPropagation: jest.fn(),
    });

    expect(onSelectNode).toHaveBeenCalledTimes(1);
  });
});
