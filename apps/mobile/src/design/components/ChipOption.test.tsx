/** Dual-react preamble — see docs/rn-migration/findings/U-22.md. */
jest.mock('react', () => {
  const rnPath: string = (require as unknown as { resolve: (id: string) => string }).resolve('react-native');
  const root = rnPath.slice(0, rnPath.indexOf('/react-native/'));
  return jest.requireActual(`${root}/react`);
});
jest.mock('react/jsx-runtime', () => {
  const rnPath: string = (require as unknown as { resolve: (id: string) => string }).resolve('react-native');
  const root = rnPath.slice(0, rnPath.indexOf('/react-native/'));
  return jest.requireActual(`${root}/react/jsx-runtime`);
});

import { render, screen, userEvent } from '@testing-library/react-native';

import { size } from '../tokens';

import { ChipOption, chipHeight, chipHitSlop } from './ChipOption';

describe('ChipOption', () => {
  it('marks the selected chip', async () => {
    await render(<ChipOption title="Lose" isSelected />);
    const chip = screen.getByTestId('chip-option:Lose');
    expect(chip).toHaveProp('accessibilityState', { selected: true });
  });

  it('marks the unselected chip', async () => {
    await render(<ChipOption title="Gain" isSelected={false} />);
    expect(screen.getByTestId('chip-option:Gain')).toHaveProp(
      'accessibilityState',
      { selected: false },
    );
  });

  it('fires onSelect on press', async () => {
    const onSelect = jest.fn();
    await render(<ChipOption title="Maintain" isSelected={false} onSelect={onSelect} />);
    await userEvent.press(screen.getByTestId('chip-option:Maintain'));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('has a target of at least 44 pt: the drawn height plus the hit slop', async () => {
    await render(<ChipOption title="Gain" isSelected={false} />);
    const chip = screen.getByTestId('chip-option:Gain');
    expect(chipHeight + 2 * chipHitSlop).toBeGreaterThanOrEqual(size.tap);
    expect(chip).toHaveProp('hitSlop', { top: chipHitSlop, bottom: chipHitSlop });
    expect(chip).toHaveStyle({ minHeight: chipHeight, minWidth: size.tap });
    expect(size.tap).toBe(44);
  });

  it('takes its own identifier when a screen gives one (U-93)', async () => {
    await render(<ChipOption title="+ Brand" isSelected={false} testID="scan.describe.chip.brand" />);
    expect(screen.getByTestId('scan.describe.chip.brand')).toBeOnTheScreen();
    expect(screen.queryByTestId('chip-option:+ Brand')).toBeNull();
  });

  it('a disabled chip ignores presses and says so (U-93)', async () => {
    const onSelect = jest.fn();
    await render(<ChipOption title="+ Amount" isSelected={false} onSelect={onSelect} disabled />);
    const chip = screen.getByTestId('chip-option:+ Amount');
    expect(chip).toHaveProp('accessibilityState', { selected: false, disabled: true });
    await userEvent.press(chip);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
