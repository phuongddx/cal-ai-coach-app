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

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ScrollView } from 'react-native';

import { WHEEL_ROW_HEIGHT, WheelField } from './WheelField';

const GRAMS = [100, 150, 200, 250, 300] as const;

/**
 * The RN jest preset gives every mocked ScrollView a shared `scrollTo`
 * jest.fn on the component prototype — the spy seam for the scroll asks.
 */
const scrollToMock = ScrollView.prototype.scrollTo as unknown as jest.Mock;

function momentumEvent(offsetRows: number) {
  return {
    nativeEvent: {
      contentOffset: { y: offsetRows * 36 },
      layoutMeasurement: { height: 108 },
      contentSize: { height: 36 * GRAMS.length },
    },
  };
}

describe('WheelField', () => {
  it('shows label, selected value and the wheel rows', async () => {
    await render(
      <WheelField
        label="Portion"
        items={[...GRAMS]}
        selection={200}
        onSelectionChange={() => {}}
        displayText={(item) => `${item} g`}
      />,
    );
    expect(screen.getByText('Portion')).toBeOnTheScreen();
    expect(screen.getByTestId('wheel-value:Portion')).toHaveTextContent('200 g');
    expect(screen.getByText('300 g', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('reports the picked row as the new selection', async () => {
    const onSelectionChange = jest.fn();
    await render(
      <WheelField
        label="Portion"
        items={[...GRAMS]}
        selection={200}
        onSelectionChange={onSelectionChange}
        displayText={(item) => `${item} g`}
      />,
    );
    const scroll = screen.getByTestId('wheel-scroll:Portion');
    await act(async () => {
      await fireEvent(scroll, 'momentumScrollEnd', momentumEvent(2));
    });
    expect(onSelectionChange).not.toHaveBeenCalled(); // same row as the selection
    await act(async () => {
      await fireEvent(scroll, 'momentumScrollEnd', momentumEvent(3));
    });
    expect(onSelectionChange).toHaveBeenCalledWith(250);
  });

  it('clamps the picked row into range', async () => {
    const onSelectionChange = jest.fn();
    await render(
      <WheelField
        label="Portion"
        items={[...GRAMS]}
        selection={300}
        onSelectionChange={onSelectionChange}
        displayText={(item) => `${item} g`}
      />,
    );
    const scroll = screen.getByTestId('wheel-scroll:Portion');
    await act(async () => {
      await fireEvent(scroll, 'momentumScrollEnd', momentumEvent(99));
    });
    expect(onSelectionChange).not.toHaveBeenCalled(); // 300 is already selected
    await act(async () => {
      await fireEvent(scroll, 'momentumScrollEnd', momentumEvent(0));
    });
    expect(onSelectionChange).toHaveBeenCalledWith(100);
  });

  it('asks the scroll view for the offset of the selection when the content has its size', async () => {
    await render(
      <WheelField
        label="Portion"
        items={[...GRAMS]}
        selection={250}
        onSelectionChange={() => {}}
        displayText={(item) => `${item} g`}
      />,
    );
    scrollToMock.mockClear();
    const scroll = screen.getByTestId('wheel-scroll:Portion');
    await act(async () => {
      await fireEvent(scroll, 'contentSizeChange', 320, WHEEL_ROW_HEIGHT * GRAMS.length);
    });
    expect(scrollToMock).toHaveBeenCalledWith({ y: 3 * WHEEL_ROW_HEIGHT, animated: false });
  });

  it('asks the scroll view again when the selection changes', async () => {
    const view = await render(
      <WheelField
        label="Portion"
        items={[...GRAMS]}
        selection={100}
        onSelectionChange={() => {}}
        displayText={(item) => `${item} g`}
      />,
    );
    scrollToMock.mockClear();
    await act(async () => {
      view.rerender(
        <WheelField
          label="Portion"
          items={[...GRAMS]}
          selection={300}
          onSelectionChange={() => {}}
          displayText={(item) => `${item} g`}
        />,
      );
    });
    expect(scrollToMock).toHaveBeenCalledWith({ y: 4 * WHEEL_ROW_HEIGHT, animated: false });

    scrollToMock.mockClear();
    await act(async () => {
      view.rerender(
        <WheelField
          label="Portion"
          items={[...GRAMS]}
          selection={300}
          onSelectionChange={() => {}}
          displayText={(item) => `${item} g`}
        />,
      );
    });
    expect(scrollToMock).not.toHaveBeenCalled(); // the same selection asks for nothing
  });

  it('treats a selection outside the items as the first row', async () => {
    const items: number[] = [...GRAMS];
    await render(
      <WheelField
        label="Portion"
        items={items}
        selection={999}
        onSelectionChange={() => {}}
        displayText={(item) => `${item} g`}
      />,
    );
    scrollToMock.mockClear();
    const scroll = screen.getByTestId('wheel-scroll:Portion');
    await act(async () => {
      await fireEvent(scroll, 'contentSizeChange', 320, WHEEL_ROW_HEIGHT * GRAMS.length);
    });
    expect(scrollToMock).toHaveBeenCalledWith({ y: 0, animated: false });
  });
});
