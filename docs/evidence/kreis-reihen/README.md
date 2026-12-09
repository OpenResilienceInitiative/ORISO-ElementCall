# Kreis in rows, Hain on the whole stage (#245)

Shot with the harness's group stage (`harness/buehne.html`, real
`OrisoGroveLayout`, `MediaView` and stylesheet, no LiveKit) in Chromium,
light scheme, at 1440x860 and 390x780 (`mobile=1`). The "before" plates are
in `../namen/` (`kreis-40-vorher.jpg`, `hain-40-vorher.jpg`, …).

```
npx vite --config harness/vite.harness.config.ts
/harness/buehne.html?scheme=light&n=40&view=kreis
/harness/buehne.html?scheme=light&n=40&view=hain
/harness/buehne.html?scheme=light&n=16&view=kreis&mobile=1
```

The harness has no artwork, so the forms show "?" and initials; past 18
people it repeats names with a digit appended.

| Plate | What to look for |
| --- | --- |
| `kreis-12` | Two rows around the centre, forms ~160px, every full name. |
| `kreis-28` | Four rows across the width; muted and a raised hand (compact). |
| `kreis-40` | Forms ~100px instead of 24px; short names, one cut in the middle ("Eic… n 46"). |
| `kreis-40-sehr-gross` | Name size ×1.5: the room steps down to numbers for everybody. |
| `hain-12`, `hain-40` | The grove across the stage's width instead of a centred square. |
| `kreis-16-handy`, `hain-16-handy` | Phone, upright. |
