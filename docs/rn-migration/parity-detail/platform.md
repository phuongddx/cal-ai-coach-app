# Platform parity detail (PL-11, PL-12, PL-17)

Rows: PL-02 (composition root, `parity-detail/root.md`), PL-05 (launch arguments,
`parity-detail/root.md`), PL-17 (the app identity: display name, icon, launch screen, URL scheme,
deployment target). This file records PL-17.

## PL-17 — the app icon "Ember ring" (U-80, stage A)

Designer's complete set (`docs/design/ember/icon/`, handoff `ICON-COMPOSER.md`, frames 92–102 of
FRAMES.md) is adopted at the configuration level:

- `apps/mobile/assets/icon/` holds the Icon Composer bundle `AppIcon.icon/` byte for byte
  (`icon.json`, `Assets/ring.svg`, `Assets/dot.svg`) and the three opaque flat PNGs
  `AppIcon-{light,dark,tinted}-1024.png`.
- `app.config.ts`: `ios.icon` = the `.icon` bundle (SDK 58 copies it into the Xcode project and sets
  `ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon`); the top-level `icon` = the flat light PNG
  (square, opaque, 1024) — the store picture. The splash keeps the ember `#141210` background and
  takes the same flat light PNG of 1024 px (the 192 px brand tile was an upscale at `@3x`; it stays
  in the app because the sign-in tile requires it); the old pre-Ember splash mark is removed.

Android: the `android.*` keys are unchanged. The two shared keys also feed the Android legacy
launcher icon (from the top-level `icon`) and the Android splash logo (from the splash `image`); no
Android prebuild or build was run — Android is out of scope for this unit.

Evidence: `npx expo prebuild --platform ios --no-install` wrote `ios/CoachCal/AppIcon.icon/`
identical to the design source, no `appiconset`, no `ios/` entry in `git status`
(`rn-logs/u-80-prebuild.log`); `node scripts/rn/check-artifact-compliance.mjs apps/mobile` prints
`ICON-ASSETS-OK` (the new icon-assets check guards the store icon: 1024×1024, no alpha channel).
Findings: `docs/rn-migration/findings/U-80.md`.

Closed at this stage: the PL-17 note "the current production icon is RGBA and must be flattened for
the App Store" — the store icon is now the flat light PNG and the compliance check fails if it ever
carries alpha again.

**Stage B (U-78b, 2026-11-29, iOS 26.4 Simulator):** the icon on a home screen: light (frame 92) matches; dark (93) and tinted (95) show the right colours but the centre of the ring is filled where the frame's ring is open (cause not established); the splash picture is `evidence/PL-17/u78b-splash-launch.png`. Pictures in `evidence/PL-17/`, rows in `evidence/ember/U-80.md`. Not done: the back-deployed renditions on iOS 18 (the machine has the iOS 18.4 runtime; no run) and the Icon Composer comparison by a person.

**Was open for stage B (a unit with a build):** the icon on a home screen — light, dark and tinted —
next to frames 92 and 93; the splash picture on a launch; the back-deployed renditions of the
`.icon` on iOS 18. The steps only a person does (open the bundle in Icon Composer, compare the six
appearances with `composer/*.png`, save) are written down for Phương in the findings.

## PL-11 and PL-12: widgets and the scan Live Activity (U-78, stage A)

Stage A is JavaScript only; nothing has been seen on a device. Details and per-frame verdicts: `findings/U-78.md`.

- The snapshot in the App Group carries the ED-Safe flag (`edSafeMode`), `streakDays`, `dayShare`, `nextSlot` and the
  last six meals of the day, besides the old fields. The binding republishes when the ED-Safe switch flips.
- `src/widgets/CaloriesWidget.tsx` is one widget entry with four families (`app.config.ts`): small (frames 85, 86),
  medium (87, 104), Lock Screen circular and rectangular (88). The surface is the ember surface in every system appearance
  (one surface in the frames; no light branch). The medium ring is 120 pt with a 26 pt number; the small ring stays at
  96 pt (see `findings/U-78.md`). The ring is the system `Gauge`; the Scan button is a
  `Link` to `coachcal://scan` (deviation D14); the glyph is the SF Symbol `viewfinder`. ED-Safe draws "On track" and
  the share of the day, never a kilocalorie figure, drawn or spoken.
- `src/widgets/ScanLiveActivity.tsx` is the scan Live Activity (frames 89-91, 105-107): processing without a number,
  ready, failed, and the Dynamic Island regions (the ready state puts Review in `expandedTrailing`, as frame 90 draws it). The behaviour of the port is the PL-12 table in `scan.md`.
- The widget layouts are serialized strings and carry token hex literals; Jest compares them with `tokens.ts` both ways
  (every literal is a token value, and the named values are present).
- No High Contrast variant exists for the widgets (deviation): the widget environment has no contrast flag.

**Stage B (U-78b, 2026-11-29, iOS 26.4 Simulator):** the dev client was rebuilt with `ExpoWidgetsTarget.appex`, `NSSupportsLiveActivities` and the icon bundle. Seen on the device: small widget light, dark and ED-Safe (frames 85, 86), medium light, dark and ED-Safe (87, 104), Live Activity ready on the Lock Screen and in the app (89), expanded Island (90), ED-Safe activity (91), failed (107). Differences are in `evidence/ember/U-78.md`: fixture numbers, no "2 of 3 meals" line in ED-Safe, cut titles, no failure reason line, the compact island pill is empty. Not seen: Lock Screen widgets (88), processing (105, 106), the compact and minimal island. The thumb copy and the `ProgressView` with no value were not checked.

**Was open for stage B (a unit with a native slot):** rebuild the dev client with the new families; see each frame on a
device and compare with 85-91 and 104-107; the thumb copy into the App Group; the `ProgressView` with no value; the
Dynamic Island. The failure reasons of frame 107 need U-72's error-code mapping.

**Stage B fix (U-80b, 2026-11-29, iOS 26.4 Simulator):** the filled centre of the ring in dark and tinted came from `Assets/ring.svg` being a stroke-only arc: the solid fill of the dark and tinted appearances covered the inside of the arc. The ring is now a filled outline of the same shape (4.5 of 1,048,576 pixels differ from the stroke at 1024); `icon.json` is unchanged. On a build of the worktree the three icons are open rings in light (frame 92), dark (frame 93) and tinted (frame 95): `evidence/PL-17/u78b-92-icon-light.png`, `u78b-93-icon-dark.png`, `u78b-95-icon-tinted.png`, rows in `evidence/ember/U-80.md`. Still not done: the back-deployed renditions on iOS 18 and the Icon Composer comparison by a person.
