import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { BuilderModePicker } from '@/components/model-builder/BuilderModePicker';

describe('BuilderModePicker', () => {
  it('shows both modes and reports the selected id', () => {
    const onSelect = jest.fn();
    render(<BuilderModePicker activeMode="hard-surface" onSelect={onSelect} />);

    expect(screen.getByText('Architect')).toBeInTheDocument();
    expect(screen.getByText('Hard Surface')).toBeInTheDocument();
    expect(screen.getByText('Reference camera')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Architect'));
    expect(onSelect).toHaveBeenCalledWith('architect');
  });
});