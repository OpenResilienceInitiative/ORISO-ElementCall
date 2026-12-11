#!/usr/bin/env node
/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Any page, alone, for ten seconds: whole-browser CPU, main-thread busy and
 * GPU-process CPU. The quick loop for backdrop ideas before they go into a
 * call (`run.mjs`).
 *
 *   node scripts/perf/page-bench.mjs a.html b.html ...      # one row each
 *   node scripts/perf/page-bench.mjs --dpr 2 --seconds 15 a.html
 */
import { rmSync } from "node:fs";
import { basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { launchPinned } from "./lib/chromium.mjs";
import { delta, sample } from "./lib/proc.mjs";

const { values: o, positionals: files } = parseArgs({
  allowPositionals: true,
  options: {
    dpr: { type: "string", default: "1" },
    width: { type: "string", default: "1440" },
    height: { type: "string", default: "900" },
    seconds: { type: "string", default: "10" },
    settle: { type: "string", default: "3" },
    cpus: { type: "string", default: "0-2" },
    // Fake camera for pages that put video tiles over a backdrop.
    media: { type: "boolean", default: false },
  },
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (x) => Math.round(x * 10) / 10;
const { browser, pid, work } = await launchPinned(
  "page",
  o.cpus,
  o.media
    ? [
        "--use-fake-ui-for-media-stream",
        "--use-fake-device-for-media-stream=fps=30",
        "--autoplay-policy=no-user-gesture-required",
      ]
    : [],
);
const rows = [];
try {
  for (const file of files) {
    const context = await browser.newContext({
      permissions: o.media ? ["camera"] : [],
      viewport: { width: Number(o.width), height: Number(o.height) },
      deviceScaleFactor: Number(o.dpr),
    });
    const page = await context.newPage();
    // From a file URL: a secure context, so a fake camera works.
    await page.goto(pathToFileURL(resolve(file)).href);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    await sleep(Number(o.settle) * 1000);
    const metric = async () =>
      Object.fromEntries(
        (await cdp.send("Performance.getMetrics")).metrics.map((m) => [
          m.name,
          m.value,
        ]),
      );
    const a = { proc: sample(pid), m: await metric() };
    await sleep(Number(o.seconds) * 1000);
    const b = { proc: sample(pid), m: await metric() };
    const cpu = delta(a.proc, b.proc);
    const row = {
      page: basename(file),
      browserCpuPct: cpu.totalPct,
      mainThreadBusyPct: r1(
        ((b.m.TaskDuration - a.m.TaskDuration) / cpu.seconds) * 100,
      ),
      gpuProcessPct: cpu.byKindPct["gpu-process"] ?? 0,
      page_stats: await page.evaluate(() => globalThis.__orisoScene ?? null),
      videosPlaying: await page.evaluate(
        () =>
          [...document.querySelectorAll("video")].filter(
            (v) => v.videoWidth > 0 && !v.paused,
          ).length,
      ),
    };
    rows.push(row);
    console.error(
      `${row.page.padEnd(34)} browser ${String(row.browserCpuPct).padStart(5)}%  main ${String(row.mainThreadBusyPct).padStart(5)}%  gpu ${String(row.gpuProcessPct).padStart(5)}%  videos ${row.videosPlaying}`,
    );
    await context.close();
  }
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(JSON.stringify(rows, null, 2));
