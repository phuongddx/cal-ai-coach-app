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
  return failure === 'barcodeNotFound'
    ? 'No match for that barcode. Search for the food instead.'
    : 'Retake it or describe it.';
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

/** The shared App Group folder the widget process reads. `copyIn` returns the `file://` URI of the copy. */
export type ActivityFiles = {
  copyIn(sourceUri: string, name: string): string | null;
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

export function createScanActivity(deps: ScanActivityDeps): ScanActivityPort {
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

  return {
    async start(attributes, content) {
      try {
        const factory = deps.factory();
        if (factory === null) return null;
        // A killed app can leave its activity behind: only one scan activity ever lives.
        for (const leftover of factory.getInstances()) await leftover.end('immediate').catch(() => undefined);
        let thumbName: string | null = null;
        let thumbUri: string | null = null;
        if (typeof content.thumb === 'object' && content.thumb !== null) {
          counter += 1;
          const name = `scan-thumb-${deps.now()}-${counter}.jpg`;
          try {
            thumbUri = deps.files.copyIn(content.thumb.uri, name);
            thumbName = thumbUri === null ? null : name;
          } catch {
            // A missing still only costs the picture: the activity still shows the state.
          }
        }
        const instance = factory.start(propsOf(content, attributes.mealSlot, thumbUri), deps.url, staleDate());
        const id = instance.getId();
        tracked.set(id, { instance, thumbName, thumbUri, slot: attributes.mealSlot });
        return id;
      } catch {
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
        if (entry?.thumbName) deps.files.remove(entry.thumbName);
        if (instance !== undefined) await instance.end('immediate');
      } catch {
        // Already gone (the person dismissed it): nothing to end.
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

const defaultFiles: ActivityFiles = {
  copyIn(sourceUri, name) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { File } = require('expo-file-system') as typeof import('expo-file-system');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { widgetsDirectory } = require('expo-widgets') as { widgetsDirectory: string };
    const target = new File(`${widgetsDirectory}${name}`);
    if (target.exists) target.delete();
    new File(sourceUri).copy(target);
    return target.uri;
  },
  remove(name) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { File } = require('expo-file-system') as typeof import('expo-file-system');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { widgetsDirectory } = require('expo-widgets') as { widgetsDirectory: string };
      const target = new File(`${widgetsDirectory}${name}`);
      if (target.exists) target.delete();
    } catch {
      // The OS reclaims the App Group folder with the app.
    }
  },
};

/** What the scan route injects: the real activity over expo-widgets, bounded at eight hours. */
export const liveScanActivity: ScanActivityPort = createScanActivity({
  factory: defaultFactory,
  files: defaultFiles,
  now: Date.now,
  maxMs: ACTIVITY_MAX_MS,
  url: 'coachcal://scan',
});

export type { ScanActivityPort } from './scanTypes';
