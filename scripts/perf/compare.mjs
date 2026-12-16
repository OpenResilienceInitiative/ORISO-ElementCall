#!/usr/bin/env node
/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Compare perf rig results. The first file is the reference; every other row
 * shows its change against it and whether that change is larger than the
 * noise (lib/verdict.mjs): browser CPU without the CUT's encoder, which must
 * move by more than 4 points (`--floor`) and more than two pooled window
 * standard deviations.
 *
 *   node scripts/perf/compare.mjs base.json candidate.json [...]
 *   node scripts/perf/compare.mjs --json base.json candidate.json
 *
 * With --json it prints the verdict an automated keep/discard loop needs:
 * { keep, deltaPoints, significant, reason } for each candidate. It exits
 * with 1 when the reference is invalid (a guard failed), since then no
 * candidate can be judged.
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

import { DEFAULT_FLOOR_POINTS, isValid, verdict } from "./lib/verdict.mjs";

const { values: o, positionals: files } = parseArgs({
  allowPositionals: true,
  options: {
    json: { type: "boolean", default: false },
    floor: { type: "string", default: String(DEFAULT_FLOOR_POINTS) },
  },
});
const floorPoints = Number(o.floor);
if (files.length < 1 || !(floorPoints >= 0)) {
  console.error(
    "usage: compare.mjs [--json] [--floor <points>] reference.json [candidate.json ...]",
  );
  process.exit(2);
}
const runs = files.map((f) => ({
  file: f,
  ...JSON.parse(readFileSync(f, "utf8")),
}));
const ref = runs[0];
if (!isValid(ref))
  console.error(
    `reference ${ref.file} is invalid (${(ref.score?.invalid ?? []).join("; ")}): nothing can be kept`,
  );

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

const rows = runs.map((r) => {
  const s = r.summary;
  const w = r.windows;
  const v = r === ref ? null : verdict(ref, r, floorPoints);
  return {
    label: r.label || r.file,
    valid: isValid(r),
    cpu: s.browserCpuPct.mean,
    sd: s.browserCpuPct.stdev,
    xenc: s.browserCpuExclEncodePct,
    v,
    main: s.mainThreadBusyPct,
    renderer: s.rendererPct,
    gpu: s.gpuProcessPct,
    longTasks: s.longTasksPerMin,
    encMs: s.encodeMsPerFrame,
    sendFps: Math.round(
      mean(
        w.map((x) => Math.max(0, ...x.webrtc.send.layers.map((l) => l.fps))),
      ),
    ),
    rxFps: Math.round(mean(w.map((x) => x.webrtc.receive.videoFps))),
    raf: Math.round(mean(w.map((x) => x.loops.rafPerSec)) * 10) / 10,
    heapMB: s.heapUsedMB,
  };
});

if (o.json) {
  console.log(
    JSON.stringify(
      rows.slice(1).map((r) => ({ label: r.label, valid: r.valid, ...r.v })),
      null,
      2,
    ),
  );
} else {
  const head = [
    "label",
    "ok",
    "CPU %",
    "±",
    "excl. enc",
    "Δ pts",
    "noise",
    "verdict",
    "main %",
    "renderer",
    "gpu",
    "longT/min",
    "enc ms/f",
    "send fps",
    "rx fps",
    "rAF/s",
    "heap MB",
  ];
  const body = rows.map((r) =>
    [
      r.label,
      r.valid ? "yes" : "NO",
      r.cpu,
      r.sd,
      r.xenc,
      r.v ? r.v.deltaPoints : "ref",
      r.v ? r.v.noisePoints : "",
      r.v ? r.v.reason : "",
      r.main,
      r.renderer,
      r.gpu,
      r.longTasks,
      r.encMs,
      r.sendFps,
      r.rxFps,
      r.raf,
      r.heapMB,
    ].map(String),
  );
  const width = head.map((h, i) =>
    Math.max(h.length, ...body.map((b) => b[i].length)),
  );
  const line = (cells) =>
    cells
      .map((c, i) => (i ? c.padStart(width[i]) : c.padEnd(width[i])))
      .join("  ");
  console.log(line(head));
  for (const b of body) console.log(line(b));
}
if (!isValid(ref)) process.exitCode = 1;
