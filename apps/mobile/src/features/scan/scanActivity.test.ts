import { activityFailureReason, createScanActivity, noopScanActivity, type NativeActivity, type NativeActivityFactory } from './scanActivity';
import type { ScanActivityContent } from './scanTypes';

const NOW = 1_760_000_000_000;
const EIGHT_HOURS = 8 * 60 * 60 * 1000;

const content = (patch: Partial<ScanActivityContent> = {}): ScanActivityContent => ({
  caloriesRemaining: 900,
  isEdSafe: false,
  stage: 'processing',
  thumb: null,
  title: null,
  kcal: null,
  confidence: null,
  itemCount: null,
  failureReason: null,
  ...patch,
});

function nativeInstance(id: string): NativeActivity & { update: jest.Mock; end: jest.Mock } {
  return { getId: () => id, update: jest.fn(async () => undefined), end: jest.fn(async () => undefined) };
}

function setup(over: { instances?: NativeActivity[]; copyThumb?: jest.Mock; startThrows?: boolean } = {}) {
  const started = nativeInstance('act-1');
  const factory = {
    start: jest.fn(() => {
      if (over.startThrows) throw new Error('Live Activities are disabled');
      return started;
    }),
    getInstances: jest.fn(() => over.instances ?? []),
  } satisfies NativeActivityFactory;
  const files = {
    copyIn: over.copyThumb ?? jest.fn((_source: string, name: string) => `file:///group/ExpoWidgets/${name}`),
    remove: jest.fn(),
  };
  const port = createScanActivity({ factory: () => factory, files, now: () => NOW, maxMs: EIGHT_HOURS, url: 'coachcal://scan' });
  return { port, factory, started, files };
}

describe('the real scan activity port', () => {
  it('starts with the processing content, the deep link and a stale date eight hours away', async () => {
    const { port, factory } = setup();
    const id = await port.start({ mealSlot: 'dinner' }, content({ isEdSafe: true }));
    expect(id).toBe('act-1');
    const [props, url, staleDate] = factory.start.mock.calls[0] as unknown as [Record<string, unknown>, string, Date];
    expect(props).toEqual(expect.objectContaining({ stage: 'processing', isEdSafe: true, caloriesRemaining: 900, mealSlot: 'dinner', thumbUri: null }));
    expect(props).not.toHaveProperty('thumb');
    expect(url).toBe('coachcal://scan');
    expect(staleDate.getTime()).toBe(NOW + EIGHT_HOURS);
  });

  it('copies a captured still into the App Group and hands the widget its file URI', async () => {
    const { port, factory, files } = setup();
    await port.start({ mealSlot: 'lunch' }, content({ thumb: { uri: 'file:///cache/shot.jpg' } }));
    expect(files.copyIn).toHaveBeenCalledWith('file:///cache/shot.jpg', expect.stringMatching(/^scan-thumb-.*\.jpg$/));
    expect((factory.start.mock.calls[0] as unknown[])[0]).toEqual(expect.objectContaining({ thumbUri: expect.stringMatching(/^file:\/\/\/group\/ExpoWidgets\/scan-thumb-/) }));
  });

  it('draws no thumb for a bundled fixture image or when the copy fails', async () => {
    const bundled = setup();
    await bundled.port.start({ mealSlot: 'lunch' }, content({ thumb: 7 }));
    expect(bundled.files.copyIn).not.toHaveBeenCalled();
    expect((bundled.factory.start.mock.calls[0] as unknown[])[0]).toEqual(expect.objectContaining({ thumbUri: null }));

    const failing = setup({ copyThumb: jest.fn(() => { throw new Error('disk full'); }) });
    await expect(failing.port.start({ mealSlot: 'lunch' }, content({ thumb: { uri: 'file:///x.jpg' } }))).resolves.toBe('act-1');
    expect((failing.factory.start.mock.calls[0] as unknown[])[0]).toEqual(expect.objectContaining({ thumbUri: null }));
  });

  it('sweeps an activity left over by a killed app before it starts a new one', async () => {
    const stale = nativeInstance('old-1');
    const { port, factory } = setup({ instances: [stale] });
    await port.start({ mealSlot: 'lunch' }, content());
    expect(stale.end).toHaveBeenCalledWith('immediate');
    expect(stale.end.mock.invocationCallOrder[0]).toBeLessThan(factory.start.mock.invocationCallOrder[0]);
  });

  it('updates the same instance, keeps the thumb and refreshes the stale date', async () => {
    const { port, started } = setup();
    const id = await port.start({ mealSlot: 'lunch' }, content({ thumb: { uri: 'file:///cache/shot.jpg' } }));
    await port.update(id as string, content({ stage: 'ready', thumb: { uri: 'file:///cache/shot.jpg' }, title: 'Chicken rice', kcal: 624, confidence: 'high', itemCount: 3 }));
    const [props, staleDate] = started.update.mock.calls[0] as [Record<string, unknown>, Date];
    expect(props).toEqual(expect.objectContaining({ stage: 'ready', title: 'Chicken rice', kcal: 624, confidence: 'high', itemCount: 3, thumbUri: expect.stringContaining('scan-thumb-') }));
    expect(staleDate).toBeInstanceOf(Date);
  });

  it('ends at once, removes the copied still and forgets the instance', async () => {
    const { port, started, files } = setup();
    const id = (await port.start({ mealSlot: 'lunch' }, content({ thumb: { uri: 'file:///cache/shot.jpg' } }))) as string;
    await port.end(id);
    expect(started.end).toHaveBeenCalledWith('immediate');
    expect(files.remove).toHaveBeenCalledWith(expect.stringMatching(/^scan-thumb-/));
    await port.end(id);
    expect(started.end).toHaveBeenCalledTimes(1);
  });

  it('ends an instance it did not start itself (after an app restart) by its id', async () => {
    const orphan = nativeInstance('orphan-9');
    const { port } = setup({ instances: [orphan] });
    await port.end('orphan-9');
    expect(orphan.end).toHaveBeenCalledWith('immediate');
  });

  it('answers null when the system refuses and never throws', async () => {
    const { port } = setup({ startThrows: true });
    await expect(port.start({ mealSlot: 'lunch' }, content())).resolves.toBeNull();
    await expect(port.update('nope', content())).resolves.toBeUndefined();
    await expect(port.end('nope')).resolves.toBeUndefined();
  });

  it('answers null when the native module is missing (a build without the widget extension)', async () => {
    const port = createScanActivity({ factory: () => null, files: { copyIn: jest.fn(), remove: jest.fn() }, now: () => NOW, maxMs: EIGHT_HOURS, url: 'coachcal://scan' });
    await expect(port.start({ mealSlot: 'lunch' }, content())).resolves.toBeNull();
  });
});

describe('activity copy and the no-op port', () => {
  it('names a reason for each failure, without a kilocalorie figure', () => {
    expect(activityFailureReason('analysisFailure')).toBe('Retake it or describe it.');
    expect(activityFailureReason('barcodeNotFound')).toBe('No match for that barcode. Search for the food instead.');
  });

  it('the no-op port refuses to start', async () => {
    await expect(noopScanActivity.start({ mealSlot: 'lunch' }, content())).resolves.toBeNull();
  });
});
