/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Keep or discard: is a candidate run really cheaper than the reference?
 *
 * The verdict uses the CUT's browser CPU without its own VP8 encoder. Two
 * fresh calls of the same build differ by up to ~12 points in whole-browser
 * CPU, almost all of it the encoder (libvpx settles on a different speed per
 * call); without it the spread is about ±4 points. A difference counts only
 * when it is larger than both that spread (`floorPoints`) and two pooled
 * window standard deviations of the two runs.
 */

export const DEFAULT_FLOOR_POINTS = 4;

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const stdev = (xs) =>
  xs.length < 2
    ? 0
    : Math.sqrt(
        xs.reduce((s, x) => s + (x - mean(xs)) ** 2, 0) / (xs.length - 1),
      );
const r1 = (x) => Math.round(x * 10) / 10;

/** Whole-browser CPU minus the CUT's encode time, per window (% of a core). */
export function exclEncodeSeries(run) {
  return run.windows.map(
    (w) => w.browserCpuPct - w.webrtc.send.encodeMsPerSecond / 10,
  );
}

/** A run counts only if every guard held (see `score` in run.mjs). */
export const isValid = (run) => run.score?.value !== null;

/**
 * The verdict for one candidate against the reference.
 *
 * `keep` is true only when both runs are valid and the candidate is lower by
 * more than the noise. With an invalid reference nothing can be judged, so
 * `keep` is false and `reason` says why.
 */
export function verdict(ref, cand, floorPoints = DEFAULT_FLOOR_POINTS) {
  const a = exclEncodeSeries(ref);
  const b = exclEncodeSeries(cand);
  const deltaPoints = mean(b) - mean(a);
  const windows = 2 * Math.sqrt((stdev(a) ** 2 + stdev(b) ** 2) / 2);
  const noisePoints = Math.max(windows, floorPoints);
  const significant = Math.abs(deltaPoints) > noisePoints;
  const reason = !isValid(ref)
    ? "reference invalid"
    : !isValid(cand)
      ? "candidate invalid"
      : !significant
        ? "within noise"
        : deltaPoints < 0
          ? "cheaper"
          : "dearer";
  return {
    deltaPoints: r1(deltaPoints),
    deltaPct: r1((deltaPoints / mean(a)) * 100),
    noisePoints: r1(noisePoints),
    significant,
    keep: reason === "cheaper",
    reason,
  };
}
