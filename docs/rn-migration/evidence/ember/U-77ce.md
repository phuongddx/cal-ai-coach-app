# Ember evidence of U-77ce

Every row puts the Ember frame next to the React Native screen on the iOS 26.4 Simulator.

## auth: Sign in (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/61-auth-sign-in-light.png" alt="Ember frame: Sign in (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-entry-light.png" alt="RN screenshot: Sign in (light)" width="390"> |

Frame: `docs/design/ember/frames/61-auth-sign-in-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-entry-light.png`.
Deviations from the frame: Recorded in U-77b and confirmed here: the frame's second privacy line (the lock), the Terms and Privacy Policy footnote, the Google G mark and the header back button are not built. Four more differences from the frame: (a) the Google button is a white card with a 1 pt border in the frame; the app fills it like the e-mail button, because EntryStep.tsx:120 draws SecondaryButton bordered and SecondaryButton paints colors.fill — a design-component gap; (b) the e-mail button has a radius of 18 where the frame draws 14 (findings/U-77b.md); (c) the title is 34 pt where the frame draws 32 (findings/U-77b.md); (d) the logo, title, subtitle and privacy line sit 34 to 41 pt higher and the three buttons 48 to 52 pt lower than in the frame, and the subtitle breaks after backed up instead of backed — the recorded gaps of U-77b on the 874 pt screen. The Apple row (part of this frame): the button IS drawn on this Simulator without an Apple account, because appleSignInAvailable checks the capability (expo-apple-authentication plus the ExpoCrypto nonce hash), not an account; the drawing matches the frame. What the row cannot show is the Apple sheet itself, which needs an Apple account signed in on the device.

## auth: Sign in (dark)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/62-auth-sign-in-dark.png" alt="Ember frame: Sign in (dark)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-entry-dark.png" alt="RN screenshot: Sign in (dark)" width="390"> |

Frame: `docs/design/ember/frames/62-auth-sign-in-dark.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-entry-dark.png`.
Deviations from the frame: As row 61, in dark, carrying the same four differences and reasons: the Google button filled like the e-mail button instead of the frame's dark card with its border, the radius of 18 against 14, the title at 34 pt against 32, and the same vertical offsets (the gaps of U-77b on the 874 pt screen); the dark tokens do not change any of them. Recorded in U-77b: the lock line, the footnote, the G mark and the back button are not built. The Apple button turns white and the Google and e-mail buttons sit on the dark fill, as the frame draws.

## auth: Email step (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/108-auth-email-step-light.png" alt="Ember frame: Email step (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-email-light.png" alt="RN screenshot: Email step (light)" width="390"> |

Frame: `docs/design/ember/frames/108-auth-email-step-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-email-light.png`.
Deviations from the frame: The field does not take focus on its own (FillField has no autofocus, recorded in U-77c); this capture taps it, so the focus ring shows as the frame draws it. Four differences from the frame: (a) the frame's back button is a white circle with a 1 pt border; in the light shot the circle sits within 2 levels of the background and shows no border, so a bare chevron appears, about 4 pt further left and 6 to 8 pt lower, with the title and subtitle 8 pt lower and the label and field 5 to 6 pt lower — a design component (GlassIconButton against the frame's bordered circle); (b) the field is 56 pt high where the frame draws 52 (recorded in findings/U-77c.md); (c) the caret is the system's thin pale line where the frame draws 2 pt of accent; (d) Send code ends 50 pt above the screen bottom where the frame places it 35.5 pt up — the dock's bottom padding is larger than the frame's. No software keyboard: the Simulator's hardware keyboard is connected for the flow.

## auth: Email step (dark)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/109-auth-email-step-dark.png" alt="Ember frame: Email step (dark)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-email-dark.png" alt="RN screenshot: Email step (dark)" width="390"> |

Frame: `docs/design/ember/frames/109-auth-email-step-dark.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-email-dark.png`.
Deviations from the frame: As row 108, in dark, with the same differences and reasons (the borderless back chevron and its offsets, the 56 pt field, the dock 50 pt up). The caret itself is in its off phase on this picture: the field holds the address and the 2 pt focus ring and no caret, where frame 109 draws one right of the address — a blinking caret caught between phases.

## auth: Code could not be sent (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/110-auth-code-could-not-be-sent-light.png" alt="Ember frame: Code could not be sent (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-code-could-not-be-sent-light.png" alt="RN screenshot: Code could not be sent (light)" width="390"> |

Frame: `docs/design/ember/frames/110-auth-code-could-not-be-sent-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-code-could-not-be-sent-light.png`.
Deviations from the frame: Derived row, on its true ground: no HTTP refusal was spent for this capture. The local API of this unit (OTP_SENDER=log) refuses no well-formed address, so the refusal of the frame is reached through the client's own schema check instead: minh@example..com (a double dot in the domain) fails the e-mail contract before any HTTP request (authApi.ts:84-87) and takes the same sendCodeFailure path, so the line and the red border are the frame's. The API's own refusal draws the same state: its rate limit answers 429 with the envelope code VALIDATION_ERROR (routes.ts:93-96), which isSendRefusal maps to this line and border (authCopy.ts:25-29), as the test case the rate limit of the server (429) asserts. Four differences from the frame besides the address: the borderless back chevron of row 108 (a design component), the field 56 pt high against 52 (findings/U-77c.md), the refusal line breaking after address where the frame breaks after Check the (the wrap on the wider 402 pt screen), and Send code 50 pt above the bottom against the frame's 35.5 pt (the dock's bottom padding).

## auth: Code could not be sent (dark)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/111-auth-code-could-not-be-sent-dark.png" alt="Ember frame: Code could not be sent (dark)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-code-could-not-be-sent-dark.png" alt="RN screenshot: Code could not be sent (dark)" width="390"> |

Frame: `docs/design/ember/frames/111-auth-code-could-not-be-sent-dark.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-code-could-not-be-sent-dark.png`.
Deviations from the frame: As row 110, in dark, with the same derived ground (no HTTP refusal spent; the client's schema check takes the sendCodeFailure path, and the API's 429 carries VALIDATION_ERROR and draws this state) and the same differences and reasons: the borderless back chevron, the 56 pt field, the wrap after address, Send code 50 pt up.

## auth: Code entry (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/112-auth-code-entry-light.png" alt="Ember frame: Code entry (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-code-entry-light.png" alt="RN screenshot: Code entry (light)" width="390"> |

Frame: `docs/design/ember/frames/112-auth-code-entry-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-code-entry-light.png`.
Deviations from the frame: The brief pastes the six digits of the API log; pasting is impossible into these cells: the hidden input of CodeField is opacity 0 (the style at CodeField.tsx:145-152, opacity: 0 on line 151, applied at line 104), so iOS drops it from the accessibility tree and suppresses the system Paste callout — a design gap that needs a component fix (findings/U-77ce.md). The digits went in as hardware-keyboard key presses, one per digit, and all six of the API log (737597) are in, so Verify is enabled; the frame catches five digits with the caret in the sixth cell and Verify disabled.

## auth: Code entry (dark)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/113-auth-code-entry-dark.png" alt="Ember frame: Code entry (dark)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-code-entry-dark.png" alt="RN screenshot: Code entry (dark)" width="390"> |

Frame: `docs/design/ember/frames/113-auth-code-entry-dark.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-code-entry-dark.png`.
Deviations from the frame: As row 112, in dark: the same six digits of the API log in as key presses with Verify enabled, against the frame's five digits, caret and disabled Verify.

## auth: Wrong or expired code (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/114-auth-wrong-or-expired-code-light.png" alt="Ember frame: Wrong or expired code (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-wrong-code-light.png" alt="RN screenshot: Wrong or expired code (light)" width="390"> |

Frame: `docs/design/ember/frames/114-auth-wrong-or-expired-code-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-wrong-code-light.png`.
Deviations from the frame: The cells hold 000000, a code that is not the one sent (the API log holds 006285), and the line, the red cells and the kept digits are the frame's. The dock's second line reads Resend code in 0:45 where the frame reads Send a new code — the recorded U-77c deviation (the brief won).

## auth: Wrong or expired code (dark)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/115-auth-wrong-or-expired-code-dark.png" alt="Ember frame: Wrong or expired code (dark)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-wrong-code-dark.png" alt="RN screenshot: Wrong or expired code (dark)" width="390"> |

Frame: `docs/design/ember/frames/115-auth-wrong-or-expired-code-dark.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-wrong-code-dark.png`.
Deviations from the frame: As row 114, in dark: the six zeros in the error cells, the wrong-code line, and Resend code in m:ss where the frame reads Send a new code (the recorded U-77c deviation).

## auth: Sign in (light)

| Ember frame | RN on the Simulator |
|---|---|
| <img src="../../../../docs/design/ember/frames/61-auth-sign-in-light.png" alt="Ember frame: Sign in (light)" width="390"> | <img src="../../../../docs/rn-migration/evidence/AU-01/u77ce-entry-high-contrast.png" alt="RN screenshot: Sign in (light)" width="390"> |

Frame: `docs/design/ember/frames/61-auth-sign-in-light.png`. Screenshot: `docs/rn-migration/evidence/AU-01/u77ce-entry-high-contrast.png`.
Deviations from the frame: Derived row (no High Contrast frame exists): increase_contrast enabled on the Simulator (xcrun simctl ui), shot, then disabled — the setting was the one of the Simulator, and the app reads it: the .hc tokens of docs/design/ember/tokens.css apply through apps/mobile/src/design/highContrast.ts — the text ink, the secondary grey text-2 and the accent ink, the only greys this screen draws. The layout is identical to row 61: about 75,000 pixels differ at a threshold of 16 grey levels and every difference is a darkening of at most 41 levels on a channel (at most 21 in luminance), inside the text and ink bands — the title, the subtitle, the privacy line and the shield, and the three button labels; the tile, the status bar and everything below the buttons hold no differing pixel, so nothing gains, loses or moves (the count and the token values are in findings/U-77ce.md).
