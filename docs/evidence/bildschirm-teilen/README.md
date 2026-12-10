# A shared screen in the group views, before and after (B11)

`vorher` is today's behaviour on `dev` at 9872774: somebody else's share
switches the call into the spotlight (screen left, a column of people right),
shot in the B6 perf rig (a real call, four synthetic peers). `nachher` is this
branch, shot with the harness (`harness/shareRaster.html`: real
`OrisoGroveLayout`, `MediaView` and stylesheet, a still image as the shared
screen, no LiveKit) in Chromium:

```
ORISO_ARTWORK_DIR=<anon-animals dir> npx vite --config harness/vite.harness.config.ts
# then open, at 1440x870 (laptop), 390x780 (phone) or 844x430 (phone sideways):
/harness/shareRaster.html?panes=1&share=1&call=audio&n=3&base=kreis
/harness/shareRaster.html?panes=1&share=1&call=audio&n=12&base=kreis
/harness/shareRaster.html?panes=1&share=1&call=audio&n=12&base=hain
/harness/shareRaster.html?panes=1&share=1&call=video&n=8&base=felder
/harness/shareRaster.html?panes=1&share=1&call=audio&n=40&base=kreis
/harness/shareRaster.html?panes=1&share=1&call=video&n=40&base=felder
```

The harness repeats its eight sample names past eight people. The stage is
1440 × 778 (the window minus the harness's toolbar and pane header).

| Plate                                   | What to look for                                                                        |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| `vorher-heute`                          | Today (four people): the share forces the spotlight; 1200 px.                           |
| `nachher-kreis-3`                       | Three big round forms (120 px) at the right; screen 1296 px.                            |
| `nachher-kreis-12`, `nachher-hain-12`   | Two columns of round forms (80 px), the name on the form; screen 1232 px.               |
| `nachher-felder-8`                      | Rectangles in two columns, the name inside; screen 1152 px.                             |
| `nachher-kreis-40`, `nachher-felder-40` | A list (small picture, name beside) in two columns, 37 people and "+3"; screen 1056 px. |
| `nachher-handy-hoch-12`                 | Phone upright: screen at the top, two columns with names below.                         |
| `nachher-handy-quer-12`                 | Phone sideways: screen takes the height, one column, "+N" for the rest.                 |
