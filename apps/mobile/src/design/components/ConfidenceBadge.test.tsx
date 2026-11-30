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

import { render, screen } from '@testing-library/react-native';

import { confidenceLabel, confidenceTier, ConfidenceBadge } from './ConfidenceBadge';

// Port of ComponentContractTests.testConfidenceBadgeMapsTiersWithExactLabels.
describe('ConfidenceBadge tiers', () => {
  it('maps tiers with the UI-SPEC thresholds', () => {
    expect(confidenceTier(0.92)).toBe('high');
    expect(confidenceTier(0.76)).toBe('medium');
    expect(confidenceTier(0.61)).toBe('low');
    expect(confidenceTier(0.85)).toBe('high');
    expect(confidenceTier(0.7)).toBe('medium');
    expect(confidenceTier(0.6999)).toBe('low');
  });

  it('uses the exact label strings', () => {
    expect(confidenceLabel('high')).toBe('High — single item');
    expect(confidenceLabel('medium')).toBe('Medium — mixed dish');
    expect(confidenceLabel('low')).toBe('Low — review needed');
  });
});

// Port of ComponentContractTests.testConfidenceBadgeRendersItsLabel.
describe('ConfidenceBadge rendering', () => {
  it('renders its label for a low confidence', async () => {
    await render(<ConfidenceBadge confidence={0.61} />);
    const badge = screen.getByTestId('confidence-badge');
    expect(badge).toHaveProp('accessibilityLabel', 'Confidence Low — review needed');
    expect(screen.getByText('Low — review needed', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('renders the compact variant', async () => {
    await render(<ConfidenceBadge confidence={0.92} compact />);
    expect(screen.getByTestId('confidence-badge:compact')).toBeOnTheScreen();
    expect(screen.getByTestId('confidence-badge:compact')).toHaveStyle({
      minHeight: 22,
      paddingLeft: 8,
      paddingRight: 8,
    });
    expect(screen.getByText('High — single item', { includeHiddenElements: true })).toBeOnTheScreen();
  });
});

describe('ConfidenceBadge confidence copy (scan Review)', () => {
  it('says the confidence and nothing about the dish', async () => {
    expect(confidenceLabel('high', 'confidence')).toBe('High confidence');
    expect(confidenceLabel('medium', 'confidence')).toBe('Medium confidence');
    expect(confidenceLabel('low', 'confidence')).toBe('Low confidence');
    await render(<ConfidenceBadge confidence={0.76} copy="confidence" />);
    expect(screen.getByText('Medium confidence')).toBeOnTheScreen();
    expect(screen.queryByText('Medium — mixed dish')).toBeNull();
  });

  it('keeps the dish copy by default', async () => {
    await render(<ConfidenceBadge confidence={0.92} />);
    expect(screen.getByText('High — single item')).toBeOnTheScreen();
  });

  it('names the tier alone for the mini pill of an item card (U-93)', async () => {
    expect(confidenceLabel('low', 'tier')).toBe('Low');
    expect(confidenceLabel('medium', 'tier')).toBe('Medium');
    expect(confidenceLabel('high', 'tier')).toBe('High');
    await render(<ConfidenceBadge confidence={0.92} compact copy="tier" tier="low" />);
    expect(screen.getByTestId('confidence-badge:compact')).toHaveProp('accessibilityLabel', 'Confidence Low');
  });

  it('takes the tier from the number unless a tier is forced', async () => {
    await render(<ConfidenceBadge confidence={0.3} compact copy="tier" />);
    expect(screen.getByTestId('confidence-badge:compact')).toHaveProp('accessibilityLabel', 'Confidence Low');
  });
});
