/**
 * RNTL cases for the scan screens, one per state of the SwiftUI snapshot matrix (ScanSnapshotTests:
 * viewfinder, analyzing, review light/dark/ED-safe/long-title, 404, quota) plus the describe, correction and
 * saved screens. Behavior is asserted through labels and testIDs; pixels are the Simulator evidence.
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

import { act, fireEvent, render, screen, userEvent, within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { buildScanRequest } from '../../data/api/scanClient';
import { darkColors, setEdSafeMode } from '../../design';
import { FixtureEntitlementApi, FixtureScanApi } from '../../testing';
import { configureEntitlementStore, refreshEntitlement, resetEntitlementStoreForTests } from '../billing/entitlementStore';
import { AnalyzingView, BACKDROP_BLUR } from './AnalyzingView';
import { DescribeMealSheet, insertDescribePrompt } from './DescribeMealSheet';
import { QuotaReachedView } from './QuotaReachedView';
import { ReviewSheetView } from './ReviewSheetView';
import { ScanFlowView } from './ScanFlowView';
import { ANALYZING_SLOW_AFTER_MS, ANALYZING_VERY_SLOW_AFTER_MS } from './scanCopy';
import { ScanSavedView } from './ScanSavedView';
import { createFixtureCaptureService } from './scanCapture';
import { GateApi, makeModel, makeRealPersistence, twoItemResponse, waitUntil } from './scanTestKit';
import type { ScanModel } from './scanModel';

afterEach(() => {
  setEdSafeMode(false);
  resetEntitlementStoreForTests();
  jest.restoreAllMocks();
});

function reviewModel(): ScanModel {
  const model = makeModel({ api: new GateApi() });
  model.receive(twoItemResponse());
  return model;
}

async function modelInPhase(api: ConstructorParameters<typeof FixtureScanApi>[0], phase: string): Promise<ScanModel> {
  const model = makeModel({ api: new FixtureScanApi(api) });
  model.analyze({ thumb: null, request: buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' }) });
  await waitUntil(() => model.getState().phase.kind === phase);
  return model;
}

type QuotaEntitlement = { tier: 'free'; scansUsed: number; scanLimit: number; windowResetAt: string };

/** A model in quotaReached whose 402 envelope carries exactly this entitlement (or none). */
async function quotaModel(entitlement?: QuotaEntitlement): Promise<ScanModel> {
  const api = {
    analyzeFood: async () =>
      Promise.reject({ name: 'ScanApiError', kind: 'envelope', status: 402, code: 'FREE_LIMIT_REACHED', entitlement, isQuotaReached: true, isBarcodeNotFound: false, isSchemaError: false }),
  };
  const model = makeModel({ api });
  model.analyze({ thumb: null, request: buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' }) });
  await waitUntil(() => model.getState().phase.kind === 'quotaReached');
  return model;
}

describe('AnalyzingView (scan-analyzing)', () => {
  it('shows the heading, the thumb and Cancel while analyzing, with no checklist', async () => {
    const model = makeModel({ api: new GateApi() });
    model.analyze({ thumb: null, request: buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' }) });
    await render(<AnalyzingView model={model} animationsDisabled />);
    expect(screen.getByText('Reading your plate')).toBeOnTheScreen();
    expect(screen.getByText('Usually under 10 seconds')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.analyzing.thumb')).toBeOnTheScreen();
    expect(screen.queryByTestId('scan.checklist')).not.toBeOnTheScreen();
    expect(screen.queryByText('Detecting food')).not.toBeOnTheScreen();
    expect(screen.getByText('Cancel')).toBeOnTheScreen();
  });

  it('draws the blurred capture under a scrim token behind the thumb (frame 02)', async () => {
    const model = makeModel({ api: new GateApi() });
    model.analyze({ thumb: { uri: 'file:///capture.jpg' }, request: buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' }) });
    await render(<AnalyzingView model={model} animationsDisabled />);
    // The backdrop is decoration, hidden from accessibility: query it with the hidden elements included.
    expect(screen.getByTestId('scan.analyzing.backdrop', { includeHiddenElements: true })).toBeTruthy();
    const image = screen.getByTestId('scan.analyzing.backdropImage', { includeHiddenElements: true });
    expect(image.props.blurRadius).toBe(BACKDROP_BLUR);
    expect(image.props.source).toEqual({ uri: 'file:///capture.jpg' });
    expect(screen.getByTestId('scan.analyzing.thumb')).toBeOnTheScreen();
    expect(screen.getByText('Reading your plate')).toBeOnTheScreen();
  });

  it('draws no backdrop when there is no capture, so the flat dark surface stays', async () => {
    const model = makeModel({ api: new GateApi() });
    model.analyze({ thumb: null, request: buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' }) });
    await render(<AnalyzingView model={model} animationsDisabled />);
    expect(screen.queryByTestId('scan.analyzing.backdrop', { includeHiddenElements: true })).toBeNull();
  });

  it('Cancel returns to capture', async () => {
    const model = makeModel({ api: new GateApi() });
    model.analyze({ thumb: null, request: buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' }) });
    await render(<AnalyzingView model={model} animationsDisabled />);
    await userEvent.press(screen.getByTestId('scan.cancel'));
    expect(model.getState().phase.kind).toBe('capture');
  });
});

describe('ReviewSheetView (scan-review-light / dark / edsafe / longtitle)', () => {
  it('renders the review header, badge, total, macros and both ingredient rows', async () => {
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    expect(screen.getByTestId('scan.review')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.badge')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.totalKcal')).toHaveTextContent('550');
    expect(screen.getByTestId('scan.macros')).toBeOnTheScreen();
    expect(screen.queryByTestId('scan.warningChip')).not.toBeOnTheScreen();
    expect(screen.getByTestId('scan.hiddenFat.1')).toBeOnTheScreen();
    expect(screen.queryByTestId('scan.hiddenFat.0')).not.toBeOnTheScreen();
    expect(screen.getByText('chicken-rice')).toBeOnTheScreen();
    expect(screen.getByText('house-dressing')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.itemKcal.0')).toHaveTextContent('464 kcal');
    expect(screen.getByTestId('scan.itemKcal.1')).toHaveTextContent('86 kcal');
    expect(screen.getByText('Save to Lunch')).toBeOnTheScreen();
  });

  it('pads the header by the window top inset, so it starts below the status bar (U-72i)', async () => {
    const insets = { top: 59, bottom: 34, left: 0, right: 0 };
    await render(
      <SafeAreaInsetsContext.Provider value={insets}>
        <ReviewSheetView model={reviewModel()} onClose={() => {}} />
      </SafeAreaInsetsContext.Provider>,
    );
    const pad = ReactNative.StyleSheet.flatten(screen.getByTestId('scan.headerPad').props.style);
    expect(pad.paddingTop).toBe(59);
  });

  it('a bare render without a safe-area provider keeps the header at 0 top padding', async () => {
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    const pad = ReactNative.StyleSheet.flatten(screen.getByTestId('scan.headerPad').props.style);
    expect(pad.paddingTop ?? 0).toBe(0);
  });

  it('renders in dark scheme with the same content', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    expect(screen.getByTestId('scan.totalKcal')).toHaveTextContent('550');
    expect(screen.getByText('chicken-rice')).toBeOnTheScreen();
  });

  it('ED-safe hides every kcal figure and shows the note while the grams stay editable', async () => {
    setEdSafeMode(true);
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    expect(screen.queryByTestId('scan.totalKcal')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('scan.macros')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('scan.itemKcal.0')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('scan.hiddenFat.1')).not.toBeOnTheScreen();
    expect(screen.getByTestId('scan.edSafeNote')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.grams.0.increment')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.grams.1')).toBeOnTheScreen();
  });

  // U-93, frame 05: the note's first line is the plate sentence, the second is the mode sentence.
  it('the ED-safe note carries the plate line first and the numbers line second, and only in ED-safe mode', async () => {
    setEdSafeMode(true);
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    const note = screen.getByTestId('scan.edSafeNote');
    expect(within(note).getByText('A balanced plate: protein, carbs and veg.')).toBeOnTheScreen();
    expect(within(note).getByText('Numbers are hidden in ED-Safe mode.')).toBeOnTheScreen();
    expect(note).toHaveProp('accessibilityLabel', 'A balanced plate: protein, carbs and veg.. Numbers are hidden in ED-Safe mode.');
  });

  it('without ED-safe mode there is no note and no plate line', async () => {
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    expect(screen.queryByTestId('scan.edSafeNote')).not.toBeOnTheScreen();
    expect(screen.queryByText('A balanced plate: protein, carbs and veg.')).not.toBeOnTheScreen();
  });

  // U-93, frame 03: the open item right-aligns its kcal in the head row; a collapsed one keeps it under the label.
  it('the expanded item right-aligns its kcal in the head row, a collapsed item keeps it under the label', async () => {
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    const open = within(screen.getByTestId('scan.itemHead.0'));
    expect(open.getByTestId('scan.itemKcal.0')).toHaveStyle({ textAlign: 'right' });
    expect(within(screen.getByTestId('scan.itemLabel.0')).queryByTestId('scan.itemKcal.0')).toBeNull();
    expect(within(screen.getByTestId('scan.itemLabel.1')).getByTestId('scan.itemKcal.1')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.itemKcal.0')).toHaveTextContent('464 kcal');
  });

  it('the right-aligned kcal follows the grams', async () => {
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    await userEvent.press(screen.getByTestId('scan.grams.0.increment'));
    expect(screen.getByTestId('scan.itemKcal.0')).toHaveTextContent('479 kcal');
  });

  // U-93, frame 04: the unresolved item wears the short "Low" pill whatever its confidence number is.
  it('the unresolved item shows the short Low pill, even when its confidence number is high', async () => {
    const response = twoItemResponse();
    response.items[0] = { ...response.items[0], unresolved: true };
    const model = makeModel({ api: new GateApi() });
    model.receive(response);
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    const card = within(screen.getByTestId('scan.item.0'));
    expect(card.getByTestId('confidence-badge:compact')).toHaveProp('accessibilityLabel', 'Confidence Low');
    expect(card.getByText('Low')).toBeOnTheScreen();
  });

  it('an item with a low confidence number wears the same short Low pill; a sure item wears none', async () => {
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    expect(within(screen.getByTestId('scan.item.1')).getByText('Low')).toBeOnTheScreen();
    expect(within(screen.getByTestId('scan.item.0')).queryByTestId('confidence-badge:compact')).toBeNull();
  });

  it('keeps a long meal title editable on one line', async () => {
    const model = reviewModel();
    const long = 'Grilled chicken rice bowl with house dressing and a very long descriptive title that overflows';
    model.setMealTitle(long);
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    expect(screen.getByTestId('scan.titleField').props.value).toBe(long);
  });

  it('testGramsStepperRecomputesKcal', async () => {
    const model = reviewModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    expect(screen.getByTestId('scan.itemKcal.0')).toHaveTextContent('464 kcal');
    for (let i = 0; i < 3; i += 1) {
      await userEvent.press(screen.getByTestId('scan.grams.0.increment'));
    }
    // 145 x 350 / 100 = 507.5 -> 508, recomputed from the current grams, never echoing the fixture.
    expect(screen.getByTestId('scan.itemKcal.0')).toHaveTextContent('508 kcal');
    expect(model.getState().result?.items[0].grams).toBe(350);
  });

  it('tapping the grams pill of another item opens its editor and collapses the first', async () => {
    await render(<ReviewSheetView model={reviewModel()} onClose={() => {}} />);
    expect(screen.queryByTestId('scan.grams.1.increment')).not.toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('scan.grams.1'));
    expect(screen.getByTestId('scan.grams.1.increment')).toBeOnTheScreen();
    expect(screen.queryByTestId('scan.grams.0.increment')).not.toBeOnTheScreen();
    expect(screen.getByTestId('scan.grams.0')).toBeOnTheScreen();
  });

  it('Save is disabled while an item is unresolved', async () => {
    const response = twoItemResponse();
    response.items[1] = { ...response.items[1], unresolved: true };
    const model = makeModel({ api: new GateApi() });
    model.receive(response);
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    expect(screen.getByTestId('scan.reviewNeeded.1')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.save')).toBeDisabled();
    expect(screen.getByText('Resolve 1 item to save')).toBeOnTheScreen();
  });

  it('Remove item drops an unresolved item, the total follows and Save opens', async () => {
    const response = twoItemResponse();
    response.items[1] = { ...response.items[1], unresolved: true };
    const model = makeModel({ api: new GateApi(), persistence: (await makeRealPersistence()).persistence });
    model.receive(response);
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    await userEvent.press(screen.getByTestId('scan.removeItem.1'));
    expect(screen.queryByTestId('scan.item.1')).not.toBeOnTheScreen();
    expect(screen.getByTestId('scan.totalKcal')).toHaveTextContent('464');
    expect(screen.getByTestId('scan.save')).toBeEnabled();
    expect(screen.getByText('Save to Lunch')).toBeOnTheScreen();
  });

  it('retake and close call back', async () => {
    const model = reviewModel();
    const onClose = jest.fn();
    await render(<ReviewSheetView model={model} onClose={onClose} />);
    await userEvent.press(screen.getByTestId('scan.close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.press(screen.getByTestId('scan.retake'));
    expect(model.getState().phase.kind).toBe('capture');
  });

  it('Report a problem records the reason and note, leaves the item as it was, and confirms', async () => {
    const model = reviewModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    await userEvent.press(screen.getByTestId('scan.fixIssue.0'));
    expect(screen.getByTestId('scan.correction.sheet')).toBeOnTheScreen();
    expect(screen.getByText("It isn't chicken-rice")).toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('scan.correction.kind.portionOff'));
    await userEvent.type(screen.getByTestId('scan.correction.note'), 'smaller bowl');
    await userEvent.press(screen.getByTestId('scan.correction.save'));
    expect(model.getState().result?.items[0].correction).toEqual({ kind: 'portionOff', note: 'smaller bowl' });
    expect(model.getState().result?.items[0].grams).toBe(320);
    expect(screen.getByTestId('scan.correction.sentTitle')).toBeOnTheScreen();
    // Frame 77: the confirmation tile is the success tint with a success check, not the accent.
    expect(screen.getByTestId('scan.correction.sentTile')).toHaveStyle({ backgroundColor: darkColors.successTint });
    await userEvent.press(screen.getByTestId('scan.correction.back'));
    expect(screen.queryByTestId('scan.correction.sheet')).not.toBeOnTheScreen();
    expect(screen.getByText('Report noted')).toBeOnTheScreen();
  });

  it('the report sheet has no photo toggle and nothing in it speaks of sending, a team or anyone reading', async () => {
    const model = reviewModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    await userEvent.press(screen.getByTestId('scan.fixIssue.0'));
    expect(screen.queryByTestId('scan.correction.includePhoto')).toBeNull();
    expect(screen.queryByText('Include the photo')).toBeNull();
    expect(screen.queryByText(/Only used to check this report/)).toBeNull();
    const words = /\b(send|sends|sent|sending|team|read|reads)\b/i;
    expect(within(screen.getByTestId('scan.correction.sheet')).queryByText(words)).toBeNull();
    await userEvent.press(screen.getByTestId('scan.correction.save'));
    expect(model.getState().result?.items[0].correction).toEqual({ kind: 'wrongFood', note: '' });
    expect(within(screen.getByTestId('scan.correction.sheet')).queryByText(words)).toBeNull();
  });

  it('the dock reads Save report and the state after the tap says the report is on this device', async () => {
    const model = reviewModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    await userEvent.press(screen.getByTestId('scan.fixIssue.0'));
    expect(screen.getByTestId('scan.correction.save')).toHaveTextContent('Save report');
    expect(screen.queryByText('Send report')).toBeNull();
    await userEvent.press(screen.getByTestId('scan.correction.save'));
    expect(screen.getByTestId('scan.correction.sentTitle')).toHaveTextContent('Report saved on this device');
    expect(screen.getByText(/nothing leaves it/i)).toBeOnTheScreen();
  });

  it("Report a problem offers the direct fix first: Shouldn't be here removes the item", async () => {
    const model = reviewModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    await userEvent.press(screen.getByTestId('scan.fixIssue.0'));
    expect(screen.queryByTestId('scan.correction.fixNow')).not.toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('scan.correction.kind.notEaten'));
    expect(screen.getByText('Fix it now: remove the item')).toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('scan.correction.fixNow'));
    expect(model.getState().result?.items.map((entry) => entry.source.label)).toEqual(['house-dressing']);
    expect(screen.queryByTestId('scan.correction.sheet')).not.toBeOnTheScreen();
  });

  it('Report a problem on another item: the item pills retarget the report and Wrong amount offers the grams editor', async () => {
    const model = reviewModel();
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    await userEvent.press(screen.getByTestId('scan.fixIssue.0'));
    await userEvent.press(screen.getByTestId('scan.correction.item.1'));
    await userEvent.press(screen.getByTestId('scan.correction.kind.portionOff'));
    await userEvent.press(screen.getByTestId('scan.correction.fixNow'));
    expect(screen.getByTestId('scan.grams.1.increment')).toBeOnTheScreen();
    expect(model.getState().result?.items[1].correction).toBeNull();
  });

  it('Save to the chosen meal runs one save and shows the saved phase', async () => {
    const real = await makeRealPersistence();
    const model = makeModel({ api: new GateApi(), persistence: real.persistence, notify: real.notify });
    model.receive(twoItemResponse());
    await render(<ReviewSheetView model={model} onClose={() => {}} />);
    await userEvent.press(screen.getByText('Dinner'));
    await userEvent.press(screen.getByTestId('scan.save'));
    await waitUntil(() => model.getState().phase.kind === 'saved');
    expect(real.save).toHaveBeenCalledTimes(1);
    expect(real.calls).toEqual(['save', 'notify']);
    expect(model.getState().mealSlot).toBe('dinner');
  });
});

describe('QuotaReachedView (scan-quota)', () => {
  const noop = () => {};

  it('shows the quota copy from the server entitlement, with the reset weekday and both actions', async () => {
    const model = await modelInPhase('402', 'quotaReached');
    await render(<QuotaReachedView model={model} onLogManually={noop} onSeePlans={noop} onClose={noop} />);
    // The golden 402 fixture carries scanLimit 3 and windowResetAt 2026-09-21 (a Monday).
    expect(screen.getByText("You've used this week's 3 free scans")).toBeOnTheScreen();
    expect(screen.getByTestId('scan.quotaBody')).toHaveTextContent(
      'Scans reset Monday. You can still log anything by search, barcode or description, for free.',
    );
    expect(screen.getByText('See plans')).toBeOnTheScreen();
    expect(screen.getByText('Log manually, free')).toBeOnTheScreen();
  });

  it('the limit and the reset day come from the entitlement, never from the client', async () => {
    const model = await quotaModel({ tier: 'free', scansUsed: 5, scanLimit: 5, windowResetAt: '2026-09-24T10:00:00Z' });
    await render(<QuotaReachedView model={model} onLogManually={noop} onSeePlans={noop} onClose={noop} />);
    expect(screen.getByText("You've used this week's 5 free scans")).toBeOnTheScreen();
    expect(screen.getByTestId('scan.quotaBody')).toHaveTextContent(/^Scans reset Thursday\./);
  });

  it('without an entitlement the sheet names no number and no day', async () => {
    const model = await quotaModel();
    await render(<QuotaReachedView model={model} onLogManually={noop} onSeePlans={noop} onClose={noop} />);
    expect(screen.getByText("You've used this week's free scans")).toBeOnTheScreen();
    expect(screen.getByTestId('scan.quotaBody')).toHaveTextContent(
      'You can still log anything by search, barcode or description, for free.',
    );
  });

  it('See plans hands off to the route (the /plans screen), without a local sheet', async () => {
    const model = await modelInPhase('402', 'quotaReached');
    const onSeePlans = jest.fn();
    await render(<QuotaReachedView model={model} onLogManually={noop} onSeePlans={onSeePlans} onClose={noop} />);
    await userEvent.press(screen.getByTestId('scan.seePlans'));
    expect(onSeePlans).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('scan.plansSheet')).toBeNull();
  });

  it('Log manually hands off to the route', async () => {
    const model = await modelInPhase('402', 'quotaReached');
    const onLogManually = jest.fn();
    await render(<QuotaReachedView model={model} onLogManually={onLogManually} onSeePlans={noop} onClose={noop} />);
    await userEvent.press(screen.getByTestId('scan.logManually'));
    expect(onLogManually).toHaveBeenCalledTimes(1);
  });

  it('the close button hands the close to the route', async () => {
    const model = await modelInPhase('402', 'quotaReached');
    const onClose = jest.fn();
    await render(<QuotaReachedView model={model} onLogManually={noop} onSeePlans={noop} onClose={onClose} />);
    await userEvent.press(screen.getByTestId('scan.quotaClose'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('ScanFlowView (scan-viewfinder, scan-404 and the phase switch)', () => {
  const flow = (model: ScanModel, initialMode: 'photo' | 'text' = 'photo') => (
    <ScanFlowView
      model={model}
      initialMode={initialMode}
      createCapture={(mode) => createFixtureCaptureService(mode === 'text' ? 'photo' : mode)}
      onClose={() => {}}
      onLogManually={() => {}}
      onSeePlans={() => {}}
    />
  );

  // U-78 (correction after the review): leaving the flow is what ends an unfinished scan's Live Activity.
  it('closing the review without saving ends the Live Activity once', async () => {
    const activity = { start: jest.fn(async () => 'activity-1'), update: jest.fn(async () => undefined), end: jest.fn(async () => undefined) };
    const api = new GateApi();
    const model = makeModel({ api, activity, timing: { activityMaxMs: 60_000 } });
    model.analyze({ thumb: null, request: buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' }) });
    await waitUntil(() => activity.start.mock.calls.length === 1);
    api.resumeAll(twoItemResponse());
    await waitUntil(() => model.getState().phase.kind === 'review' && !model.getState().isAnalyzing);
    await render(flow(model));
    expect(activity.end).not.toHaveBeenCalled();
    await act(async () => {
      screen.unmount();
    });
    await waitUntil(() => activity.end.mock.calls.length === 1);
    expect(activity.end).toHaveBeenCalledWith('activity-1');
    await model.dispose();
    expect(activity.end).toHaveBeenCalledTimes(1);
  });

  it('capture shows the viewfinder with the fixture feed', async () => {
    await render(flow(makeModel({ api: new GateApi() })));
    expect(await screen.findByTestId('scan.fixtureFeed', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByTestId('scan.shutter')).toBeOnTheScreen();
  });

  it('the viewfinder offers the four mode chips, a close button and no zoom readout', async () => {
    await render(flow(makeModel({ api: new GateApi() })));
    for (const value of ['photo', 'barcode', 'label', 'text']) {
      expect(screen.getByTestId(`scan.modePill.${value}`)).toBeOnTheScreen();
    }
    expect(screen.getByTestId('scan.close')).toBeOnTheScreen();
    expect(screen.queryByTestId('scan.zoom')).not.toBeOnTheScreen();
  });

  // U-93, frame 01: the flash button of the top bar; the camera seam turns the torch on the back camera only.
  it('the viewfinder has a flash button that toggles between off and on', async () => {
    await render(flow(makeModel({ api: new GateApi() })));
    const flash = screen.getByTestId('scan.flash');
    expect(flash).toHaveProp('accessibilityLabel', 'Flash');
    expect(flash).toHaveAccessibilityValue({ text: 'Off' });
    await userEvent.press(flash);
    expect(screen.getByTestId('scan.flash')).toHaveAccessibilityValue({ text: 'On' });
    await userEvent.press(screen.getByTestId('scan.flash'));
    expect(screen.getByTestId('scan.flash')).toHaveAccessibilityValue({ text: 'Off' });
  });

  it('the flash button is disabled on the front camera and the flash goes off with it', async () => {
    await render(flow(makeModel({ api: new GateApi() })));
    await userEvent.press(screen.getByTestId('scan.flash'));
    await userEvent.press(screen.getByTestId('scan.flip'));
    expect(screen.getByTestId('scan.flash')).toBeDisabled();
    expect(screen.getByTestId('scan.flash')).toHaveAccessibilityValue({ text: 'Off' });
  });

  // U-108: the pill draws only from a ready free read; while the store is unknown nothing is drawn.
  it('the viewfinder draws no quota pill while the entitlement read is unknown', async () => {
    await render(flow(makeModel({ api: new GateApi() })));
    expect(screen.queryByTestId('scan.quotaPill')).not.toBeOnTheScreen();
  });

  it('the Describe chip opens the describe sheet and its close button returns to the camera', async () => {
    await render(flow(makeModel({ api: new GateApi() })));
    await userEvent.press(screen.getByTestId('scan.modePill.text'));
    expect(screen.getByTestId('scan.describeTitle')).toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('scan.describe.close'));
    expect(await screen.findByTestId('scan.shutter')).toBeOnTheScreen();
  });

  it('text mode shows the describe sheet instead of the viewfinder', async () => {
    await render(flow(makeModel({ api: new GateApi() }), 'text'));
    expect(screen.getByTestId('scan.describeTitle')).toBeOnTheScreen();
    expect(screen.queryByTestId('scan.fixtureFeed')).not.toBeOnTheScreen();
  });

  it('a 404 barcode failure shows the inline error card with its two actions', async () => {
    const model = makeModel({ api: new FixtureScanApi('404') });
    model.analyze({ thumb: null, request: buildScanRequest({ kind: 'barcode', barcode: '4006381333931' }) });
    await waitUntil(() => model.getState().phase.kind === 'failed');
    await render(flow(model));
    expect(screen.getByTestId('scan.errorCard')).toBeOnTheScreen();
    expect(screen.getByText('Try again')).toBeOnTheScreen();
    expect(screen.getByText('Search manually')).toBeOnTheScreen();
  });

  it('a 422 failure shows the analysis-failure error card', async () => {
    const model = await modelInPhase('422', 'failed');
    await render(flow(model));
    expect(screen.getByTestId('scan.errorCard')).toBeOnTheScreen();
  });

  it.each([
    [
      { kind: 'envelope', status: 502, code: 'UPSTREAM_ERROR' },
      "CoachCal didn't get an answer",
      "Our food service didn't respond just now. Try again, or add the food manually.",
    ],
    [
      { kind: 'network', message: 'no answer within 30000 ms', timedOut: true },
      'That took too long',
      "The scan didn't finish in time. Try again, or add the food manually.",
    ],
    [
      { kind: 'network', message: 'Network request failed' },
      'No connection',
      "The scan didn't reach CoachCal. Check your connection and try again.",
    ],
  ])('a %s failure shows its own card copy and never blames the photo', async (failure, heading, message) => {
    const model = makeModel({
      api: {
        analyzeFood: async () => {
          throw { name: 'ScanApiError', isQuotaReached: false, isBarcodeNotFound: false, isSchemaError: false, ...failure };
        },
      },
    });
    model.analyze({ thumb: null, request: buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' }) });
    await waitUntil(() => model.getState().phase.kind === 'failed');
    await render(flow(model));
    expect(screen.getByTestId('scan.errorCard')).toBeOnTheScreen();
    expect(screen.getByText(heading)).toBeOnTheScreen();
    expect(screen.getByText(message)).toBeOnTheScreen();
    expect(screen.queryByText("We couldn't analyze that photo")).not.toBeOnTheScreen();
    expect(screen.getByText('Try again')).toBeOnTheScreen();
    expect(screen.getByText('Search manually')).toBeOnTheScreen();
  });

  it('switches to analyzing, review, and saved as the phase moves', async () => {
    const api = new GateApi();
    const real = await makeRealPersistence();
    const model = makeModel({ api, persistence: real.persistence, notify: real.notify });
    await render(flow(model));
    await act(async () => {
      model.analyze({ thumb: null, request: buildScanRequest({ kind: 'photo', imageBase64: 'bW9jaw==' }) });
    });
    expect(screen.getByTestId('scan.analyzing')).toBeOnTheScreen();
    await act(async () => {
      api.resumeAll(twoItemResponse());
      await waitUntil(() => model.getState().phase.kind === 'review');
    });
    expect(screen.getByTestId('scan.review')).toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('scan.save'));
    await waitUntil(() => model.getState().phase.kind === 'saved');
    expect(screen.getByTestId('scan.savedToast')).toBeOnTheScreen();
  });
});

describe('DescribeMealSheet (s-describe-light / dark / estimating)', () => {
  it('Estimate is disabled until the text has non-space characters', async () => {
    const model = makeModel({ api: new GateApi() });
    await render(<DescribeMealSheet model={model} />);
    expect(screen.getByTestId('scan.describeSubmit')).toBeDisabled();
    expect(screen.getByText('Estimate')).toBeOnTheScreen();
    await userEvent.type(screen.getByTestId('scan.describeField'), '   ');
    expect(screen.getByTestId('scan.describeSubmit')).toBeDisabled();
    await userEvent.type(screen.getByTestId('scan.describeField'), 'two eggs');
    expect(screen.getByTestId('scan.describeSubmit')).toBeEnabled();
  });

  it('shows the helper line and the length over 500, and nothing about free scans', async () => {
    const model = makeModel({ api: new GateApi() });
    model.setDescribeText('two eggs');
    await render(<DescribeMealSheet model={model} />);
    expect(screen.getByText('Amounts help: “1 cup”, “a palm-sized piece”.')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.describe.counter')).toHaveTextContent('8/500');
    expect(screen.getByTestId('scan.describe.meal')).toHaveTextContent('Lunch');
    expect(screen.queryByText(/free scans/)).not.toBeOnTheScreen();
  });

  // U-93, frames 72-73: three suggestion chips that only add a prompt to the description.
  it('shows the three suggestion chips under the helper line', async () => {
    await render(<DescribeMealSheet model={makeModel({ api: new GateApi() })} />);
    expect(screen.getByText('+ Amount')).toBeOnTheScreen();
    expect(screen.getByText('+ How it was cooked')).toBeOnTheScreen();
    expect(screen.getByText('+ Brand')).toBeOnTheScreen();
  });

  it('a chip appends its prompt to the description after a comma, and to an empty field without one', async () => {
    const model = makeModel({ api: new GateApi() });
    await render(<DescribeMealSheet model={model} />);
    await userEvent.press(screen.getByTestId('scan.describe.chip.amount'));
    expect(model.getState().describeText).toBe('amount: ');
    await act(async () => {
      model.setDescribeText('two eggs on toast  ');
    });
    await userEvent.press(screen.getByTestId('scan.describe.chip.cooked'));
    expect(model.getState().describeText).toBe('two eggs on toast, how it was cooked: ');
    await userEvent.press(screen.getByTestId('scan.describe.chip.brand'));
    expect(model.getState().describeText).toBe('two eggs on toast, how it was cooked:, brand: ');
    expect(screen.getByTestId('scan.describeField').props.value).toBe('two eggs on toast, how it was cooked:, brand: ');
  });

  it('a chip inserts its prompt at the caret and puts the caret after it (U-95)', async () => {
    const model = makeModel({ api: new GateApi() });
    await render(<DescribeMealSheet model={model} />);
    const field = screen.getByTestId('scan.describeField');
    await fireEvent.changeText(field, 'two eggs on toast');
    await fireEvent(field, 'selectionChange', { nativeEvent: { selection: { start: 8, end: 8 } } });
    await userEvent.press(screen.getByTestId('scan.describe.chip.brand'));
    expect(model.getState().describeText).toBe('two eggs, brand:  on toast');
    expect(screen.getByTestId('scan.describeField').props.selection).toEqual({ start: 'two eggs, brand: '.length, end: 'two eggs, brand: '.length });
  });

  it('insertDescribePrompt: empty field, caret at the end, caret past the end and the limit', () => {
    expect(insertDescribePrompt('', 'amount: ', 0)).toEqual({ text: 'amount: ', caret: 8 });
    expect(insertDescribePrompt('two eggs', 'brand: ', 8)).toEqual({ text: 'two eggs, brand: ', caret: 17 });
    expect(insertDescribePrompt('two eggs', 'brand: ', 99)).toEqual({ text: 'two eggs, brand: ', caret: 17 });
    const long = insertDescribePrompt('a'.repeat(495), 'brand: ', 495);
    expect(long.text).toHaveLength(500);
    expect(long.caret).toBe(500);
  });

  it('a chip never takes the description past 500 characters', async () => {
    const model = makeModel({ api: new GateApi() });
    model.setDescribeText('a'.repeat(495));
    await render(<DescribeMealSheet model={model} />);
    await userEvent.press(screen.getByTestId('scan.describe.chip.brand'));
    expect(model.getState().describeText).toHaveLength(500);
    expect(screen.getByTestId('scan.describe.counter')).toHaveTextContent('500/500');
  });

  it('the chips are disabled while the description is being estimated', async () => {
    const model = makeModel({ api: new GateApi() });
    model.setDescribeText('two eggs');
    model.analyzeDescription('two eggs');
    await render(<DescribeMealSheet model={model} />);
    expect(screen.getByTestId('scan.describe.chip.amount')).toBeDisabled();
    await userEvent.press(screen.getByTestId('scan.describe.chip.amount'));
    expect(model.getState().describeText).toBe('two eggs');
  });

  it('submits the trimmed description as a text scan', async () => {
    const api = new GateApi();
    const model = makeModel({ api });
    model.setDescribeText('  two eggs on toast  ');
    await render(<DescribeMealSheet model={model} />);
    await userEvent.press(screen.getByTestId('scan.describeSubmit'));
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]).toMatchObject({ kind: 'text', textDescription: 'two eggs on toast' });
  });

  it('while estimating the field is read-only, the dock says Estimating and Cancel keeps the text', async () => {
    const model = makeModel({ api: new GateApi() });
    model.setDescribeText('two eggs on toast');
    model.analyzeDescription('two eggs on toast');
    await render(<DescribeMealSheet model={model} />);
    expect(screen.getByTestId('scan.describe.estimating')).toBeOnTheScreen();
    expect(screen.getByText('Estimating...')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.describeSubmit')).toBeDisabled();
    expect(screen.getByTestId('scan.describeField').props.editable).toBe(false);
    await userEvent.press(screen.getByTestId('scan.cancel'));
    expect(model.getState().phase.kind).toBe('capture');
    expect(model.getState().describeText).toBe('two eggs on toast');
  });

  it('the estimating row answers a long wait with a new line at 10 s and at 20 s, like the Analyzing screen', async () => {
    const model = makeModel({ api: new GateApi() });
    model.setDescribeText('two eggs on toast');
    model.analyzeDescription('two eggs on toast');
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    try {
      await render(<DescribeMealSheet model={model} />);
      expect(screen.getByText('Usually under 10 seconds')).toBeOnTheScreen();
      await act(async () => {
        jest.advanceTimersByTime(ANALYZING_SLOW_AFTER_MS - 1);
      });
      expect(screen.getByText('Usually under 10 seconds')).toBeOnTheScreen();
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(screen.getByText('Still working. Some meals take a little longer.')).toBeOnTheScreen();
      await act(async () => {
        jest.advanceTimersByTime(ANALYZING_VERY_SLOW_AFTER_MS - ANALYZING_SLOW_AFTER_MS);
      });
      expect(screen.getByText('Taking longer than usual.')).toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });

  it('the estimating line counts from the start of the wait, not from the opening of the sheet', async () => {
    const model = makeModel({ api: new GateApi() });
    model.setDescribeText('two eggs on toast');
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    try {
      await render(<DescribeMealSheet model={model} />);
      await act(async () => {
        jest.advanceTimersByTime(ANALYZING_VERY_SLOW_AFTER_MS + 1);
      });
      await act(async () => {
        model.analyzeDescription('two eggs on toast');
      });
      expect(screen.getByText('Usually under 10 seconds')).toBeOnTheScreen();
    } finally {
      jest.useRealTimers();
    }
  });

  it('a failure overlays the error card and Back to description returns to capture', async () => {
    const model = await modelInPhase('422', 'failed');
    await render(<DescribeMealSheet model={model} />);
    expect(screen.getByTestId('scan.errorCard')).toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('scan.describe.back'));
    expect(model.getState().phase.kind).toBe('capture');
  });

  it('Search manually on the error card calls the route escape, and there is no search icon in the header', async () => {
    const onSearchManually = jest.fn();
    const model = await modelInPhase('422', 'failed');
    await render(<DescribeMealSheet model={model} onSearchManually={onSearchManually} />);
    expect(screen.queryByTestId('scan.describe.search')).not.toBeOnTheScreen();
    await userEvent.press(screen.getByTestId('scan.searchManually'));
    expect(onSearchManually).toHaveBeenCalledTimes(1);
  });
});

describe('ScanSavedView', () => {
  async function savedModel(): Promise<{ model: ScanModel; calls: string[] }> {
    const real = await makeRealPersistence();
    const model = makeModel({ api: new GateApi(), persistence: real.persistence, notify: real.notify });
    model.receive(twoItemResponse());
    await model.save();
    return { model, calls: real.calls };
  }

  it('shows the saved screen with the dish and kcal, the today card, Undo and both actions', async () => {
    const { model } = await savedModel();
    await render(<ScanSavedView model={model} onViewDiary={() => {}} onAddMore={() => {}} />);
    expect(screen.getByText('Saved to Lunch')).toBeOnTheScreen();
    expect(screen.getByText(`${model.getState().mealTitle} · ${model.getState().savedKcal} kcal`)).toBeOnTheScreen();
    expect(screen.getByText('Today so far')).toBeOnTheScreen();
    expect(screen.getByTestId('scan.todayKcal')).toBeOnTheScreen();
    expect(screen.getByTestId('toast:undo')).toBeOnTheScreen();
    expect(screen.getByText('View diary')).toBeOnTheScreen();
    expect(screen.getByText('Scan another')).toBeOnTheScreen();
  });

  it('Undo tombstones the entries and notifies again, and a second press does nothing more', async () => {
    const { model, calls } = await savedModel();
    await render(<ScanSavedView model={model} onViewDiary={() => {}} onAddMore={() => {}} />);
    await userEvent.press(screen.getByTestId('toast:undo'));
    await userEvent.press(screen.getByTestId('toast:undo'));
    await waitUntil(() => model.getState().phase.kind === 'review');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).toEqual(['save', 'notify', 'notify']);
  });

  it('View diary and Add more call back; Add more starts a new scan', async () => {
    const { model } = await savedModel();
    const onViewDiary = jest.fn();
    await render(<ScanSavedView model={model} onViewDiary={onViewDiary} onAddMore={() => model.startNewScan()} />);
    await userEvent.press(screen.getByTestId('scan.viewDiary'));
    expect(onViewDiary).toHaveBeenCalledTimes(1);
    await userEvent.press(screen.getByTestId('scan.addMore'));
    expect(model.getState().phase.kind).toBe('capture');
  });

  it('ED-safe shows the dish without kcal and drops the today card', async () => {
    setEdSafeMode(true);
    const { model } = await savedModel();
    await render(<ScanSavedView model={model} onViewDiary={() => {}} onAddMore={() => {}} />);
    expect(screen.getByText('Saved to Lunch')).toBeOnTheScreen();
    expect(screen.getByText(model.getState().mealTitle)).toBeOnTheScreen();
    expect(screen.queryByText(/kcal/)).not.toBeOnTheScreen();
    expect(screen.queryByTestId('scan.todaySoFar')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('scan.todayKcal')).not.toBeOnTheScreen();
  });
});

// U-108 (frames 01 and 72): the free-scan figures the screens draw come from the entitlement read
// alone; the only client figure is remaining = scanLimit - scansUsed. The scenarios are the fixture
// table's; a signed-out session is the store's unknown, and a failed read is the error scenario.
describe('the entitlement figures of the scan screens (frames 01 and 72)', () => {
  type ReadyScenario = 'free' | 'free-low' | 'free-exhausted' | 'premium';

  const flow = (model: ScanModel, initialMode: 'photo' | 'text' = 'photo') => (
    <ScanFlowView
      model={model}
      initialMode={initialMode}
      createCapture={(mode) => createFixtureCaptureService(mode === 'text' ? 'photo' : mode)}
      onClose={() => {}}
      onLogManually={() => {}}
      onSeePlans={() => {}}
    />
  );

  async function ready(scenario: ReadyScenario): Promise<void> {
    configureEntitlementStore({ api: new FixtureEntitlementApi(scenario), session: () => ({ id: 'user-1' }) });
    await refreshEntitlement();
  }

  // A failed read: the fixture error scenario answers with a typed EntitlementError.
  async function failed(): Promise<void> {
    configureEntitlementStore({ api: new FixtureEntitlementApi('error'), session: () => ({ id: 'user-1' }) });
    await refreshEntitlement();
  }

  describe('the viewfinder pill (frame 01, SC-02)', () => {
    it.each([
      ['free', '2 of 3 free scans left this week'],
      ['free-low', '1 of 3 free scans left this week'],
      ['free-exhausted', '0 of 3 free scans left this week'],
    ])('the %s scenario reads "%s" — remaining is scanLimit minus scansUsed', async (scenario, copy) => {
      await ready(scenario as ReadyScenario);
      await render(flow(makeModel({ api: new GateApi() })));
      expect(screen.getByTestId('scan.quotaPill')).toHaveProp('accessibilityLabel', copy);
      expect(screen.getByText(copy)).toBeOnTheScreen();
    });

    it('the premium scenario draws no pill', async () => {
      await ready('premium');
      await render(flow(makeModel({ api: new GateApi() })));
      expect(screen.queryByTestId('scan.quotaPill')).not.toBeOnTheScreen();
    });

    it('a failed read draws no pill', async () => {
      await failed();
      await render(flow(makeModel({ api: new GateApi() })));
      expect(screen.queryByTestId('scan.quotaPill')).not.toBeOnTheScreen();
    });

    it('a signed-out session (the unknown store) draws no pill', async () => {
      configureEntitlementStore({ api: new FixtureEntitlementApi('free'), session: () => null });
      await render(flow(makeModel({ api: new GateApi() })));
      expect(screen.queryByTestId('scan.quotaPill')).not.toBeOnTheScreen();
    });
  });

  describe('the Describe dock line (frame 72, SC-05)', () => {
    it('the free scenario reads the frame sentence with the meal name and the remaining count', async () => {
      await ready('free');
      await render(flow(makeModel({ api: new GateApi(), mealSlot: 'breakfast' }), 'text'));
      expect(screen.getByTestId('scan.quotaLine')).toBeOnTheScreen();
      expect(screen.getByText('Breakfast · uses 1 of your 2 free scans left this week')).toBeOnTheScreen();
    });

    it.each([
      ['free-low', 'Lunch · uses 1 of your 1 free scans left this week'],
      ['free-exhausted', 'Lunch · uses 1 of your 0 free scans left this week'],
    ])('the %s scenario reads "%s"', async (scenario, copy) => {
      await ready(scenario as ReadyScenario);
      await render(flow(makeModel({ api: new GateApi() }), 'text'));
      expect(screen.getByText(copy)).toBeOnTheScreen();
    });

    it('the premium scenario draws no line', async () => {
      await ready('premium');
      await render(flow(makeModel({ api: new GateApi() }), 'text'));
      expect(screen.queryByTestId('scan.quotaLine')).not.toBeOnTheScreen();
    });

    it('a failed read draws no line', async () => {
      await failed();
      await render(flow(makeModel({ api: new GateApi() }), 'text'));
      expect(screen.queryByTestId('scan.quotaLine')).not.toBeOnTheScreen();
    });

    it('a signed-out session draws no line', async () => {
      configureEntitlementStore({ api: new FixtureEntitlementApi('free'), session: () => null });
      await render(flow(makeModel({ api: new GateApi() }), 'text'));
      expect(screen.queryByTestId('scan.quotaLine')).not.toBeOnTheScreen();
    });
  });
});
