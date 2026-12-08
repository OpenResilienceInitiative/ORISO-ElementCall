/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  Observable,
  distinctUntilChanged,
  fromEvent,
  map,
  of,
  scan,
  startWith,
} from "rxjs";

import { type EmphasisParams } from "./speakerEmphasis";

/**
 * How much of the speaker emphasis a device can afford.
 *
 * The product owner's rule for B15: when the computer cannot keep up, the
 * emphasis gets simpler, down to the outline alone. Measured in the B6 rig
 * without a GPU, the three steps cost:
 *
 *   full     the tuned values: grow, hold, settle, afterglow
 *   simple   grow, settle back in about a second, no afterglow; as cheap
 *            as today's layout-driven growth even on the old pond
 *   outline  no growth at all, only the speaking outline; 5 % less CPU
 *            than today
 *
 * The same idea as the backdrop's levels (B5, #229), so a struggling call
 * calms down everywhere at once.
 */
export type EmphasisLevel = "full" | "simple" | "outline";

/** The tuned values, simplified for a level. */
export function paramsForLevel(
  level: EmphasisLevel,
  params: EmphasisParams,
): EmphasisParams {
  if (level === "full") return params;
  const simple: EmphasisParams = {
    ...params,
    afterglow: 0,
    decayMs: Math.min(params.decayMs, 1200),
    settleMs: Math.min(params.settleMs, 1200),
    releaseMs: Math.min(params.releaseMs, 800),
  };
  return level === "simple" ? simple : { ...simple, growFactor: 1 };
}

/**
 * When the page counts as straining: long tasks (50 ms or more on the main
 * thread) in one window. 20 in 30 s is a page blocked about once every one
 * and a half seconds — far past a healthy call (#229: 0 a minute, the old
 * pond: 400) and well before one that stutters.
 */
export const STRAIN_WINDOW_MS = 30_000;
export const STRAIN_LONG_TASKS = 20;
/** The first seconds of a call are busy by nature: joining, decoding keys. */
export const STRAIN_WARMUP_MS = 20_000;

/**
 * One step down for every window that strained, never back up.
 *
 * Stepping back up when the load eases is what makes a stage flicker
 * between two looks; the backdrop's rule (B5) does the same.
 */
export function nextLevel(
  level: EmphasisLevel,
  longTasksInWindow: number,
): EmphasisLevel {
  if (longTasksInWindow < STRAIN_LONG_TASKS) return level;
  return level === "full" ? "simple" : "outline";
}

/**
 * The level for this page, from its long tasks.
 *
 * `windows$` emits the number of long tasks in each finished window after
 * the warm-up; `longTaskWindows$` is the browser's, and tests pass their
 * own. Where the browser cannot observe long tasks, the level stays full.
 */
export function emphasisLevel$(
  windows$: Observable<number> = longTaskWindows$(),
): Observable<EmphasisLevel> {
  return windows$.pipe(
    scan(nextLevel, "full" as EmphasisLevel),
    startWith("full" as EmphasisLevel),
    distinctUntilChanged(),
  );
}

/** Long tasks per window, after the warm-up, as the browser reports them. */
export function longTaskWindows$(): Observable<number> {
  if (
    typeof PerformanceObserver === "undefined" ||
    !PerformanceObserver.supportedEntryTypes?.includes("longtask")
  )
    return of();
  return new Observable<number>((subscriber) => {
    const started = performance.now();
    let count = 0;
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        if (entry.startTime - started >= STRAIN_WARMUP_MS) count++;
    });
    observer.observe({ type: "longtask", buffered: false });
    const timer = setInterval(() => {
      if (performance.now() - started < STRAIN_WARMUP_MS) return;
      subscriber.next(count);
      count = 0;
    }, STRAIN_WINDOW_MS);
    return (): void => {
      observer.disconnect();
      clearInterval(timer);
    };
  });
}

/**
 * Whether anybody can see the page.
 *
 * A phone whose screen went off, or a tab behind another, still runs the
 * call; nothing about who is speaking needs drawing there, so the emphasis
 * stops altogether and picks up where the conversation is when it shows.
 */
export function pageVisible$(): Observable<boolean> {
  if (typeof document === "undefined") return of(true);
  return fromEvent(document, "visibilitychange").pipe(
    map(() => document.visibilityState !== "hidden"),
    startWith(document.visibilityState !== "hidden"),
    distinctUntilChanged(),
  );
}
