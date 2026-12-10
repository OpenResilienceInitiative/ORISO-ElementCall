# Perf rig: what a running call costs one client

A real call — Matrix, LiveKit, E2EE, fake camera and microphone — between N
headless Chromium clients on this machine. One of them, the **client under
test (CUT)**, is pinned to its own CPU cores and measured over fixed windows.
The output is a JSON of KPIs and one scalar score, so the same run can answer
"is this change lighter?" by hand or inside an automated keep/discard loop.

## Run it

```sh
yarn build                                    # the rig serves the production build
docker compose -f scripts/perf/backend/compose.yml up -d --wait
node scripts/perf/run.mjs --scenario group4 --out /tmp/base.json
# change something, yarn build, then
node scripts/perf/run.mjs --scenario group4 --out /tmp/candidate.json
node scripts/perf/compare.mjs /tmp/base.json /tmp/candidate.json
```

`--stack` starts and stops the backend itself, also when the run fails early.
A run takes about three minutes: ~30 s to create the room and join, 20 s
warm-up, three 45 s windows. The backend's nginx serves `dist/` on the host's
port 443 (`127.0.0.1` only), so nothing else may listen there, such as the
repository's own dev backend. Set `ORISO_PERF_DIST` to serve another build
(for an A/B of two builds without rebuilding in between). The rig uses
Playwright's Chromium, else `/opt/pw-browsers/chromium`; `ORISO_PERF_CHROME`
points it at another binary. The backend images are pinned to the digests CI
uses (`backend/ci-two-party.override.yml`).

For a quick look before a full call, `page-bench.mjs` measures any page alone
for ten seconds (whole-browser CPU, main thread, GPU process); `--media` gives
it a fake camera, so a backdrop can be priced behind live video tiles:

```sh
node scripts/perf/page-bench.mjs --media a.html b.html
```

## Scenarios and options

| option                                      | default                 | meaning                                                                                                                                                                                                                                                                         |
| ------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--scenario`                                | `group4`                | `one2one`, `group3`, `group4`, `group6`                                                                                                                                                                                                                                         |
| `--call`                                    | `video`                 | `audio` for an audio call                                                                                                                                                                                                                                                       |
| `--motif`                                   | `fluss`                 | backdrop preset (`orisoAtmosphere`)                                                                                                                                                                                                                                             |
| `--dpr`                                     | `1`                     | the CUT's device pixel ratio (`2` = retina laptop)                                                                                                                                                                                                                              |
| `--width`/`--height`                        | `1440`/`900`            | the CUT's viewport                                                                                                                                                                                                                                                              |
| `--blur`                                    | off                     | start with background blur (`backgroundBlur=true`)                                                                                                                                                                                                                              |
| `--params`                                  |                         | more call URL parameters, `a=b&c=d`                                                                                                                                                                                                                                             |
| `--ablate`                                  |                         | switch work off in the CUT to price it: `backdrop`, `backdrop-still`, `stats`, `rageshake`, `audioctx` (every AudioContext held suspended) (comma list)                                                                                                                         |
| `--repeats`/`--window`/`--warmup`           | `3`/`45`/`20`           | measuring windows (seconds)                                                                                                                                                                                                                                                     |
| `--cut-cpus`/`--peer-cpus`/`--backend-cpus` | 3 of 4 cores to the CUT | `taskset` lists                                                                                                                                                                                                                                                                 |
| `--cut-fps`/`--peer-fps`                    | `30`/`15`               | fake camera frame rate                                                                                                                                                                                                                                                          |
| `--peer-capture`                            | `640x360`               | peers' camera size (`""` = the app's 1280x720)                                                                                                                                                                                                                                  |
| `--peers-watch`                             | `cut`                   | peers decode only the CUT's video (`all` = full mesh)                                                                                                                                                                                                                           |
| `--e2ee`                                    | `shared`                | `per-participant`: ORISO's media keys over Matrix to-device messages instead of the link's shared password                                                                                                                                                                      |
| `--late-joins`                              | `0`                     | the call runs one person short; after the windows a fresh person (new device, new keys) joins N times and leaves again. From their click on "Join": seconds until the CUT shows their first decrypted frame, and until they show the CUT's (`lateJoins`, not part of the score) |
| `--profile`                                 |                         | write a JS CPU profile of one extra window; top functions go into the JSON                                                                                                                                                                                                      |
| `--screenshot`                              |                         | the CUT's screen after the windows                                                                                                                                                                                                                                              |
| `--record`                                  |                         | a video of the CUT's screen for the whole run, into this directory (evidence only: recording costs CPU)                                                                                                                                                                         |
| `--share`                                   | off                     | Peer 1 shares a synthetic 1280x720 slide; it reaches the CUT at a few fps, since screen-share encoding favours detail over motion                                                                                                                                               |
| `--filmstrip`                               |                         | `"<seconds>,<frames>"`, with `--screenshot`: after the windows, CSS animations run 20 times faster and that many screenshots cover that many seconds of animation time, so slow motion shows as stills                                                                          |
| `--stack`                                   | off                     | start the backend before the run and stop it after, however the run ends                                                                                                                                                                                                        |

## What is measured (all for the CUT)

- `browserCpuPct` — whole-browser CPU, % of one core, from `/proc` over the
  whole Chromium process tree; split by process type and by thread name.
- `mainThread` — busy % (CDP `Performance.getMetrics` `TaskDuration`), script,
  layout and style %, long tasks and long animation frames per minute.
- `webrtc` — per simulcast layer: size, fps, kbps, encode ms per frame,
  `qualityLimitationReason` and time per reason; per received stream: size,
  fps, decode ms per frame, frames dropped, freezes.
- `loops` — `requestAnimationFrame`, timer callbacks, React commits, console
  calls, IndexedDB writes and `getStats` calls per second.
- `heap` — JS heap used and its change per window, DOM nodes.
- `peersCpuPct` — the peers' browser, for context.

## The score

`score.value` is the CUT's whole-browser CPU, mean over the windows, lower is
better; `score.stdev` is the window-to-window noise. It is `null` when a guard
failed, so a "faster" build that broke the call can never win:

- the CUT used more than 85 % of its cores (a starved client spends any saving
  on frames it used to skip, so its CPU stops meaning anything),
- fewer remote videos than expected arrived at a usable frame rate,
- the CUT sent its own video below 80 % of its camera frame rate.

`compare.mjs --json ref.json cand.json` prints `{ keep, deltaPoints,
noisePoints, significant, reason }`: keep when both runs are valid and the
candidate is lower by more than the noise. It exits with 1 when the reference
itself is invalid, since then nothing can be judged.

**Noise.** Windows of one call agree within 1-3 % (sd 0.5-4.8 points at
~195 %). Two fresh calls of the same build differ more, up to ~12 points,
almost all of it the CUT's own VP8 encoder (libvpx settles on a different
speed per call: 320-450 ms of CPU a second for the same picture).
`summary.browserCpuExclEncodePct` takes the encoder out and brings the
call-to-call spread down to about ±4 points. `compare.mjs` therefore judges
on that number and treats a difference as noise unless it exceeds both 4
points (`--floor`) and two pooled window standard deviations. A change that
touches encoding needs the whole-browser number and several calls per build;
so does a decision on a smaller effect.

## Known limits

- **No GPU.** Chromium rasterises and composites in software here, so canvas
  and compositing costs are higher than on a laptop with a working GPU, and
  absolute numbers are not laptop numbers. Compare deltas.
- **Four cores** fit four clients only because the peers are light: they film
  640x360 at 15 fps and decode only the CUT. The CUT therefore receives
  360p at 15 fps; on a real call it would decode more.
- **Fake media.** Chromium's test pattern, not a face: encoders find it
  easier than real video.
- **Delayed events are off** in the rig's Synapse (see
  `backend/homeserver.yaml`): this Synapse refuses the js-sdk's
  unauthenticated restart. A running call's CPU does not depend on it.
- E2EE defaults to the standalone app's shared-key (password) E2EE; ORISO's
  per-participant keys need `--e2ee per-participant` (the rig encrypts the
  room and drops the password from the link).
