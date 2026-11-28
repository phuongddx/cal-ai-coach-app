#!/usr/bin/env node
// Release-surface check for a built CoachCal.app (the RN replacement of native/scripts/check-artifact-compliance.sh).
//
//   node scripts/rn/check-artifact-compliance.mjs <path to CoachCal.app>
//   node scripts/rn/check-artifact-compliance.mjs <path to apps/mobile>
//
// The first form is the bundle mode (needs macOS: `plutil`, `codesign`). The second is the
// icon-assets mode (U-80): it reads the icon configuration out of app.config.ts and checks the
// source assets, so it runs on any machine. Exit 0 and "COMPLIANCE-OK" / "ICON-ASSETS-OK" when
// every check passes, exit 1 and the list of failed checks otherwise. Prints one line per check
// so the output is the evidence.
//
// What it asserts (all taken from what the SwiftUI app shipped with):
//   bundle mode
//   entitlements  HealthKit, HealthKit background delivery, Sign in with Apple, App Group
//   Info.plist    bundle id, camera string, the two Health strings, URL scheme `coachcal`, Live Activities flag
//   privacy       PrivacyInfo.xcprivacy: tracking false, the 3 collected data types
//   secrets       no .p8 .p12 .pem .jks .mobileprovision .env inside the bundle
//   assets mode   the store icon (the top-level `icon`) is a 1024x1024 PNG without an alpha
//                 channel (the color type byte; a `tRNS` chunk fails too), and the `.icon` bundle
//                 of `ios.icon` has its icon.json
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const BUNDLE_ID = 'com.nextlabs.coachcal';
const APP_GROUP = 'group.com.nextlabs.coachcal';
const URL_SCHEME = 'coachcal';
const COLLECTED_TYPES = [
  'NSPrivacyCollectedDataTypeEmailAddress',
  'NSPrivacyCollectedDataTypeHealth',
  'NSPrivacyCollectedDataTypePhotosorVideos',
];
const FORBIDDEN_FILES = /\.(p8|p12|pem|jks|mobileprovision)$|^\.env(\.|$)/;

// Trailing slashes are stripped so `CoachCal.app/` and `apps/mobile/` pick their modes by the same
// suffix test as their bare names.
const target = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!target || !existsSync(target)) {
  console.error('usage: node scripts/rn/check-artifact-compliance.mjs <path to CoachCal.app | path to apps/mobile>');
  process.exit(2);
}

const app = target;

/** @type {string[]} */
const failures = [];
/** @param {boolean} ok @param {string} label @param {string} [detail] */
function check(ok, label, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
}

/** plist file -> JSON object, through plutil (reads binary and XML plists alike). */
function readPlist(path) {
  try {
    return JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', path], { encoding: 'utf8' }));
  } catch {
    return null;
  }
}

/**
 * Entitlements of the app, as an object. A device build carries them in the code signature. A simulator build is
 * ad-hoc signed with an empty entitlement set and keeps the real ones in the `__TEXT,__entitlements` section of
 * the executable (the "simulated entitlements"), so that is the fallback. `source` says which one was read.
 */
function readEntitlements(appPath) {
  const toObject = (xml) =>
    JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', '-'], { encoding: 'utf8', input: xml }));
  try {
    const xml = execFileSync('codesign', ['-d', '--entitlements', '-', '--xml', appPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const fromSignature = xml.trim() ? toObject(xml) : {};
    if (Object.keys(fromSignature).length > 0) return { source: 'code signature', entitlements: fromSignature };
  } catch {
    // fall through to the Mach-O section
  }
  try {
    const exe = join(appPath, info?.CFBundleExecutable ?? 'CoachCal');
    const dump = execFileSync('otool', ['-X', '-s', '__TEXT', '__entitlements', exe], { encoding: 'utf8' });
    // otool prints 4-byte words in host (little-endian) order: "6d783f3c" is the text "<?xm". A short tail is printed per byte.
    const bytes = dump.split('\n').flatMap((line) =>
      line
        .trim()
        .split(/\s+/)
        .slice(1)
        .flatMap((tok) => (tok.length === 8 ? tok.match(/../g).reverse() : [tok]))
        .filter((h) => /^[0-9a-f]{2}$/i.test(h))
        .map((h) => parseInt(h, 16)),
    );
    if (bytes.length === 0) return null;
    return { source: 'Mach-O __entitlements (simulator build)', entitlements: toObject(Buffer.from(bytes).toString('utf8').replace(/\0+$/, '')) };
  } catch {
    return null;
  }
}

function walk(dir, found = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, found);
    else found.push(path);
  }
  return found;
}

/** Width, height, color type and tRNS presence of a PNG file, read from its chunks; null when it is
 * not a PNG. A `tRNS` chunk adds palette-based transparency the color type byte does not show. */
function readPngHeader(path) {
  try {
    const b = readFileSync(path);
    if (b.length < 26 || b.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
    if (b.readUInt32BE(8) !== 13 || b.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
    let trns = false;
    for (let off = 8; off + 12 <= b.length; off += 12 + b.readUInt32BE(off)) {
      if (b.subarray(off + 4, off + 8).toString('ascii') === 'tRNS') trns = true;
    }
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colorType: b[25], trns };
  } catch {
    return null;
  }
}

/**
 * The icon-assets checks (U-80) against an `apps/mobile` directory. The store icon — the top-level
 * `icon` of app.config.ts — is a 1024 by 1024 PNG without an alpha channel, judged by the color
 * type byte of the IHDR (types 4 and 6 carry an alpha channel; the store rejects transparency).
 * The `.icon` bundle of `ios.icon` carries its icon.json. Prints PASS/FAIL lines like the bundle
 * checks; returns true when every check passed.
 */
function checkIconAssets(appsMobileDir) {
  const configPath = join(appsMobileDir, 'app.config.ts');
  if (!existsSync(configPath)) {
    check(false, 'app.config.ts is readable', configPath);
    return false;
  }
  const config = readFileSync(configPath, 'utf8');
  const icons = [...config.matchAll(/^(\s+)icon: '([^']+)',$/gm)].map((m) => ({ indent: m[1].length, path: m[2] }));
  const storeIcon = icons.find((i) => i.indent === 2);
  const iosIcon = icons.find((i) => i.indent > 2);

  check(storeIcon !== undefined, 'the top-level icon (the store icon) is set in app.config.ts');
  if (storeIcon) {
    const header = readPngHeader(join(appsMobileDir, storeIcon.path));
    check(header !== null, 'the store icon is a PNG', storeIcon.path);
    check(header !== null && header.width === 1024 && header.height === 1024, 'the store icon is 1024 by 1024',
      header ? `${header.width}x${header.height}` : 'unreadable');
    check(
      header !== null && header.colorType !== 4 && header.colorType !== 6 && !header.trns,
      'the store icon has no alpha channel',
      header ? `color type ${header.colorType}${header.trns ? ', tRNS chunk present' : ''}` : 'unreadable',
    );
  }

  check(iosIcon !== undefined && iosIcon.path.endsWith('.icon'), 'ios.icon points at the .icon bundle',
    iosIcon ? iosIcon.path : 'missing');
  if (iosIcon && iosIcon.path.endsWith('.icon')) {
    check(existsSync(join(appsMobileDir, iosIcon.path, 'icon.json')), 'the .icon bundle has its icon.json', iosIcon.path);
  }
  return failures.length === 0;
}

// ---- Icon assets of the source tree (U-80): a directory (apps/mobile) instead of a built app
if (!target.endsWith('.app')) {
  if (!statSync(target).isDirectory()) {
    console.error('usage: node scripts/rn/check-artifact-compliance.mjs <path to CoachCal.app | path to apps/mobile>');
    process.exit(2);
  }
  console.log(`checking the icon assets of ${target}`);
  const ok = checkIconAssets(target);
  console.log(ok ? 'ICON-ASSETS-OK' : `ICON-ASSETS-FAILED: ${failures.length} check(s)`);
  process.exit(ok ? 0 : 1);
}

console.log(`checking ${app}`);

// ---- Info.plist
const info = readPlist(join(app, 'Info.plist'));
check(info !== null, 'Info.plist is readable');
if (info) {
  check(info.CFBundleIdentifier === BUNDLE_ID, `bundle id is ${BUNDLE_ID}`, String(info.CFBundleIdentifier));
  check(
    typeof info.NSCameraUsageDescription === 'string' && info.NSCameraUsageDescription.length > 0,
    'NSCameraUsageDescription is set',
  );
  check(
    typeof info.NSHealthShareUsageDescription === 'string' && info.NSHealthShareUsageDescription.length > 0,
    'NSHealthShareUsageDescription is set',
  );
  check(
    typeof info.NSHealthUpdateUsageDescription === 'string' && info.NSHealthUpdateUsageDescription.length > 0,
    'NSHealthUpdateUsageDescription is set',
  );
  const schemes = (info.CFBundleURLTypes ?? []).flatMap((t) => t.CFBundleURLSchemes ?? []);
  check(schemes.includes(URL_SCHEME), `CFBundleURLSchemes contains ${URL_SCHEME}`, schemes.join(', '));
  check(info.NSSupportsLiveActivities === true, 'NSSupportsLiveActivities is true');
  check(info.ITSAppUsesNonExemptEncryption === false, 'ITSAppUsesNonExemptEncryption is false');
}

// ---- Entitlements
const found = readEntitlements(app);
check(found !== null, 'entitlements are embedded in the app', found?.source);
if (found) {
  const ent = found.entitlements;
  check(ent['com.apple.developer.healthkit'] === true, 'entitlement com.apple.developer.healthkit');
  check(
    ent['com.apple.developer.healthkit.background-delivery'] === true,
    'entitlement com.apple.developer.healthkit.background-delivery',
  );
  check(Array.isArray(ent['com.apple.developer.applesignin']), 'entitlement com.apple.developer.applesignin');
  const groups = ent['com.apple.security.application-groups'] ?? [];
  check(groups.includes(APP_GROUP), `App Group ${APP_GROUP}`, groups.join(', '));
}

// ---- Privacy manifest
const privacy = readPlist(join(app, 'PrivacyInfo.xcprivacy'));
check(privacy !== null, 'PrivacyInfo.xcprivacy exists and is a valid plist');
if (privacy) {
  check(privacy.NSPrivacyTracking === false, 'NSPrivacyTracking is false');
  const types = (privacy.NSPrivacyCollectedDataTypes ?? []).map((t) => t.NSPrivacyCollectedDataType);
  check(
    COLLECTED_TYPES.every((t) => types.includes(t)) && types.length === COLLECTED_TYPES.length,
    `NSPrivacyCollectedDataTypes are exactly ${COLLECTED_TYPES.length} (email, health, photos)`,
    types.map((t) => t.replace('NSPrivacyCollectedDataType', '')).join(', '),
  );
}

// ---- No secrets in the bundle
const leaked = walk(app).filter((p) => FORBIDDEN_FILES.test(p.split('/').pop() ?? ''));
check(leaked.length === 0, 'no .p8 .p12 .pem .jks .mobileprovision .env file in the bundle', leaked.join(', '));

if (failures.length > 0) {
  console.log(`COMPLIANCE-FAILED: ${failures.length} check(s)`);
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
console.log(`COMPLIANCE-OK: ${info?.CFBundleIdentifier} ${info?.CFBundleShortVersionString}(${info?.CFBundleVersion})`);
