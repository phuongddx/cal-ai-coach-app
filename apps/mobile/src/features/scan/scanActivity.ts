/**
 * The Live Activity port of the scan flow (PL-12): `start`, `update`, `end`.
 *
 * `createScanActivity` is the real implementation over expo-widgets (U-78). Every native piece is a seam, loaded lazily:
 * the factory (the `ScanLiveActivity` layout), the file copy into the App Group, the clock. A build without the widget
 * extension, or a test, gets `null` from the factory and the port answers "refused": a Live Activity is optional and
 * never breaks a scan.
 */
import type { ScanLiveActivityProps } from '../../widgets/ScanLiveActivity';
import type { ScanActivityContent, ScanActivityPort, ScanFailure } from './scanTypes';

/** The scan activity never outlives this, whatever happens to the app (owner decision: 8 h). */
export const ACTIVITY_MAX_MS = 8 * 60 * 60 * 1000;

export const noopScanActivity: ScanActivityPort = {
  async start() {
    return null;
  },
  async update() {},
  async end() {},
};

/** The body of the "Couldn't read this photo" card (frame 107). The error-code reasons ("too dark") are U-72's. */
export function activityFailureReason(failure: ScanFailure): string {
  switch (failure) {
    case 'barcodeNotFound':
      return 'No match for that barcode. Search for the food instead.';
    // The service failures below are not the photo's fault: no line asks for a retake.
    case 'serviceUnavailable':
      return "Our food service didn't respond. Try again.";
    case 'requestTimedOut':
      return "The scan didn't finish in time. Try again.";
    case 'connectionLost':
      return 'Check your connection and try again.';
    default:
      return 'Retake it or describe it.';
  }
}

/** The slice of expo-widgets' `LiveActivity` the port uses. */
export type NativeActivity = {
  getId(): string;
  update(props: ScanLiveActivityProps, staleDate?: Date): Promise<void>;
  end(dismissalPolicy?: 'default' | 'immediate'): Promise<void>;
};

/** The slice of expo-widgets' `LiveActivityFactory` the port uses. */
export type NativeActivityFactory = {
  start(props: ScanLiveActivityProps, url?: string, staleDate?: Date): NativeActivity;
  getInstances(): NativeActivity[];
};

/** Width of the thumb copy in pixels: the widget draws it at about 56 pt, so 168 px covers 3x. */
export const ACTIVITY_THUMB_WIDTH = 168;
const THUMB_QUALITY = 0.7;
const THUMB_NAME = /^scan-thumb-(\d+)-\d+\.jpg$/;

/**
 * The shared App Group folder the widget process reads. `writeThumb` writes a ACTIVITY_THUMB_WIDTH wide JPEG
 * copy of the source (never the source itself: the upload still is 1024 px and a barcode original is the camera
 * frame) and returns the `file://` URI of the copy. `list` names the files of the folder.
 */
export type ActivityFiles = {
  writeThumb(sourceUri: string, name: string): Promise<string | null>;
  list(): string[];
  remove(name: string): void;
};

export type ScanActivityDeps = {
  /** Null when the native module is not there. */
  factory: () => NativeActivityFactory | null;
  files: ActivityFiles;
  now: () => number;
  /** The activity may live this long: the stale date, and the model's own timer, use it. */
  maxMs: number;
  /** Where tapping the activity goes. */
  url: string;
};

type Tracked = { instance: NativeActivity; thumbName: string | null; thumbUri: string | null; slot: string };

/** The port plus the sweep the app runs once at start. */
export type ScanActivityController = ScanActivityPort & {
  /**
   * Ends every scan activity this process did not start (a killed app leaves its card behind) and removes the
   * thumb copies older than the activity bound. Never ends, nor removes the thumb of, the scan this process runs.
   */
  sweep(): Promise<void>;
};

export function createScanActivity(deps: ScanActivityDeps): ScanActivityController {
  const tracked = new Map<string, Tracked>();
  let counter = 0;

  const propsOf = (content: ScanActivityContent, slot: string, thumbUri: string | null): ScanLiveActivityProps => ({
    caloriesRemaining: content.caloriesRemaining,
    isEdSafe: content.isEdSafe,
    stage: content.stage,
    mealSlot: slot,
    thumbUri,
    title: content.title,
    kcal: content.kcal,
    confidence: content.confidence,
    itemCount: content.itemCount,
    failureReason: content.failureReason,
  });

  const staleDate = () => new Date(deps.now() + deps.maxMs);

  const removeFile = (name: string) => {
    try {
      deps.files.remove(name);
    } catch {
      // The OS reclaims the App Group folder with the app.
    }
  };

  /** A copy whose name carries a time older than the bound belongs to no live activity. */
  const removeOldThumbs = () => {
    try {
      const limit = deps.now() - deps.maxMs;
      for (const name of deps.files.list()) {
        const written = THUMB_NAME.exec(name);
        if (written !== null && Number(written[1]) < limit) removeFile(name);
      }
    } catch {
      // A folder that cannot be read keeps its files until the next sweep.
    }
  };

  /** Ends what this process did not start; with `includeOwn` also what it tracks, thumb copies included. */
  const sweepActivities = async (includeOwn: boolean) => {
    const factory = deps.factory();
    if (factory !== null) {
      for (const instance of factory.getInstances()) {
        const own = tracked.get(instance.getId());
        if (own !== undefined && !includeOwn) continue;
        if (own !== undefined) {
          tracked.delete(instance.getId());
          if (own.thumbName !== null) removeFile(own.thumbName);
        }
        await instance.end('immediate').catch(() => undefined);
      }
    }
    removeOldThumbs();
  };

  return {
    async start(attributes, content) {
      let thumbName: string | null = null;
      try {
        const factory = deps.factory();
        if (factory === null) return null;
        // A killed app can leave its activity behind: only one scan activity ever lives.
        await sweepActivities(true);
        let thumbUri: string | null = null;
        if (typeof content.thumb === 'object' && content.thumb !== null) {
          counter += 1;
          const name = `scan-thumb-${deps.now()}-${counter}.jpg`;
          try {
            thumbUri = await deps.files.writeThumb(content.thumb.uri, name);
            thumbName = thumbUri === null ? null : name;
          } catch {
            // A missing still only costs the picture: the activity still shows the state. A half-written copy goes.
            removeFile(name);
          }
        }
        const instance = factory.start(propsOf(content, attributes.mealSlot, thumbUri), deps.url, staleDate());
        const id = instance.getId();
        tracked.set(id, { instance, thumbName, thumbUri, slot: attributes.mealSlot });
        return id;
      } catch {
        // The system refused (Live Activities off, too many): no activity will ever use the copy.
        if (thumbName !== null) removeFile(thumbName);
        return null;
      }
    },

    async update(activityId, content) {
      try {
        const entry = tracked.get(activityId);
        if (entry === undefined) return;
        await entry.instance.update(propsOf(content, entry.slot, entry.thumbUri), staleDate());
      } catch {
        // Best effort: the next update or the end corrects the card.
      }
    },

    async end(activityId) {
      try {
        const entry = tracked.get(activityId);
        tracked.delete(activityId);
        const instance = entry?.instance ?? deps.factory()?.getInstances().find((candidate) => candidate.getId() === activityId);
        if (entry?.thumbName) removeFile(entry.thumbName);
        if (instance !== undefined) await instance.end('immediate');
      } catch {
        // Already gone (the person dismissed it): nothing to end.
      }
    },

    async sweep() {
      try {
        await sweepActivities(false);
      } catch {
        // A sweep is housekeeping: it never fails the launch.
      }
    },
  };
}

/** The default seams: lazy, so importing this file never loads a native module. */
function defaultFactory(): NativeActivityFactory | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('../../widgets/ScanLiveActivity') as { default: NativeActivityFactory }).default;
  } catch {
    return null;
  }
}

function appGroupDirectory(): string {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('expo-widgets') as { widgetsDirectory: string }).widgetsDirectory;
}

/** The real folder seam: expo-image-manipulator shrinks the source, expo-file-system moves the result in. */
export const defaultFiles: ActivityFiles = {
  async writeThumb(sourceUri, name) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { File } = require('expo-file-system') as typeof import('expo-file-system');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { manipulateAsync, SaveFormat } = require('expo-image-manipulator') as typeof import('expo-image-manipulator');
    const small = await manipulateAsync(sourceUri, [{ resize: { width: ACTIVITY_THUMB_WIDTH } }], {
      compress: THUMB_QUALITY,
      format: SaveFormat.JPEG,
    });
    const temp = new File(small.uri);
    const target = new File(`${appGroupDirectory()}${name}`);
    try {
      if (target.exists) target.delete();
      temp.copy(target);
    } finally {
      try {
        if (temp.exists) temp.delete();
      } catch {
        // The cache folder is the system's to clear.
      }
    }
    return target.uri;
  },
  list() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Directory } = require('expo-file-system') as typeof import('expo-file-system');
    return new Directory(appGroupDirectory()).list().map((entry) => entry.name);
  },
  remove(name) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { File } = require('expo-file-system') as typeof import('expo-file-system');
    const target = new File(`${appGroupDirectory()}${name}`);
    if (target.exists) target.delete();
  },
};

/** What the scan route injects: the real activity over expo-widgets, bounded at eight hours. */
export const liveScanActivity: ScanActivityController = createScanActivity({
  factory: defaultFactory,
  files: defaultFiles,
  now: Date.now,
  maxMs: ACTIVITY_MAX_MS,
  url: 'coachcal://scan',
});

export type { ScanActivityPort } from './scanTypes';
