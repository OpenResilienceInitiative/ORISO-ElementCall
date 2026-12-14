# #250: light colours after the product owner's review (9 Dec 2026)

Local harness screenshots, 12 Dec 2026, this branch (`claude/b12-glass-surfaces`).
Chromium, device scale factor 2; phone cells 390 × 844 px, desktop cells
1280 × 800 px. No server, no real people; names and animals are the
harness's (no artwork checkout, so faces show initials).

Columns: Hell and Dunkel, each in Standard, Mittel, Hoch
(`&scheme=light|dark` and `&contrast=medium|high`). Rows: the group stage on
the pastel clearing (`atmosphere=lichtung`, the default) and on the calm sky
(`atmosphere=wolken`); the hand's strip on the one-to-one stage. The animated
pond itself is gone since #229.

| File                  | Shows                                                                               |
| --------------------- | ----------------------------------------------------------------------------------- |
| `01-phone-menu.jpg`   | ⋮ menu as a bottom sheet: solid `#eae7e8` in light, light scrim, larger rows        |
| `02-desktop-menu.jpg` | ⋮ menu over the bar: solid `#eae7e8` in light, glass in dark                        |
| `03-phone-sheets.jpg` | Teilnehmende as a sheet; Interagieren im Call (icons only) stays glass              |
| `04-desktop-more.jpg` | Hintergrund popover (text surface), Interagieren im Call strip (glass) on a desktop |

Measured in the same run (computed style):

```text
light standard   menu/sheet background rgb(234 231 232) = #eae7e8, backdrop-filter none
                 scrim rgb(255 255 255 / 56%) + blur(2px); sheet row label 18px, icons 24px
light medium     menu #eae7e8 + 1px edge; light high: #fcf9f9 + 1px edge
light, strip     72% glass veil + blur (icon-only surfaces stay glass)
dark standard    menu 86% glass veil + blur; scrim rgb(12 12 13 / 22%); rows 17px / 21px
```
