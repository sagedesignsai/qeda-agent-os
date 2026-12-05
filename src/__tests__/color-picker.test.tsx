import '@testing-library/jest-dom';

import { fireEvent, render, screen } from '@testing-library/react';

import {
  ColorPicker,
  ColorPickerField,
  colorAtPosition,
  parseGradient,
  serializeGradient,
} from '@/components/ui/color-picker';

describe('gradient helpers', () => {
  it('round-trips a simple linear gradient', () => {
    const value = 'linear-gradient(135deg, #1e1b4b 0%, #0ea5e9 100%)';
    const gradient = parseGradient(value);

    expect(gradient).not.toBeNull();
    expect(gradient?.type).toBe('linear');
    expect(gradient?.angle).toBe(135);
    expect(gradient && serializeGradient(gradient)).toBe(value);
  });

  it('maps directions to angles and distributes missing stop positions', () => {
    const gradient = parseGradient(
      'linear-gradient(to right, #ffffff, #000000)',
    );

    expect(gradient?.angle).toBe(90);
    expect(gradient?.stops).toHaveLength(2);
    expect(gradient?.stops[0].position).toBe(0);
    expect(gradient?.stops[1].position).toBe(100);
  });

  it('parses radial descriptors without treating them as stops', () => {
    const gradient = parseGradient(
      'radial-gradient(circle at center, #38bdf8 0%, #020617 100%)',
    );

    expect(gradient?.type).toBe('radial');
    expect(gradient?.stops).toHaveLength(2);
  });

  it('samples the midpoint between two stops', () => {
    const gradient = parseGradient(
      'linear-gradient(90deg, #000000 0%, #ffffff 100%)',
    );

    expect(gradient).not.toBeNull();
    expect(colorAtPosition(gradient?.stops ?? [], 50)).toBe('#808080');
  });
});

describe('ColorPicker', () => {
  it('edits a solid color through the hex input', () => {
    const onChange = jest.fn();
    render(<ColorPicker value="#ff0000" onChange={onChange} />);

    const input = screen.getByLabelText('Color value');
    expect(input).toHaveValue('#ff0000');

    fireEvent.change(input, { target: { value: '#00ff00' } });
    fireEvent.blur(input);

    expect(onChange).toHaveBeenCalledWith('#00ff00');
  });

  it('edits a gradient angle and type', () => {
    const onChange = jest.fn();
    render(
      <ColorPicker
        value="linear-gradient(90deg, #ff0000 0%, #0000ff 100%)"
        onChange={onChange}
      />,
    );

    expect(screen.getByRole('button', { name: 'Gradient' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.change(screen.getByLabelText('Gradient angle'), {
      target: { value: '45' },
    });
    expect(onChange).toHaveBeenCalledWith(
      'linear-gradient(45deg, #ff0000 0%, #0000ff 100%)',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Radial' }));
    expect(onChange).toHaveBeenLastCalledWith(
      'radial-gradient(circle, #ff0000 0%, #0000ff 100%)',
    );
  });

  it('preserves gradient edits when toggling between modes', () => {
    const onChange = jest.fn();
    const value = 'linear-gradient(90deg, #ff0000 0%, #0000ff 100%)';
    render(<ColorPicker value={value} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Solid' }));
    expect(onChange).toHaveBeenLastCalledWith('#ff0000');

    fireEvent.click(screen.getByRole('button', { name: 'Gradient' }));
    expect(onChange).toHaveBeenLastCalledWith(value);
  });

  it('adds a stop to a gradient', () => {
    const onChange = jest.fn();
    render(
      <ColorPicker
        value="linear-gradient(90deg, #ff0000 0%, #0000ff 100%)"
        onChange={onChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add gradient stop' }));

    const serialized = onChange.mock.calls.at(-1)?.[0] as string;
    expect(serialized.match(/%/g)).toHaveLength(3);
  });
});

describe('ColorPickerField', () => {
  it('opens the picker from the swatch', () => {
    render(
      <ColorPickerField label="Fill" value="#ff0000" onChange={jest.fn()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Fill color picker' }));

    expect(
      screen.getByRole('button', { name: 'Gradient' }),
    ).toBeInTheDocument();
  });

  it('accepts gradient syntax the visual editor cannot parse', () => {
    const onChange = jest.fn();
    render(
      <ColorPickerField
        label="Background"
        value="#000000"
        onChange={onChange}
        allowGradient
      />,
    );

    const input = screen.getByLabelText('Background value');
    fireEvent.change(input, {
      target: { value: 'conic-gradient(#ffffff, #000000)' },
    });
    fireEvent.blur(input);

    expect(onChange).toHaveBeenCalledWith('conic-gradient(#ffffff, #000000)');
  });

  it('hides gradient mode when gradients are disabled', () => {
    render(
      <ColorPickerField
        label="Fill"
        value="#ff0000"
        onChange={jest.fn()}
        allowGradient={false}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Fill color picker' }));

    expect(
      screen.queryByRole('button', { name: 'Gradient' }),
    ).not.toBeInTheDocument();
  });
});
