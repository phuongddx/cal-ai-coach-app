/**
 * RNTL test of the shared step scaffold: the step caption clears the status bar
 * (run 46220838364: the rail sat at y=4, inside the status bar, over the clock).
 *
 * Dual-react preamble: jest-expo pins `react-native` but not `react`; app-side
 * requests are re-pointed onto the renderer's copy. See findings/U-22.md.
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

import { render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { space } from '../../design';

import { StepScaffold } from './StepScaffold';

const metrics = { frame: { x: 0, y: 0, width: 402, height: 874 }, insets: { top: 59, left: 0, right: 0, bottom: 34 } };
const inProvider = (ui: ReactElement) => <SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>;

describe('the shared step scaffold', () => {
  it('pads the caption rail by the top inset, so the step caption clears the status bar', async () => {
    await render(
      inProvider(
        <StepScaffold title="About you" progress={0.25} action={() => undefined}>
          {null}
        </StepScaffold>,
      ),
    );

    expect(screen.getByText('Step 2 of 9')).toBeOnTheScreen();
    const rail = screen.getByTestId('onboarding.rail');
    const style = Array.isArray(rail.props.style) ? Object.assign({}, ...rail.props.style) : rail.props.style;
    expect(style.paddingTop).toBe(space.xs + 59);
  });
});
