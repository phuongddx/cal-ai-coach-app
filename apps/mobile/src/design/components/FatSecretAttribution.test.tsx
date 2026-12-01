/**
 * The fatsecret attribution component (U-110 amendment 2): the badge resolves
 * by theme, the press opens the policy page, and a failed image falls back to
 * the exact Attribution Snippet text.
 */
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

import { fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { badgeSource, FatSecretAttribution } from './FatSecretAttribution';

describe('FatSecretAttribution', () => {
  it('renders the badge as a link labelled with the policy alt text', async () => {
    await render(<FatSecretAttribution />);
    const link = screen.getByRole('link', { name: 'Nutrition information provided by fatsecret Platform API' });
    expect(link).toBeOnTheScreen();
    expect(screen.getByTestId('fatsecretAttribution.image')).toBeOnTheScreen();
    expect(screen.queryByText('Powered by fatsecret Platform API')).not.toBeOnTheScreen();
  });

  it('the theme picks the badge: white on dark, brand on light', () => {
    const white = require('../../../assets/brand/fatsecret/powered_by_fatsecret_horizontal_white.png');
    const brand = require('../../../assets/brand/fatsecret/powered_by_fatsecret_horizontal_brand.png');
    expect(badgeSource(true)).toBe(white);
    expect(badgeSource(false)).toBe(brand);
  });

  it('pressing the badge opens the policy page', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockImplementation(() => Promise.resolve(true as unknown as void));
    await render(<FatSecretAttribution />);
    fireEvent.press(screen.getByTestId('fatsecretAttribution'));
    expect(openURL).toHaveBeenCalledWith('https://platform.fatsecret.com');
    openURL.mockRestore();
  });

  it('a failed image falls back to the exact Attribution Snippet text, still a link', async () => {
    await render(<FatSecretAttribution />);
    fireEvent(screen.getByTestId('fatsecretAttribution.image'), 'error', { nativeEvent: {} });
    expect(await screen.findByText('Powered by fatsecret Platform API')).toBeOnTheScreen();
    expect(screen.queryByTestId('fatsecretAttribution.image')).not.toBeOnTheScreen();
    expect(screen.getByRole('link', { name: 'Nutrition information provided by fatsecret Platform API' })).toBeOnTheScreen();
  });
});
