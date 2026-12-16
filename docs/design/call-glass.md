# Call glass: one look for every floating surface

- Status: accepted (Frank, 9 Dec 2026); light scheme reworked after the product owner's review of 9 Dec (decided 12 Dec), screenshots awaiting his approval
- Issue: [#250](https://github.com/OpenResilienceInitiative/ORISO-ElementCall/issues/250), introduced for the bar in [#240](https://github.com/OpenResilienceInitiative/ORISO-ElementCall/pull/240)
- Tokens: `src/oriso/glass.css` · Sheets: `src/oriso/Sheet.tsx` · Proof page: `harness/callGlass.html`

## Why

The call had a white opaque bar, a white menu with a red rim, a dark rail
with a yellow pill, a 94% white waiting line and a 92% white speaker band.
Each looked fine alone; together they read as five products, and the white
bar was mistaken for the high contrast look. On a phone the ⋮ menu hung from
the header into the little space between header and bar, with rows that
were hard to hit.

## The rule

1. **Every floating surface is ORISO glass.** The recipe is ORISO-Frontend's
   mobile bar (`mobileNavigation.scss`) in the M3 dialog surface: a veil of
   the dialog grey (`#eae7e8`) over a blurred, saturated stage
   (`blur(24px) saturate(190%) brightness(1.04)`), a light rim on top and
   the dialog's shadow. Surfaces take the tokens, never copies of the values:

   ```css
   background: var(--oriso-glass-bg); /* icons only: bar, strip, pills */
   background: var(--oriso-glass-bg-text); /* rows of text: menus, sheets */
   backdrop-filter: var(--oriso-glass-filter);
   box-shadow: var(--oriso-glass-shadow);
   color: var(--oriso-glass-ink);
   ```

   `--oriso-glass-bg` is a 72% veil.

   **Surfaces with rows of text** (menus, sheets, popovers) take the `-text`
   tokens. In light they are **not glass**: the solid ORISO dialog surface,
   `#eae7e8` (M3 surface-container-high, measured from the knock dialog;
   the host's `--cpd-color-bg-subtle-primary`), no blur, the dialog's
   shadow. In dark they stay glass, an 86% veil, so rows stay legible over
   a busy atmosphere or a slide. Only the icon-only bar, the hand's strip
   (also as a phone sheet) and the pills are glass in light.

   ```css
   background: var(--oriso-glass-bg-text);
   backdrop-filter: var(--oriso-glass-filter-text);
   box-shadow: var(--oriso-glass-shadow-text);
   ```

2. **What is on sits on the lens.** Microphone live, hand raised, laser
   pointer on, the chosen view, an open menu's trigger:

   ```css
   background: var(--oriso-lens);
   color: var(--oriso-lens-ink); /* primary for "mine" (hand, pointer) */
   box-shadow: var(--oriso-lens-shadow);
   ```

   No flat grey, blue, yellow or dark pills.

3. **Contrast and transparency fall back to the surface.**

   | Situation                                                  | Surface                                                                                   | Lens                    |
   | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------- |
   | Light, standard (with or without a host)                   | glass; text surfaces the solid dialog surface `#eae7e8`                                   | lifted tint             |
   | Dark, standard                                             | glass in the host's tokens, text surfaces too                                             | the host's pressed tint |
   | Light, medium contrast                                     | opaque dialog surface `#eae7e8`, 1px edge                                                 | lifted tint             |
   | Dark, medium contrast                                      | opaque canvas, 1px edge                                                                   | lifted tint             |
   | High contrast                                              | opaque canvas (near white in light), 1px edge                                             | **2px ring**, no fill   |
   | `prefers-contrast: more`                                   | opaque canvas, 1px edge                                                                   | as the ORISO level says |
   | `prefers-reduced-transparency` / no `backdrop-filter`      | the surface colour, no veil                                                               | lifted tint             |
   | Over a video stage (`data-tone="dark"` band and view rail) | `--oriso-glass-bg-dark`: 72% dark glass for light ink; opaque wherever the light glass is | the rail's light pill   |

   The host's glass mixes its canvas with 12% of its text colour: the
   dialog grey in light, a lifted grey in dark — never near white. The
   proof page shows both schemes in all three contrast levels: "Standard"
   is a contrast level, not a scheme.

   "No `backdrop-filter`" is tested with the unprefixed property
   (`@supports not (backdrop-filter: blur(1px))`). Safari before 18 only
   knows `-webkit-backdrop-filter`, so it gets the opaque surface, not the
   glass. That is deliberate: one recipe, no prefixed copy to keep in step.

4. **Phone: sheets from the bottom; desktop: popovers.** On a phone the ⋮
   menu, "Teilnehmende" and "Interagieren im Call" come up as glass sheets:
   16px from the sides, above the home indicator (`safe-area-inset-bottom`),
   a grip on top (pull it down to close), a scrim behind (tap it to
   close), Escape closes and gives focus back to the trigger. Rows are 56px;
   in light the label is 18px and the icons 24px, in dark 17px and 21px
   (`--oriso-sheet-row-*`). The scrim is light in light — white at 56% with
   ORISO-Frontend's 2px scrim blur, lighter than a dialog's 80% so the call
   stays readable — and never grey, which turned the pastel stage a muddy
   brown; in dark it is `rgb(12 12 13 / 22%)` (`--oriso-glass-scrim`).
   The scrim closes on `click`, not on `pointerdown`, so the tap ends on
   the scrim and never reaches the call underneath. A sheet is **not
   modal**, like the desktop popovers: no `aria-modal`, no focus trap, the
   call keeps running behind it. Focus never stays behind the scrim
   either: when it moves to anything outside the sheets and the trigger,
   the sheet closes, as a tap outside does. A sheet sits above the part of an embedding
   frame that the browser's own bar hides (`--oriso-visible-h`, #208) and
   clear of a landscape notch, and it closes when the bar hides itself.
   Sheets mount at the call's root (`SheetPortal`), so no header or bar with
   a backdrop filter becomes their containing block. On a desktop the same
   panels stay popovers over the bar. "Hintergrund" has no phone entry today
   (the phone header has no room for it), so it has no sheet.

5. **Touch targets ≥ 44px** (`--oriso-touch-min`), with room between them:
   bar buttons 52px on a desktop, 48px with 6px gaps on a phone; menu rows
   52px (56px in a sheet); view rail options 44px; close buttons 44px.

## Example

A new floating surface, say a "Hand gehoben" notice over the stage:

- **With the rule:** `background: var(--oriso-glass-bg); backdrop-filter:
var(--oriso-glass-filter); box-shadow: var(--oriso-glass-shadow); color:
var(--oriso-glass-ink);` and, on a phone, `placement="sheet"` inside a
  `SheetPortal`. It is glass in every look, opaque with an edge in high
  contrast, solid for reduced transparency, and correct in the host's dark
  scheme without a line of its own.
- **Without it:** the notice picks a white at 94%, a shadow and a text
  colour. It looks right on the light stage it was made on, turns into a
  white block in the dark scheme, stays translucent in high contrast, and
  the next person copies its values into the next surface. That is how the
  call ended up with five different whites.

## Where it is used

| Surface                            | File                                      | Background              |
| ---------------------------------- | ----------------------------------------- | ----------------------- |
| Control bar, phone ⋮ trigger       | `OrisoToolbar.module.css` `.bar`          | `--oriso-glass-bg`      |
| Interagieren im Call (strip/sheet) | `OrisoToolbar.module.css` `.interactions` | `--oriso-glass-bg`      |
| ⋮ call menu, phone menu sheet      | `OrisoToolbar.module.css` `.menu`         | `--oriso-glass-bg-text` |
| Teilnehmende                       | `.menu` + `OrisoParticipantsPanel`        | `--oriso-glass-bg-text` |
| Hintergrund trigger and popover    | `AtmospherePicker.module.css`             | glass / text surface    |
| Waiting line                       | `WaitingLine.module.css` `.line`          | `--oriso-glass-bg`      |
| Speaker band                       | `WaveBand.module.css` `.band`             | `--oriso-glass-bg`      |
| View rail                          | `ViewSwitcher.module.css` `.rail`         | `--oriso-glass-bg`      |
| Sheet placement, scrim, grip       | `Sheet.module.css`                        | `--oriso-glass-bg-text` |

## Storybook

`yarn build:harness` builds `harness/callGlass.html`: every surface above in
two schemes (Hell, Dunkel) × three contrast levels (Standard, Mittel, Hoch),
desktop and 390px, opened as a person would open it. `?atmosphere=wolken`
puts the group cells on the calm sky backdrop instead of the pastel
clearing. ORISO-Frontend's Storybook embeds it like the other
call proof pages; the docs page there links back to this file.
