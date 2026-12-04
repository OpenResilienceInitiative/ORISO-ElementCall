# PROTOTYPE — B3/B4 call start measurements (throwaway)

Throwaway measurement scripts from the B3 (caching) and B4 (join path)
investigation, kept as a primary source. Building site B5 provides the shared
perf rig; reuse that instead of extending these.

- `b3-load.mjs` — opens the embedded call app three times in one persistent
  Chromium profile (cold, warm, warm again) and records bytes, cache hits,
  V8 parse/compile/evaluate time and long tasks. `--cpu 4` throttles the CPU.
- `b4-join.mjs` — a real two-person call against `yarn backend`-style local
  Synapse + lk-jwt-service + LiveKit with fake media; counts token, OpenID,
  Synapse and state requests per join and times click → own audio/video
  sent and visible, and → first remote frame. Scenarios: `happy` (counsellor
  first), `gate` (advice seeker first; the ORISO "call_start_requires_counsellor"
  refusal is simulated), `first` (alone in the call). `--rtt` and
  `--gatewayDelay` emulate network latency and a slow token gateway.
- `b4-detail.mjs` — one run with the full byte list and the content of the
  membership state events; `--blur 1` starts with background blur.
- `Dockerfile.perf` — `Dockerfile.prod` without the Alpine package upgrade
  (unreachable from the measuring container; it does not affect caching).
- `summarise.py` — medians per label. `attribute.cjs` — bytes per package
  in a built chunk via its source map.

The scripts load Playwright from `/opt/node-tools` (the cloud container's
preinstalled copy); change `createRequire` for other machines.
