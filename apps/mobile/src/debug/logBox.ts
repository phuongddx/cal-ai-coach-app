import { LogBox } from 'react-native';

/**
 * Whether this bundle hides the LogBox overlay of the development client: `EXPO_PUBLIC_CC_LOG_BOX=off`.
 * The `process.env` read is a literal one, so Metro inlines the value at bundle time (as for
 * `EXPO_PUBLIC_API_URL` in `data/api/http.ts`); any other value, or none, leaves the overlay on.
 *
 * The evidence workflow on GitHub sets it. That build has no entitlements (`CODE_SIGNING_ALLOWED=NO`),
 * so expo-notifications logs a Keychain error as soon as the app touches it (U-90), and LogBox shows the
 * error as a toast over the bottom of the screen: in run 46395653449 the toast covered the shutter, the
 * flow's tap opened the full-screen "Console Error" over the app, and the scan never started
 * (`docs/rn-migration/evidence/PL-10/u90-logbox-*.png`). The console lines still reach the Metro log;
 * only the overlay goes.
 */
export function isLogBoxOverlayOff(): boolean {
  return process.env.EXPO_PUBLIC_CC_LOG_BOX === 'off';
}

/** Hides the overlay when `isLogBoxOverlayOff()` says so. Returns whether it did. */
export function applyLogBoxPolicy(): boolean {
  if (!isLogBoxOverlayOff()) return false;
  LogBox.ignoreAllLogs();
  return true;
}
