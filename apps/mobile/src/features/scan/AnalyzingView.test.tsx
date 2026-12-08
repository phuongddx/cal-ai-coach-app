/**
 * RNTL cases for the Analyzing screen's two variants: the photo scan (Ember frame 02: blurred capture, thumb, "Reading
 * your plate") and the barcode scan (frame 120 `a-barcode-nostages`: no backdrop, the barcode tile, "Looking up the
 * product"). Pixels are the Simulator evidence of U-113; behavior is asserted through texts and testIDs.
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

import { act, render, screen, userEvent } from '@testing-library/react-native';

import { buildScanRequest } from '../../data/api/scanClient';
import { AnalyzingView } from './AnalyzingView';
import { formatBarcodeDigits } from './BarcodeTile';
import { ANALYZING_SLOW_AFTER_MS, ANALYZING_VERY_SLOW_AFTER_MS } from './scanCopy';
import { GateApi, makeModel } from './scanTestKit';
import type { ScanModel } from './scanModel';

function analyzingModel(request: ReturnType<typeof buildScanRequest>, thumb: { uri: string } | null = { uri: 'file:///capture.jpg' }): ScanModel {
  const model = makeModel({ api: new GateApi() });
  model.analyze({ thumb, request });
  return model;
}

const BARCODE = buildScanRequest({ kind: 'barcode', barcode: '4006381333931' });
const PHOTO = buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' });

describe('AnalyzingView, barcode scan (frame 120)', () => {
  it('shows "Looking up the product" and the scanned digits in 1-6-6 groups', async () => {
    await render(<AnalyzingView model={analyzingModel(BARCODE)} animationsDisabled />);
    expect(screen.getByText('Looking up the product')).toBeOnTheScreen();
    expect(screen.queryByText('Reading your plate')).not.toBeOnTheScreen();
    expect(screen.getByTestId('scan.analyzing.barcodeTile')).toBeOnTheScreen();
    expect(screen.getByText('4 006381 333931')).toBeOnTheScreen();
  });

  it('renders no Image and no backdrop, even when the capture service handed a stand-in thumb', async () => {
    await render(<AnalyzingView model={analyzingModel(BARCODE)} animationsDisabled />);
    expect(screen.queryByTestId('scan.analyzing.backdrop', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId('scan.analyzing.backdropImage', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId('scan.analyzing.thumb')).toBeNull();
    // The host tree has no Image element at all (the backdrop and the thumb are the only Images of this screen).
    expect(JSON.stringify(screen.toJSON())).not.toContain('"type":"Image"');
  });

  it('shows the time line and Cancel, and Cancel returns to capture', async () => {
    const model = analyzingModel(BARCODE);
    await render(<AnalyzingView model={model} animationsDisabled />);
    expect(screen.getByText('Usually under 5 seconds')).toBeOnTheScreen();
    expect(screen.getByText('Cancel')).toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('scan.cancel'));
    expect(model.getState().phase.kind).toBe('capture');
  });

  it('draws no step list: the scan API reports no stages', async () => {
    await render(<AnalyzingView model={analyzingModel(BARCODE)} animationsDisabled />);
    expect(screen.queryByTestId('scan.checklist')).not.toBeOnTheScreen();
    expect(screen.queryByText('Barcode read')).not.toBeOnTheScreen();
    expect(screen.queryByText('Finding the product')).not.toBeOnTheScreen();
  });

  it('keeps animating when animations are on', async () => {
    await render(<AnalyzingView model={analyzingModel(BARCODE)} />);
    expect(screen.getByText('Looking up the product')).toBeOnTheScreen();
  });
});

describe('AnalyzingView, photo scan (frame 02)', () => {
  it('shows "Reading your plate" over the blurred backdrop with the thumb', async () => {
    await render(<AnalyzingView model={analyzingModel(PHOTO)} animationsDisabled />);
    expect(screen.getByText('Reading your plate')).toBeOnTheScreen();
    // Guard for the barcode case above: the same serialization does see the photo variant's Image.
    expect(JSON.stringify(screen.toJSON())).toContain('"type":"Image"');
    expect(screen.queryByText('Looking up the product')).not.toBeOnTheScreen();
    expect(screen.getByTestId('scan.analyzing.backdrop', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('scan.analyzing.thumb')).toBeOnTheScreen();
    expect(screen.queryByTestId('scan.analyzing.barcodeTile')).toBeNull();
  });

  it('shows "Usually under 10 seconds" and Cancel, not the barcode lookup\'s 5 second line', async () => {
    await render(<AnalyzingView model={analyzingModel(PHOTO)} animationsDisabled />);
    expect(screen.getByText('Usually under 10 seconds')).toBeOnTheScreen();
    expect(screen.queryByText('Usually under 5 seconds')).not.toBeOnTheScreen();
    expect(screen.getByText('Cancel')).toBeOnTheScreen();
  });

  it('answers a long wait with a new line at 10 s and again at 20 s', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    try {
      await render(<AnalyzingView model={analyzingModel(PHOTO)} animationsDisabled />);
      expect(screen.getByText('Usually under 10 seconds')).toBeOnTheScreen();
      await act(async () => {
        jest.advanceTimersByTime(ANALYZING_SLOW_AFTER_MS - 1);
      });
      expect(screen.getByText('Usually under 10 seconds')).toBeOnTheScreen();
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(screen.getByText('Still working. Some meals take a little longer.')).toBeOnTheScreen();
      expect(screen.queryByText('Usually under 10 seconds')).not.toBeOnTheScreen();
      await act(async () => {
        jest.advanceTimersByTime(ANALYZING_VERY_SLOW_AFTER_MS - ANALYZING_SLOW_AFTER_MS - 1);
      });
      expect(screen.getByText('Still working. Some meals take a little longer.')).toBeOnTheScreen();
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(screen.getByText('Taking longer than usual.')).toBeOnTheScreen();
      expect(screen.getByText('Cancel')).toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });

  it('a text scan after a barcode scan goes back to the photo title', async () => {
    const model = analyzingModel(BARCODE);
    model.cancelAnalyzing();
    model.analyzeDescription('two eggs on toast');
    await render(<AnalyzingView model={model} animationsDisabled />);
    expect(screen.getByText('Reading your plate')).toBeOnTheScreen();
    expect(screen.queryByTestId('scan.analyzing.barcodeTile')).toBeNull();
  });
});

describe('formatBarcodeDigits', () => {
  it('groups 13 digits as 1-6-6', () => {
    expect(formatBarcodeDigits('4006381333931')).toBe('4 006381 333931');
  });

  it('leaves a 12-digit code as scanned', () => {
    expect(formatBarcodeDigits('036000291452')).toBe('036000291452');
  });

  it('leaves an 8-digit code as scanned', () => {
    expect(formatBarcodeDigits('96385074')).toBe('96385074');
  });
});
