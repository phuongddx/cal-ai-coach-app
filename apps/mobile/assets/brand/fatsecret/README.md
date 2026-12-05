# fatsecret Platform API Web Badge — official assets, unmodified

The PNGs in this folder are the **unmodified** Web Badge images of the
fatsecret Platform API Attribution Policy
(https://platform.fatsecret.com/attribution), downloaded on **02/12/2026**.
CoachCal chooses only their placement and spacing; the images themselves are
never resized, recoloured, cropped or renamed.

## Source URLs (downloaded byte-identical, verified with `cmp`)

| File | URL |
|---|---|
| `powered_by_fatsecret_horizontal_brand.png` | https://platform.fatsecret.com/api/static/images/powered_by_fatsecret_horizontal_brand.png |
| `powered_by_fatsecret_horizontal_brand@2x.png` | https://platform.fatsecret.com/api/static/images/powered_by_fatsecret_horizontal_brand@2x.png |
| `powered_by_fatsecret_horizontal_brand@3x.png` | https://platform.fatsecret.com/api/static/images/powered_by_fatsecret_horizontal_brand@3x.png |
| `powered_by_fatsecret_horizontal_white.png` | https://platform.fatsecret.com/api/static/images/powered_by_fatsecret_horizontal_white.png |
| `powered_by_fatsecret_horizontal_white@2x.png` | https://platform.fatsecret.com/api/static/images/powered_by_fatsecret_horizontal_white@2x.png |
| `powered_by_fatsecret_horizontal_white@3x.png` | https://platform.fatsecret.com/api/static/images/powered_by_fatsecret_horizontal_white@3x.png |
| `powered_by_fatsecret_horizontal_dark.png` | https://platform.fatsecret.com/api/static/images/powered_by_fatsecret_horizontal_dark.png |
| `powered_by_fatsecret_horizontal_dark@2x.png` | https://platform.fatsecret.com/api/static/images/powered_by_fatsecret_horizontal_dark@2x.png |
| `powered_by_fatsecret_horizontal_dark@3x.png` | https://platform.fatsecret.com/api/static/images/powered_by_fatsecret_horizontal_dark@3x.png |

Sizes as published: base 212 x 40 px, @2x 424 x 80, @3x 636 x 120.

## Variants and where each shows

- `brand` — the badge in the fatsecret colours on white/transparent. The
  policy page's default badge (the first snippet). CoachCal shows it on
  **light** surfaces.
- `white` — white text, for **dark** surfaces (the policy page's "Dark"
  reading: white stays legible on a dark card). CoachCal shows it on dark
  surfaces.
- `dark` — the dark-text variant (the policy page's "Light" reading: dark
  text on light backgrounds). Held in the bundle for completeness; CoachCal
  currently renders `brand` on light surfaces, so `dark` is unused in code
  but kept byte-identical for a Designer swap.

Reading named per the amendment: the policy page offers the three tabs
(Brand, Light, Dark) with the code of `brand`, `white`, `dark` in that order;
"Light"/"Dark" name the SURFACE the variant is made for, and the images
confirm it — `white` carries white text (a dark-surface badge), `dark`
carries dark text (a light-surface badge).

## The component

`apps/mobile/src/design/components/FatSecretAttribution.tsx` renders the
badge (106 x 20 pt, aspect 212:40, never stretched), links it to
https://platform.fatsecret.com, labels it with the policy's alt text
("Nutrition information provided by fatsecret Platform API") and falls back
to the exact Attribution Snippet text ("Powered by fatsecret Platform API")
if the image fails to load.
