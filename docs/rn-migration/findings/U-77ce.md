# U-77ce findings — the sign-in screens on the Simulator (parity row AU-01)

Worker: Worker-G2. The evidence page is `docs/rn-migration/evidence/ember/U-77ce.md`; the
screenshots live under `docs/rn-migration/evidence/AU-01/`. The flow is
`scripts/rn/evidence/flows/ember-u-77ce.sh`, run with `FLOWS="ember-u-77ce"` through
`scripts/rn/evidence/run-all.sh` (it ends `0 failed`). No code changed in this unit.

## Differences fixed in this unit

None. Everything the evidence showed either already matched its frame or needs a change outside
this unit's writable feature (the lists below).

## Differences that stay

- **Entry step (frames 61, 62), recorded in U-77b and confirmed on the Simulator:** the frame's
  second privacy line (the lock: "Meal photos are only used for your estimate, never to train
  models."), the Terms and Privacy Policy footnote, the Google G mark and the header back button
  are not built.
- **The Apple button is drawn** on a Simulator without an Apple account, where the brief expected
  it not to be: `appleSignInAvailable` (apps/mobile/src/data/auth/appleSignIn.ts) checks the
  capability — `expo-apple-authentication` availability plus the ExpoCrypto nonce hash — not an
  account, so the button shows and matches frame 61. What the evidence cannot show is the Apple
  sheet itself: it needs an Apple account signed in on the device.
- **The e-mail field does not focus itself** (frames 108, 109): `FillField` has no `autofocus`
  (recorded in U-77c, "Needs a design component"). The capture taps it, so the frame's focus ring
  and caret show.
- **The send refusal (frames 110, 111) is a derived row:** the local API of this unit
  (`OTP_SENDER=log`) refuses no well-formed address — its only refusals are the rate limits (5 per
  hour per address, 20 per hour per IP, apps/api/src/auth/routes.ts), and a 429 draws the generic
  line, not the frame's. The captured refusal is the client's own contract check: an address with
  a double dot in the domain fails the e-mail schema before any HTTP request, the same
  `invalidInput` path the server's `VALIDATION_ERROR` takes, and the line and the red border are
  the frame's.
- **The code entry (frames 112, 113) holds six digits where the frame catches five:** the brief
  pastes the six digits of the API log, so the capture holds all six (737597) and Verify is
  enabled; the frame draws five digits, the caret and a disabled Verify.
- **"Resend code in m:ss" against the frame's "Send a new code"** (frames 114, 115): the recorded
  U-77c deviation (the brief won over the frame).
- **High Contrast (derived, next to 61):** `increase_contrast` was the Simulator's setting
  (enabled, shot, disabled). The app reads the setting: the `.hc` tokens of
  `docs/design/ember/tokens.css` apply through `apps/mobile/src/design/highContrast.ts` (the text
  ink, the secondary and tertiary greys and the accent ink). The layout is identical — a pixel
  count over `u77ce-entry-high-contrast.png` and `u77ce-entry-light.png` finds the differences
  only in the text and ink bands, and every one is a tone change, never a moved or missing
  element.

## The High Contrast pixel count

Comparing `u77ce-entry-high-contrast.png` with `u77ce-entry-light.png` (both 1206 x 2622, the
same minute on the status bar), threshold 16 grey levels, every second pixel sampled:

- 18,836 sampled pixels differ, about 75,000 of the full image (2.4%).
- Every differing pixel is a tone change of at most 21 grey levels (the sampled maximum): ink
  tones, not geometry.
- The differing pixels sit in the text and ink bands only — the title, the subtitle and the
  privacy line (y 570–1200) and the three button labels (y 1800–2410). The tile, the status bar,
  the dividers and every other region hold no differing pixel at the threshold, so nothing gains,
  loses or moves: the layout is identical.

## Needs a design component

**`CodeField`'s hidden input is `opacity: 0`** (apps/mobile/src/design/components/CodeField.tsx,
`hiddenInput`). On the Simulator iOS drops it from the accessibility tree entirely (the dump of
the code step holds no text field at all) and suppresses the system Paste callout for it, so a
code cannot be pasted into the six cells — the component's own doc says "the only field
VoiceOver sees", which the Simulator contradicts. The brief's "pasted" could not be done for the
cells; the digits went in as hardware-keyboard key presses. A fix belongs to the design system
(make the input visible to accessibility — for example an opacity above 0 — with a test first),
which is outside this unit's writable scope. The e-mail field (`FillField`) keeps its paste
route: the system Paste callout appears for it and fills it.

## Pitfalls for the next unit on these screens

- The Simulator ran with **ConnectHardwareKeyboard = 0**, so focusing any field raised the
  software keyboard over the dock (the frames draw none). The flow connects the hardware
  keyboard first and restores the previous value at the end.
- **The first tap after an appearance or contrast change can be eaten**: the e-mail step did not
  open twice after `increase_contrast disabled`; the flow retaps once from the dump's coordinates.
- **`axe tap --label Paste` fails on the system Paste callout.** Tap the `Paste`
  `GenericElement` by the coordinates of a fresh dump; the callout appears when an empty field
  takes focus with text on the pasteboard, and on long-press for a filled one.
- **`axe type` drops characters** into `FillField` and does nothing into `CodeField`'s hidden
  input (the stage-B finding again, now on the auth screens). The cells take the digits as HID
  keys (`axe key`, 30..38 = 1..9, 39 = 0, one per digit), and `auth.verifyCode` turning `enabled`
  in the dump is the in-flow proof that six digits landed.
- **The OTP rate limit is 5 requests per hour per address** (apps/api/src/auth/routes.ts); one
  run of the flow asks twice (`minh@example.com`). A rerun within the hour should set
  `U77CE_EMAIL` to another address.

## Not verified

- The Apple sign-in itself (the sheet, the nonce round trip): needs an Apple account on the
  device.
- Google sign-in: the local API answers 503 on the Google routes.
- Verify with a correct code (it would sign in and leave the gate; not part of the rows).
