/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parseStat, processType } from "../lib/proc.mjs";

// Fields 3..24 of a stat line: state, ppid, ..., utime (14), stime (15), ...,
// rss (24). Only the ones the rig reads are non-zero.
const tail = (ppid, utime, stime, rss) =>
  [
    "S",
    ppid,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    utime,
    stime,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    rss,
  ].join(" ");

test("reads ppid, CPU ticks and rss from a stat line", () => {
  assert.deepEqual(parseStat(`4242 (chrome) ${tail(4200, 150, 50, 9000)}\n`), {
    comm: "chrome",
    ppid: 4200,
    ticks: 200,
    rssPages: 9000,
  });
});

test("keeps a thread name with spaces and parentheses whole", () => {
  // Chromium names threads like "ThreadPoolForeg" or "Compositor", but a
  // comm can be anything: only the last ")" ends it.
  const s = parseStat(`7 (Media (x) 1) ${tail(1, 3, 4, 5)}`);
  assert.equal(s.comm, "Media (x) 1");
  assert.equal(s.ppid, 1);
  assert.equal(s.ticks, 7);
});

test("parses this process's own stat file", () => {
  const s = parseStat(readFileSync("/proc/self/stat", "utf8"));
  assert.ok(s.ppid > 0);
  assert.ok(Number.isFinite(s.ticks) && s.ticks >= 0);
  assert.ok(s.rssPages > 0);
});

test("tells Chromium's processes apart by their command line", () => {
  const cmd = (...args) => ["/opt/chromium/chrome", ...args].join("\0");
  assert.equal(processType(cmd("--no-sandbox")), "browser");
  assert.equal(processType(cmd("--type=renderer")), "renderer");
  assert.equal(processType(cmd("--type=gpu-process")), "gpu-process");
  assert.equal(
    processType(
      cmd("--type=utility", "--utility-sub-type=audio.mojom.AudioService"),
    ),
    "utility:audio",
  );
  assert.equal(
    processType(
      cmd("--type=utility", "--utility-sub-type=network.mojom.NetworkService"),
    ),
    "utility:network",
  );
  assert.equal(
    processType(cmd("--type=utility", "--utility-sub-type=x.mojom.Other")),
    "utility:other",
  );
});
