# Ember evidence of U-77ce

Every row puts the Ember frame next to the React Native screen on the iOS 26.4 Simulator.

## auth: Sign in (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/61-auth-sign-in-light.png" alt="Ember frame: Sign in (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-entry-light.png" alt="RN screenshot: Sign in (light)" width="390"> |

Frame: `docs/design/ember/frames/61-auth-sign-in-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-entry-light.png`.
Deviations from the frame: Other differences as recorded in U-77b: the frame's second privacy line (the lock: meal photos are never used to train models), the Terms and Privacy Policy footnote, the Google G mark and the header back button are not built. The Apple row (part of this frame): the button IS drawn on this Simulator without an Apple account, because appleSignInAvailable checks the capability (expo-apple-authentication plus the ExpoCrypto nonce hash), not an account; the drawing matches the frame. What the row cannot show is the Apple sheet itself, which needs an Apple account signed in on the device..

## auth: Sign in (dark)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/62-auth-sign-in-dark.png" alt="Ember frame: Sign in (dark)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-entry-dark.png" alt="RN screenshot: Sign in (dark)" width="390"> |

Frame: `docs/design/ember/frames/62-auth-sign-in-dark.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-entry-dark.png`.
Deviations from the frame: As row 61, in dark: the Apple button turns white, the Google and e-mail buttons sit on the dark fill; the recorded U-77b gaps apply here too..

## auth: Email step (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/108-auth-email-step-light.png" alt="Ember frame: Email step (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-email-light.png" alt="RN screenshot: Email step (light)" width="390"> |

Frame: `docs/design/ember/frames/108-auth-email-step-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-email-light.png`.
Deviations from the frame: The field does not take focus on its own (FillField has no autofocus, recorded in U-77c as a design gap); this capture taps it, so the focus ring and the caret show as the frame draws them. No software keyboard: the Simulator's hardware keyboard is connected for the flow..

## auth: Email step (dark)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/109-auth-email-step-dark.png" alt="Ember frame: Email step (dark)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-email-dark.png" alt="RN screenshot: Email step (dark)" width="390"> |

Frame: `docs/design/ember/frames/109-auth-email-step-dark.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-email-dark.png`.
Deviations from the frame: As row 108, in dark..

## auth: Code could not be sent (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/110-auth-code-could-not-be-sent-light.png" alt="Ember frame: Code could not be sent (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-code-could-not-be-sent-light.png" alt="RN screenshot: Code could not be sent (light)" width="390"> |

Frame: `docs/design/ember/frames/110-auth-code-could-not-be-sent-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-code-could-not-be-sent-light.png`.
Deviations from the frame: Derived row, with the reason: the local API of this unit (OTP_SENDER=log) refuses no well-formed address - its only refusals are the rate limits (5 per hour per address, 20 per hour per IP in apps/api/src/auth/routes.ts), which draw a different line. The refusal of the frame is reached through the client's own contract check instead: minh@example..com (a double dot in the domain) fails the e-mail schema before any HTTP request, the same invalidInput path the server's VALIDATION_ERROR takes, and the line and the red border are the frame's..

## auth: Code could not be sent (dark)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/111-auth-code-could-not-be-sent-dark.png" alt="Ember frame: Code could not be sent (dark)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-code-could-not-be-sent-dark.png" alt="RN screenshot: Code could not be sent (dark)" width="390"> |

Frame: `docs/design/ember/frames/111-auth-code-could-not-be-sent-dark.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-code-could-not-be-sent-dark.png`.
Deviations from the frame: As row 110, in dark..

## auth: Code entry (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/112-auth-code-entry-light.png" alt="Ember frame: Code entry (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-code-entry-light.png" alt="RN screenshot: Code entry (light)" width="390"> |

Frame: `docs/design/ember/frames/112-auth-code-entry-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-code-entry-light.png`.
Deviations from the frame: The brief pastes the six digits of the API log; the frame catches five digits with the caret in the sixth cell and Verify disabled, so this capture differs: all six digits of the API log (737597) are in and Verify is enabled. Pasting is impossible into these cells: the hidden input of CodeField is opacity 0, iOS drops it from the accessibility tree and suppresses the system Paste callout for it (a design gap, needs a component fix - findings/U-77ce.md); the digits went in as hardware-keyboard key presses, one per digit..

## auth: Code entry (dark)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/113-auth-code-entry-dark.png" alt="Ember frame: Code entry (dark)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-code-entry-dark.png" alt="RN screenshot: Code entry (dark)" width="390"> |

Frame: `docs/design/ember/frames/113-auth-code-entry-dark.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-code-entry-dark.png`.
Deviations from the frame: As row 112, in dark..

## auth: Wrong or expired code (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/114-auth-wrong-or-expired-code-light.png" alt="Ember frame: Wrong or expired code (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-wrong-code-light.png" alt="RN screenshot: Wrong or expired code (light)" width="390"> |

Frame: `docs/design/ember/frames/114-auth-wrong-or-expired-code-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-wrong-code-light.png`.
Deviations from the frame: The cells hold 000000, a code that is not the one sent (the API log holds 006285), and the line, the red cells and the kept digits are the frame's. The dock's second line reads Resend code in 0:45 where the frame reads Send a new code - the recorded U-77c deviation (the brief won)..

## auth: Wrong or expired code (dark)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/115-auth-wrong-or-expired-code-dark.png" alt="Ember frame: Wrong or expired code (dark)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-wrong-code-dark.png" alt="RN screenshot: Wrong or expired code (dark)" width="390"> |

Frame: `docs/design/ember/frames/115-auth-wrong-or-expired-code-dark.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-wrong-code-dark.png`.
Deviations from the frame: As row 114, in dark..

## auth: Sign in (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/61-auth-sign-in-light.png" alt="Ember frame: Sign in (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-entry-high-contrast.png" alt="RN screenshot: Sign in (light)" width="390"> |

Frame: `docs/design/ember/frames/61-auth-sign-in-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-entry-high-contrast.png`.
Deviations from the frame: Derived row (no High Contrast frame exists): increase_contrast enabled on the Simulator (xcrun simctl ui), shot, then disabled - the setting was the one of the Simulator, and the app reads it: the .hc tokens of docs/design/ember/tokens.css apply through apps/mobile/src/design/highContrast.ts (the text ink, the secondary and tertiary greys and the accent ink). The layout is identical to row 61: a pixel count over the two shots (findings/U-77ce.md) finds about 75,000 differing pixels, every one of them a tone change of 21 grey levels or less inside the text and ink bands (the title, the subtitle, the privacy line and the three button labels); no region of the screen gains, loses or moves anything..
