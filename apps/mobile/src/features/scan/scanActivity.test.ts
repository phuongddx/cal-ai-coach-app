import { ACTIVITY_THUMB_WIDTH, activityFailureReason, createScanActivity, noopScanActivity, type NativeActivity, type NativeActivityFactory } from './scanActivity';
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

type SetupOver = {
  instances?: NativeActivity[] | (() => NativeActivity[]);
  /** The instances `factory.start` hands out, in order; the default is one `act-1`. */
  startQueue?: NativeActivity[];
  writeThumb?: jest.Mock;
  startThrows?: boolean;
  /** Names the App Group folder already holds. */
  folder?: string[];
  now?: () => number;
};

function setup(over: SetupOver = {}) {
  const queue = [...(over.startQueue ?? [nativeInstance('act-1')])];
  const started = queue[0] as NativeActivity & { update: jest.Mock; end: jest.Mock };
  const factory = {
    start: jest.fn(() => {
      if (over.startThrows) throw new Error('Live Activities are disabled');
      return queue.shift() as NativeActivity;
    }),
    getInstances: jest.fn(() => (typeof over.instances === 'function' ? over.instances() : (over.instances ?? []))),
  } satisfies NativeActivityFactory;
  const folder = new Set(over.folder ?? []);
  const files = {
    writeThumb:
      over.writeThumb ??
      jest.fn(async (_source: string, name: string) => {
        folder.add(name);
        return `file:///group/ExpoWidgets/${name}`;
      }),
    list: jest.fn(() => [...folder]),
    remove: jest.fn((name: string) => {
      folder.delete(name);
    }),
  };
  const port = createScanActivity({ factory: () => factory, files, now: over.now ?? (() => NOW), maxMs: EIGHT_HOURS, url: 'coachcal://scan' });
  return { port, factory, started, files, folder };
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

  it('writes a small copy of the captured still into the App Group and hands the widget its file URI', async () => {
    const { port, factory, files } = setup();
    await port.start({ mealSlot: 'lunch' }, content({ thumb: { uri: 'file:///cache/shot.jpg' } }));
    expect(files.writeThumb).toHaveBeenCalledWith('file:///cache/shot.jpg', expect.stringMatching(/^scan-thumb-.*\.jpg$/));
    expect((factory.start.mock.calls[0] as unknown[])[0]).toEqual(expect.objectContaining({ thumbUri: expect.stringMatching(/^file:\/\/\/group\/ExpoWidgets\/scan-thumb-/) }));
  });

  it('draws no thumb for a bundled fixture image or when the copy fails', async () => {
    const bundled = setup();
    await bundled.port.start({ mealSlot: 'lunch' }, content({ thumb: 7 }));
    expect(bundled.files.writeThumb).not.toHaveBeenCalled();
    expect((bundled.factory.start.mock.calls[0] as unknown[])[0]).toEqual(expect.objectContaining({ thumbUri: null }));

    const failing = setup({ writeThumb: jest.fn(async () => { throw new Error('disk full'); }) });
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
    const port = createScanActivity({ factory: () => null, files: { writeThumb: jest.fn(), list: jest.fn(() => []), remove: jest.fn() }, now: () => NOW, maxMs: EIGHT_HOURS, url: 'coachcal://scan' });
    await expect(port.start({ mealSlot: 'lunch' }, content())).resolves.toBeNull();
  });
});

describe('the thumb copy in the App Group', () => {
  const ENDED_AT = NOW - EIGHT_HOURS - 1;

  it('removes the copy again when the system refuses the start', async () => {
    const { port, files, folder } = setup({ startThrows: true });
    await expect(port.start({ mealSlot: 'lunch' }, content({ thumb: { uri: 'file:///cache/shot.jpg' } }))).resolves.toBeNull();
    expect(files.writeThumb).toHaveBeenCalledTimes(1);
    expect(files.remove).toHaveBeenCalledWith(expect.stringMatching(/^scan-thumb-/));
    expect([...folder]).toEqual([]);
  });

  it('a sweep at the next start removes the copy of the instance it ends', async () => {
    const first = nativeInstance('act-1');
    const second = nativeInstance('act-2');
    const live: NativeActivity[] = [];
    const { port, folder, factory } = setup({ startQueue: [first, second], instances: () => live });
    await port.start({ mealSlot: 'lunch' }, content({ thumb: { uri: 'file:///cache/one.jpg' } }));
    live.push(first);
    expect(folder.size).toBe(1);
    await port.start({ mealSlot: 'lunch' }, content());
    expect(first.end).toHaveBeenCalledWith('immediate');
    expect([...folder]).toEqual([]);
    expect(factory.start).toHaveBeenCalledTimes(2);
  });

  it('removes a copy older than eight hours at the first start, and keeps a younger one and files that are not its own', async () => {
    const old = `scan-thumb-${ENDED_AT}-1.jpg`;
    const young = `scan-thumb-${NOW - 1000}-2.jpg`;
    const { port, folder } = setup({ folder: [old, young, 'widget-state.json', 'scan-thumb-notanumber.jpg'] });
    await port.start({ mealSlot: 'lunch' }, content());
    expect(folder.has(old)).toBe(false);
    expect(folder.has(young)).toBe(true);
    expect(folder.has('widget-state.json')).toBe(true);
    expect(folder.has('scan-thumb-notanumber.jpg')).toBe(true);
  });

  it('the app-start sweep ends an activity a killed app left and drops an old copy, but never ends the scan this process runs', async () => {
    const leftover = nativeInstance('left-1');
    const mine = nativeInstance('act-1');
    const old = `scan-thumb-${ENDED_AT}-9.jpg`;
    const live: NativeActivity[] = [leftover];
    const { port, folder } = setup({ startQueue: [mine], instances: () => live, folder: [old] });
    await port.sweep();
    expect(leftover.end).toHaveBeenCalledWith('immediate');
    expect(folder.has(old)).toBe(false);

    live.length = 0;
    await port.start({ mealSlot: 'lunch' }, content({ thumb: { uri: 'file:///cache/m.jpg' } }));
    live.push(mine);
    await port.sweep();
    expect(mine.end).not.toHaveBeenCalled();
    expect(folder.size).toBe(1);
  });

  it('a sweep never throws, with the module missing or an instance that cannot end', async () => {
    const stuck = nativeInstance('stuck');
    stuck.end.mockRejectedValue(new Error('gone'));
    const { port } = setup({ instances: [stuck] });
    await expect(port.sweep()).resolves.toBeUndefined();
    const none = createScanActivity({ factory: () => null, files: { writeThumb: jest.fn(), list: jest.fn(() => []), remove: jest.fn() }, now: () => NOW, maxMs: EIGHT_HOURS, url: 'x' });
    await expect(none.sweep()).resolves.toBeUndefined();
  });
});

describe('activity copy and the no-op port', () => {
  it('names a reason for each failure, without a kilocalorie figure', () => {
    expect(activityFailureReason('analysisFailure')).toBe('Retake it or describe it.');
    expect(activityFailureReason('barcodeNotFound')).toBe('No match for that barcode. Search for the food instead.');
    // A service failure is not the photo's fault, so its lines never ask for a retake.
    expect(activityFailureReason('serviceUnavailable')).toBe("Our food service didn't respond. Try again.");
    expect(activityFailureReason('requestTimedOut')).toBe('The scan didn\'t finish in time. Try again.');
    expect(activityFailureReason('connectionLost')).toBe('Check your connection and try again.');
  });

  it('the no-op port refuses to start', async () => {
    await expect(noopScanActivity.start({ mealSlot: 'lunch' }, content())).resolves.toBeNull();
  });
});

describe('the real folder seam', () => {
  const written: { from: string; to: string }[] = [];
  const deleted: string[] = [];
  const manipulate = jest.fn(async (uri: string) => ({ uri: `${uri}#manipulated`, width: 168, height: 126 }));

  beforeEach(() => {
    written.length = 0;
    deleted.length = 0;
    jest.resetModules();
    jest.doMock('expo-widgets', () => ({ widgetsDirectory: 'file:///group/ExpoWidgets/' }), { virtual: true });
    jest.doMock('expo-image-manipulator', () => ({
      SaveFormat: { JPEG: 'jpeg' },
      manipulateAsync: manipulate,
    }));
    jest.doMock('expo-file-system', () => {
      class File {
        uri: string;
        exists = true;
        constructor(uri: string) {
          this.uri = uri;
        }
        copy(target: { uri: string }) {
          written.push({ from: this.uri, to: target.uri });
        }
        delete() {
          deleted.push(this.uri);
        }
      }
      class Directory {
        list() {
          return [{ name: 'scan-thumb-1-1.jpg' }, { name: 'other.json' }];
        }
      }
      return { File, Directory };
    });
  });

  afterEach(() => {
    jest.dontMock('expo-widgets');
    jest.dontMock('expo-file-system');
    jest.dontMock('expo-image-manipulator');
  });

  it('shrinks the source to 168 px before it copies, and copies the shrunk file, not the source', async () => {
    manipulate.mockClear();
    const { defaultFiles, ACTIVITY_THUMB_WIDTH: width } = require('./scanActivity') as typeof import('./scanActivity');
    const uri = await defaultFiles.writeThumb('file:///cache/upload-1024.jpg', 'scan-thumb-5-1.jpg');
    expect(width).toBe(168);
    expect(manipulate).toHaveBeenCalledWith('file:///cache/upload-1024.jpg', [{ resize: { width: 168 } }], expect.objectContaining({ format: 'jpeg' }));
    expect(written).toEqual([{ from: 'file:///cache/upload-1024.jpg#manipulated', to: 'file:///group/ExpoWidgets/scan-thumb-5-1.jpg' }]);
    expect(uri).toBe('file:///group/ExpoWidgets/scan-thumb-5-1.jpg');
    expect(deleted).not.toContain('file:///cache/upload-1024.jpg');
  });

  it('lists the folder by file name', () => {
    const { defaultFiles } = require('./scanActivity') as typeof import('./scanActivity');
    expect(defaultFiles.list()).toEqual(['scan-thumb-1-1.jpg', 'other.json']);
  });
});
