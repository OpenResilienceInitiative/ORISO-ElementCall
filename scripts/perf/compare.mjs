#!/usr/bin/env node
/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Compare perf rig results. The first file is the reference; every other row
 * shows its change against it and whether that change is larger than the
 * noise (two pooled standard deviations of the window series).
 *
 *   node scripts/perf/compare.mjs base.json candidate.json [...]
 *   node scripts/perf/compare.mjs --json base.json candidate.json
 *
 * With --json it prints the verdict an automated keep/discard loop needs:
 * { keep, deltaPct, significant } for each candidate.
 */
import { readFileSync } from "node:fs";

const args = process.argv
  .slice(2)
  .filter((a, i, all) => a !== "--floor" && all[i - 1] !== "--floor");
const asJson = args[0] === "--json";
const files = asJson ? args.slice(1) : args;
if (files.length < 1) {
  console.error(
    "usage: compare.mjs [--json] reference.json [candidate.json ...]",
  );
  process.exit(2);
}
const runs = files.map((f) => ({
  file: f,
  ...JSON.parse(readFileSync(f, "utf8")),
}));
const ref = runs[0];

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
/*
 * Noise: two pooled window standard deviations, but never less than the
 * spread between two fresh calls of the same build, which the windows of one
 * call do not see (the encoder settles differently per call): measured at
 * about 4 % of the mean on the rig's 4-core machine. Pass --floor <percent>
 * to change it.
 */
const floorArg = process.argv.indexOf("--floor");
const floorPct = floorArg > -1 ? Number(process.argv[floorArg + 1]) : 4;
function noise(a, b) {
  const sa = a.summary.browserCpuPct.stdev;
  const sb = b.summary.browserCpuPct.stdev;
  const windows = 2 * Math.sqrt((sa * sa + sb * sb) / 2);
  return Math.max(windows, (a.summary.browserCpuPct.mean * floorPct) / 100);
}

const rows = runs.map((r) => {
  const s = r.summary;
  const cpu = s.browserCpuPct.mean;
  const d = cpu - ref.summary.browserCpuPct.mean;
  const w = r.windows;
  return {
    label: r.label || r.file,
    valid: r.score.value !== null,
    cpu,
    sd: s.browserCpuPct.stdev,
    deltaPct: Math.round((d / ref.summary.browserCpuPct.mean) * 1000) / 10,
    significant: r === ref ? null : Math.abs(d) > noise(ref, r),
    xenc:
      Math.round(
        mean(
          w.map((x) => x.browserCpuPct - x.webrtc.send.encodeMsPerSecond / 10),
        ) * 10,
      ) / 10,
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

if (asJson) {
  console.log(
    JSON.stringify(
      rows.slice(1).map((r) => ({
        label: r.label,
        valid: r.valid,
        deltaPct: r.deltaPct,
        significant: r.significant,
        keep: r.valid && r.significant && r.deltaPct < 0,
      })),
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
    "Δ %",
    "sig",
    "excl. enc",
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
      r === rows[0] ? "ref" : r.deltaPct,
      r.significant === null ? "" : r.significant ? "yes" : "no",
      r.xenc,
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
