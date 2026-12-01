/**
 * Debug and fixture flags (PL-05). The names are the Swift app's launch arguments, read once at
 * startup: `xcrun simctl launch <udid> com.nextlabs.coachcal --ccEDSafe` reaches the app through the local
 * Expo module `modules/coachcal-launch-arguments` (U-79), `loadLaunchArguments()` asks it, and the launch
 * sequence applies the answer with `applyLaunchArguments` before it reads anything else. Tests and the
 * debug console set the flags through `setDebugFlags`. `flagsFromArguments` is the parser.
 *
 * The seven arguments `DebugLaunchArguments.parse()` reads (`AppEnvironment.swift`) follow it exactly:
 * six are bare switches matched by exact name, and `--ccFixedClock` takes the NEXT argument as an
 * ISO 8601 instant in the form `ISO8601DateFormatter` accepts by default (`2026-11-27T05:40:00Z`, no
 * fractional seconds). `--ccScanScenario` and `--ccFixtureCapture` are Swift's `CameraCaptureService`
 * arguments and keep their own forms.
 */
import { useSyncExternalStore } from 'react';

import { readLaunchArguments } from '../../modules/coachcal-launch-arguments';

export type DebugFlags = {
  freshStart: boolean;
  disableAnimations: boolean;
  edSafe: boolean;
  /** `--ccFixedClock <ISO 8601 instant>` in epoch milliseconds; null means the real clock. */
  fixedClock: number | null;
  fixtureCapture: boolean;
  forceOffline: boolean;
  requireSignIn: boolean;
  /** The value of `--ccScanScenario`; null means the live API. */
  scanScenario: string | null;
  seedNoTargets: boolean;
  /**
   * `--ccScanDelayMs <ms>` (U-93; the Swift app has no twin): the API seam holds every scan answer back by
   * this many milliseconds, so a flow can shoot Analyzing and the estimating state of Describe, which the
   * fixture otherwise answers in the turn of the tap. Null means no delay.
   */
  scanDelayMs: number | null;
  /**
   * `--ccEntitlementScenario <free|free-low|free-exhausted|premium|error>` (U-108; the Swift app has no
   * twin): the entitlement read is answered by the fixture table, so a flow can shoot the quota pill and
   * the Describe line without a server. Null means the live client answers.
   */
  entitlementScenario: string | null;
  /**
   * `--ccFailCsvWrite` (U-100; the Swift app has no twin): the export tap's file write fails with a typed
   * `CsvExportWriteError`, so the write-failed row of Settings (round 3, frames 41 and 42) can be shot.
   * Read when the row is tapped, not at launch; the write that prepares the export on open is untouched,
   * or the row would stay disabled and the state could not be reached.
   */
  failCsvWrite: boolean;
};

export const DEFAULT_DEBUG_FLAGS: Readonly<DebugFlags> = Object.freeze({
  freshStart: false,
  disableAnimations: false,
  edSafe: false,
  fixedClock: null,
  fixtureCapture: false,
  forceOffline: false,
  requireSignIn: false,
  scanScenario: null,
  seedNoTargets: false,
  scanDelayMs: null,
  entitlementScenario: null,
  failCsvWrite: false,
});

/** `ISO8601DateFormatter()` default: date, `T`, time to whole seconds, and `Z` or an offset. */
const SWIFT_ISO8601 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/;

function parseSwiftInstant(value: string): number | null {
  if (!SWIFT_ISO8601.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Reads the flags out of a process argument list; unknown arguments are ignored. */
export function flagsFromArguments(argv: readonly string[]): DebugFlags {
  const flags: DebugFlags = { ...DEFAULT_DEBUG_FLAGS };
  const valueOf = (name: string): string | null => {
    const index = argv.findIndex((item) => item === name || item.startsWith(`${name}=`));
    if (index === -1) return null;
    const item = argv[index];
    if (item.startsWith(`${name}=`)) return item.slice(name.length + 1);
    const next = argv[index + 1];
    return next !== undefined && !next.startsWith('--') ? next : '';
  };
  const has = (name: string): boolean => argv.includes(name);

  flags.freshStart = has('--ccFreshStart');
  flags.disableAnimations = has('--ccDisableAnimations');
  flags.edSafe = has('--ccEDSafe');
  flags.fixtureCapture = has('--ccFixtureCapture');
  flags.forceOffline = has('--ccForceOffline');
  flags.requireSignIn = has('--ccRequireSignIn');
  flags.seedNoTargets = has('--ccSeedNoTargets');
  flags.failCsvWrite = has('--ccFailCsvWrite');

  // Swift: `firstIndex(of:)` then `index + 1 < count`; an unparsable value leaves the real clock.
  const clockIndex = argv.indexOf('--ccFixedClock');
  if (clockIndex !== -1 && clockIndex + 1 < argv.length) flags.fixedClock = parseSwiftInstant(argv[clockIndex + 1]);
  // Next argument, whole milliseconds above zero; anything else leaves the answer undelayed.
  const delayIndex = argv.indexOf('--ccScanDelayMs');
  if (delayIndex !== -1 && delayIndex + 1 < argv.length && /^\d+$/.test(argv[delayIndex + 1])) {
    const delay = Number(argv[delayIndex + 1]);
    if (delay > 0) flags.scanDelayMs = delay;
  }
  const scenario = valueOf('--ccScanScenario');
  if (scenario !== null && scenario.length > 0) flags.scanScenario = scenario;
  // Next argument like --ccScanScenario; anything unknown, missing or empty leaves the live client.
  const entitlementScenario = valueOf('--ccEntitlementScenario');
  if (entitlementScenario !== null && entitlementScenario.length > 0) flags.entitlementScenario = entitlementScenario;

  return flags;
}

/**
 * The process arguments of this launch; an empty list when the native module is missing (Jest, a
 * development client built before U-79), so nothing crashes on an old build. Asynchronous because the
 * launch sequence awaits its steps; the native call itself is synchronous.
 */
export async function loadLaunchArguments(): Promise<string[]> {
  return readLaunchArguments();
}

/**
 * Applies the flags an argument list asks for on top of the flags in effect. An argument wins over a flag
 * set earlier in the same launch; a flag the list does not mention keeps its value (the arguments are
 * bare switches and values, so an absent one cannot switch anything off). Returns the flags in effect.
 */
export function applyLaunchArguments(argv: readonly string[]): Readonly<DebugFlags> {
  const parsed = flagsFromArguments(argv);
  const patch: Partial<Record<keyof DebugFlags, DebugFlags[keyof DebugFlags]>> = {};
  for (const key of Object.keys(parsed) as Array<keyof DebugFlags>) {
    if (parsed[key] !== DEFAULT_DEBUG_FLAGS[key]) patch[key] = parsed[key];
  }
  setDebugFlags(patch as Partial<DebugFlags>);
  return getDebugFlags();
}

let current: DebugFlags = { ...DEFAULT_DEBUG_FLAGS };
const listeners = new Set<() => void>();

/** The flags in effect; a frozen snapshot until the next `setDebugFlags`. */
export function getDebugFlags(): Readonly<DebugFlags> {
  return current;
}

/** Replaces the given flags and keeps the others; subscribers (the root gate, the console) hear of a change. */
export function setDebugFlags(patch: Partial<DebugFlags>): void {
  const next = { ...current, ...patch };
  if ((Object.keys(next) as Array<keyof DebugFlags>).every((key) => next[key] === current[key])) return;
  current = next;
  listeners.forEach((listener) => listener());
}

/** Calls `listener` after every change of the flags; returns the unsubscribe function. */
export function subscribeDebugFlags(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The flags for a component; re-renders when they change. */
export function useDebugFlags(): Readonly<DebugFlags> {
  return useSyncExternalStore(subscribeDebugFlags, getDebugFlags, getDebugFlags);
}

/** Test hook: back to the defaults. */
export function resetDebugFlagsForTests(): void {
  current = { ...DEFAULT_DEBUG_FLAGS };
  listeners.forEach((listener) => listener());
}
