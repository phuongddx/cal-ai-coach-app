# CoachCal Redesign v2.1 — design notes (01/12/2026)

Follow-ups from the React Native report, section 5.9 (items 1–4). Same project, same tokens, accent #FF6A00.
Frame numbers are the canvas order used by `docs/design/ember/frames/manifest.json` in the app repo. New frames
are appended at the end of the canvas (section 18), so frames 1–115 keep their numbers; the new ones are 116–120.

## Changed

| # | Frame | Change |
|---|---|---|
| 01 | Viewfinder | Caption only: the quota pill is drawn only for a free account whose count the server returned before the scan. No endpoint, Plus or unknown → nothing (see 116). |
| 02 | Analyzing | Backdrop now matches the app: the capture full-bleed, blur 24 (RN `Image blurRadius` 24) + `--cc-media-scrim-strong` rgba(0,0,0,.55). Was blur 14 + brightness .55 on a circle. Confirmed. |
| 72 | Describe a meal: typing (light) | Caption only: the quota half of the dock line follows the same rule as the pill (see 117). |
| 75 | Report a problem (light) | Dock "Send report" → **"Save report"**. Link "Fix it now: rename the item" → **"Fix it now: search for the right food"** (search icon). Photo toggle removed (owner decision: not drawn until an endpoint with storage exists). |
| 76 | Report a problem (dark) | Same as 75 (same template); Wrong food is selected, so the link shows. |
| 77 | Report saved (light) — was "Report sent" | Title **"Report saved on this device"**, body "Nothing leaves it. Your review hasn't changed: to fix this meal now, edit the item.", buttons "Back to review" + "Search for the right food". Frame id stays `s-fix-sent` so links keep working. |

## Added (section 18, `#followups`)

| # | Frame id | What |
|---|---|---|
| 116 | `q-vf-none` | Viewfinder with no quota pill — no endpoint (today), Plus, or unknown. |
| 117 | `q-describe-none` | Describe sheet with the meal alone in the dock line ("Breakfast"). |
| 118 | `q-states` | Panel: the quota rule per state (no endpoint / free known / Plus / unknown). |
| 119 | `a-barcode` | Analyzing for a barcode: no backdrop (no photo), barcode tile in the ring, title "Looking up the product", two steps "Barcode read" ✓ → "Finding the product". |
| 120 | `a-barcode-nostages` | The same with no server stages — the honest state today. |

## Choices made (designer defaults)

- **Plus and Unknown draw the same as "no endpoint": nothing.** No "Unlimited" badge for Plus; no skeleton and no
  last-known count for Unknown. The server's 402 still opens the Quota sheet (frame 17) if the limit is hit.
- **Barcode title "Looking up the product".** The app shows "Reading your plate" for barcodes today (AnalyzingView has
  one fixed heading) — wrong copy for a barcode; engineering follow-up, not a design change.
- "Barcode read" is the one step the device knows on its own; "Finding the product" waits for the server answer.

## Open

- `docs/design/ember/FRAMES.md` and the manifest in the app repo still describe v2.0 for frames 75–77; they need a
  re-capture by the CoachCal engineer (not edited here: no app repo changes in this task).

## Verified

- Headless Chrome render: 120 frames, 0 page errors. `scripts/verify.mjs`: 224 token values, 0 mismatches;
  1180 text runs in 64 phones, min contrast 4.59:1, 0 below 4.5. PNGs in `previews/` (generated frames by id,
  plus `scan-01-viewfinder.png`, `scan-02-analyzing.png`).

## v2.1.1 (01/12/2026, 23:40): frame 04, report item 5.9.5

| # | Frame | Change |
|---|---|---|
| 04 | Review (dark, item needs review) | The two answer chips ("Oil vinaigrette", "Yogurt dressing") are gone. In their place, under the item's explanation, one row **"Search for this item"**: search icon + label in `--cc-accent-ink` (#FF7A1F on the dark card, 6.66:1), 15/600, 44 pt tall, centered like "Remove item" under it. Tap → food search opens on the item's name; the picked food **replaces the food and keeps the grams**, kcal recomputes from the new food. Route SC-04, as built in the app by CoachCal PR #138 (`SEARCH_FOR_ITEM`, `scan.review.searchForItem.<id>`). Caption and tags updated (`v2.1.1 · SC-04`). |

- Drawn only on an **unresolved** item (same rule as the app). A resolved low-confidence item keeps the Low badge and has no row.
- Small gap with PR #138, not a blocker: the app sets the label in footnote (13 pt). The frame uses 15/600 so it reads as an action at the same weight as "Remove item"; engineering can move to subhead semibold when they next touch the card.
- If a candidate list from the scan ever comes back, it goes into this row's slot, not back to chips.
- Not changed: accent #FF6A00, every other frame, frame numbering (still 120 frames).
- Verified: headless Chrome render, 120 frames, 0 page errors; no "vinaigrette"/"Yogurt" text left in the project. Preview `previews/scan-04-review-dark.png` (780×2088).
