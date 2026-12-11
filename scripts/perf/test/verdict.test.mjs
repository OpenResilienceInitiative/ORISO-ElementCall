/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import assert from "node:assert/strict";
import { test } from "node:test";

import { verdict } from "../lib/verdict.mjs";

/**
 * A run with these whole-browser CPU windows (% of a core) and this much
 * encoder time (ms per second) in each; `valid: false` = a guard failed.
 */
function run(cpu, encodeMsPerSecond, { valid = true } = {}) {
  return {
    score: { value: valid ? 0 : null, invalid: valid ? [] : ["starved"] },
    windows: cpu.map((browserCpuPct, i) => ({
      browserCpuPct,
      webrtc: { send: { encodeMsPerSecond: encodeMsPerSecond[i] } },
    })),
  };
}

test("an encoder that settled faster is not a saving", () => {
  // 180 -> 172 whole-browser, but all of it is the encoder (40 -> 32 % of a
  // core): the same build in a second call. The old rule kept this.
  const v = verdict(
    run([180, 180, 180], [400, 400, 400]),
    run([172, 172, 172], [320, 320, 320]),
  );
  assert.equal(v.deltaPoints, 0);
  assert.equal(v.keep, false);
  assert.equal(v.reason, "within noise");
});

test("a saving outside the encoder larger than 4 points is kept", () => {
  const v = verdict(
    run([180, 181, 179], [400, 400, 400]),
    run([174, 175, 173], [400, 400, 400]),
  );
  assert.equal(v.deltaPoints, -6);
  assert.equal(v.significant, true);
  assert.equal(v.keep, true);
});

test("a saving within the 4-point call-to-call spread is noise", () => {
  const v = verdict(
    run([180, 180, 180], [400, 400, 400]),
    run([177, 177, 177], [400, 400, 400]),
  );
  assert.equal(v.noisePoints, 4);
  assert.equal(v.keep, false);
});

test("windows that scatter widen the noise beyond the floor", () => {
  // sd 10 in each run: noise 2 * 10 = 20 points, so -6 is not enough.
  const v = verdict(
    run([170, 180, 190], [400, 400, 400]),
    run([164, 174, 184], [400, 400, 400]),
  );
  assert.equal(v.noisePoints, 20);
  assert.equal(v.keep, false);
});

test("nothing is kept against an invalid reference", () => {
  const v = verdict(
    run([180, 180, 180], [400, 400, 400], { valid: false }),
    run([150, 150, 150], [400, 400, 400]),
  );
  assert.equal(v.keep, false);
  assert.equal(v.reason, "reference invalid");
});

test("an invalid candidate is never kept, however cheap", () => {
  const v = verdict(
    run([180, 180, 180], [400, 400, 400]),
    run([100, 100, 100], [400, 400, 400], { valid: false }),
  );
  assert.equal(v.keep, false);
  assert.equal(v.reason, "candidate invalid");
});

test("a dearer candidate is reported as such", () => {
  const v = verdict(
    run([170, 170, 170], [400, 400, 400]),
    run([180, 180, 180], [400, 400, 400]),
  );
  assert.equal(v.reason, "dearer");
  assert.equal(v.keep, false);
});
