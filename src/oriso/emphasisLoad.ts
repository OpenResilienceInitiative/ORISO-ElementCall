/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  EMPTY,
  Observable,
  type SchedulerLike,
  asyncScheduler,
  distinctUntilChanged,
  fromEvent,
  interval,
  map,
  of,
  scan,
  shareReplay,
  startWith,
  switchMap,
  takeWhile,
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
/**
 * The simple level's timings: a recent speaker settles back within about a
 * second and leaves no afterglow; the variant measured as cost-neutral
 * against today's growth on the old pond (B6 rig, 135 % vs 136 %).
 */
const SIMPLE_SETTLE_MS = 1200;
const SIMPLE_RELEASE_MS = 800;

export function paramsForLevel(
  level: EmphasisLevel,
  params: EmphasisParams,
): EmphasisParams {
  if (level === "full") return params;
  const simple: EmphasisParams = {
    ...params,
    afterglow: 0,
    decayMs: Math.min(params.decayMs, SIMPLE_SETTLE_MS),
    settleMs: Math.min(params.settleMs, SIMPLE_SETTLE_MS),
    releaseMs: Math.min(params.releaseMs, SIMPLE_RELEASE_MS),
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
 * `windows$` emits the number of long tasks in each finished window
 * (`strainWindows$`); tests pass their own. Completes at `outline`: the
 * level never steps back up, so the measuring (an observer, or the
 * stand-in timer) stops there rather than cost the device for nothing.
 */
export function emphasisLevel$(
  windows$: Observable<number> = strainWindows$(
    pageTasks$(pageVisible$()),
    pageVisible$(),
  ),
): Observable<EmphasisLevel> {
  return windows$.pipe(
    scan(nextLevel, "full" as EmphasisLevel),
    startWith("full" as EmphasisLevel),
    distinctUntilChanged(),
    takeWhile((level) => level !== "outline", true),
  );
}

let pageLevel$: Observable<EmphasisLevel> | undefined;

/**
 * The page's level, shared by every layout that asks and kept for the
 * page's lifetime: a layout that is mounted again (a view switch, a screen
 * share starting) finds the level where the call left it instead of
 * starting full again on a device that already proved too slow. Not torn
 * down with the last layout (`refCount: false`): the measuring runs from
 * the first group view until the page closes or the level reaches
 * `outline`, and costs one observer callback per long task, or one timer
 * tick every `TICK_MS` while the page is seen.
 */
export function pageEmphasisLevel$(): Observable<EmphasisLevel> {
  pageLevel$ ??= emphasisLevel$().pipe(
    shareReplay({ bufferSize: 1, refCount: false }),
  );
  return pageLevel$;
}

/**
 * Long tasks per window while the page is seen.
 *
 * Not during the warm-up (joining is busy by nature), not while hidden
 * (nothing is drawn, and the browser throttles the page), and not in the
 * first window after showing again, which is the page catching up.
 */
export function strainWindows$(
  tasks$: Observable<unknown>,
  visible$: Observable<boolean>,
  scheduler: SchedulerLike = asyncScheduler,
): Observable<number> {
  return new Observable<number>((subscriber) => {
    let ignoreUntil = scheduler.now() + STRAIN_WARMUP_MS;
    let visible = true;
    let count = 0;
    const shown = visible$.subscribe((v) => {
      if (v && !visible)
        ignoreUntil = Math.max(ignoreUntil, scheduler.now() + STRAIN_WINDOW_MS);
      visible = v;
      count = 0;
    });
    const tasks = tasks$.subscribe(() => {
      if (visible && scheduler.now() >= ignoreUntil) count++;
    });
    const windows = interval(STRAIN_WINDOW_MS, scheduler).subscribe(() => {
      if (visible && scheduler.now() - STRAIN_WINDOW_MS >= ignoreUntil)
        subscriber.next(count);
      count = 0;
    });
    return (): void => {
      shown.unsubscribe();
      tasks.unsubscribe();
      windows.unsubscribe();
    };
  });
}

/**
 * This page's long tasks, one emission each.
 *
 * Only its own (`name === "self"`): the call runs in the host page's
 * event loop, and the host's work is reported too, as an ancestor's.
 * Where the browser cannot observe long tasks at all (Safari, Firefox,
 * every iOS browser), a timer that comes late by `LATE_TICK_MS` stands in
 * for one: it only fires late when the main thread was busy. It ticks only
 * while the page is seen.
 *
 * The stand-in is the coarser measure, and the same threshold
 * (`STRAIN_LONG_TASKS`) means more strain there: it notices a block of
 * 100 ms or more, where the observer counts every task over 50 ms, and at
 * most one per tick, where the observer counts each. It also cannot tell
 * the host page's work from the call's.
 */
export function pageTasks$(visible$: Observable<boolean>): Observable<number> {
  if (
    typeof PerformanceObserver !== "undefined" &&
    PerformanceObserver.supportedEntryTypes?.includes("longtask")
  )
    return new Observable<number>((subscriber) => {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          if (entry.name === "self") subscriber.next(Date.now());
      });
      observer.observe({ type: "longtask", buffered: false });
      return (): void => observer.disconnect();
    });
  return visible$.pipe(switchMap((v) => (v ? lateTicks$() : EMPTY)));
}

/** How often the stand-in timer ticks, and how late counts as blocked. */
export const TICK_MS = 250;
export const LATE_TICK_MS = 100;

/** A tick each time a `TICK_MS` timer fired `LATE_TICK_MS` late or more. */
export function lateTicks$(): Observable<number> {
  return new Observable<number>((subscriber) => {
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      if (now - last - TICK_MS >= LATE_TICK_MS) subscriber.next(now);
      last = now;
    }, TICK_MS);
    return (): void => clearInterval(timer);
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
