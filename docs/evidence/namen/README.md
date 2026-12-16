# Call names, before and after variant B (#245)

`vorher` is `dev` at 9872774, `nachher` this branch. Both are shot with the
harness's group stage (`harness/buehne.html`, real `OrisoGroveLayout`,
`MediaView` and stylesheet, no LiveKit) in Chromium, light scheme:

```
npx vite --config harness/vite.harness.config.ts
# then open, at 1440x860 (laptop) or 390x780 (phone):
/harness/buehne.html?scheme=light&n=12&view=kreis
/harness/buehne.html?scheme=light&n=40&view=kreis
/harness/buehne.html?scheme=light&n=40&view=hain
/harness/buehne.html?scheme=light&n=12&view=felder
/harness/buehne.html?scheme=light&n=12&view=kreis&mobile=1
/harness/buehne.html?scheme=light&n=12&view=kreis&nameSize=sehrGross
```

The harness has no artwork directory here, so the forms show "?" and
initials; past 18 people it repeats names with a digit appended
("stilles Pferd 9072").

| Plate | What to look for |
| --- | --- |
| `kreis-12` | Before: the capsule over the upper half of each form. After: beside the form, outside the ring. |
| `kreis-40` | Before: capsules wrapped into syllables, stacked over each other and the faces. After: one line each; numbers, every other one a row further out; the speaker in full. |
| `hain-40` | Before: capsules over faces, overlapping. After: on each form's lower edge, number or short name. |
| `felder-12` | The capsule moves from the top left to the lower left of the field. |
| `kreis-12-handy` | Phone: beside the form, the number where the ring leaves no more room. |
| `kreis-12-sehr-gross-nachher` | Name size "Sehr groß" (×1.5): bigger type, names step down sooner. |
