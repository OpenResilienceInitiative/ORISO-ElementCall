/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  BehaviorSubject,
  Subject,
  firstValueFrom,
  toArray,
  type Observable,
} from "rxjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STRAIN_LONG_TASKS,
  STRAIN_WARMUP_MS,
  STRAIN_WINDOW_MS,
  emphasisLevel$,
  lateTicks$,
  nextLevel,
  pageTasks$,
  pageVisible$,
  paramsForLevel,
  strainWindows$,
} from "./emphasisLoad";
import { EMPHASIS_DEFAULTS } from "./speakerEmphasis";

describe("paramsForLevel", () => {
  it("keeps the tuned values at full", () => {
    expect(paramsForLevel("full", EMPHASIS_DEFAULTS)).toBe(EMPHASIS_DEFAULTS);
  });

  it("drops the afterglow and the long settle at simple, keeps the growth", () => {
    const p = paramsForLevel("simple", EMPHASIS_DEFAULTS);
    expect(p).toMatchObject({
      afterglow: 0,
      growFactor: EMPHASIS_DEFAULTS.growFactor,
      growDelayMs: EMPHASIS_DEFAULTS.growDelayMs,
    });
    expect(p.decayMs).toBeLessThanOrEqual(1200);
    expect(p.settleMs).toBeLessThanOrEqual(1200);
  });

  it("grows nobody at outline", () => {
    expect(paramsForLevel("outline", EMPHASIS_DEFAULTS).growFactor).toBe(1);
  });
});

describe("nextLevel", () => {
  it("steps down one level per straining window and never back up", () => {
    expect(nextLevel("full", STRAIN_LONG_TASKS - 1)).toBe("full");
    expect(nextLevel("full", STRAIN_LONG_TASKS)).toBe("simple");
    expect(nextLevel("simple", STRAIN_LONG_TASKS)).toBe("outline");
    expect(nextLevel("outline", STRAIN_LONG_TASKS)).toBe("outline");
    expect(nextLevel("simple", 0)).toBe("simple");
  });
});

describe("emphasisLevel$", () => {
  it("starts full and follows the windows down", async () => {
    const windows$ = new Subject<number>();
    const levels = firstValueFrom(emphasisLevel$(windows$).pipe(toArray()));
    windows$.next(3);
    windows$.next(40);
    windows$.next(5);
    windows$.next(25);
    windows$.complete();
    expect(await levels).toEqual(["full", "simple", "outline"]);
  });

  it("stops measuring once there is nothing left to drop", () => {
    // The level never steps back up, so after `outline` the long-task
    // observer, or the stand-in timer, would only cost the device.
    const windows$ = new Subject<number>();
    const seen: string[] = [];
    let done = false;
    emphasisLevel$(windows$).subscribe({
      next: (level) => seen.push(level),
      complete: () => (done = true),
    });
    windows$.next(STRAIN_LONG_TASKS);
    expect(windows$.observed).toBe(true);
    windows$.next(STRAIN_LONG_TASKS);
    expect(seen).toEqual(["full", "simple", "outline"]);
    expect(windows$.observed).toBe(false);
    expect(done).toBe(true);
  });
});

describe("pageVisible$", () => {
  const set = (state: DocumentVisibilityState): void => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => state,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  afterEach(() => set("visible"));

  it("follows the page being hidden and shown", () => {
    const seen: boolean[] = [];
    const sub = pageVisible$().subscribe((v) => seen.push(v));
    set("hidden");
    set("visible");
    sub.unsubscribe();
    expect(seen).toEqual([true, false, true]);
  });
});

describe("strainWindows$ (#231 review)", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "Date",
      ],
    });
  });
  afterEach(() => vi.useRealTimers());

  /** Feeds `n` tasks now. */
  const burst = (tasks$: Subject<number>, n: number): void => {
    for (let i = 0; i < n; i++) tasks$.next(Date.now());
  };

  it("ignores the warm-up, then reports each window", () => {
    const tasks$ = new Subject<number>();
    const visible$ = new BehaviorSubject(true);
    const seen: number[] = [];
    const sub = strainWindows$(tasks$, visible$).subscribe((n) => seen.push(n));
    burst(tasks$, 50); // joining: not counted
    vi.advanceTimersByTime(STRAIN_WINDOW_MS); // window 1 overlaps the warm-up
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(STRAIN_WARMUP_MS);
    burst(tasks$, 7);
    vi.advanceTimersByTime(STRAIN_WINDOW_MS);
    expect(seen.at(-1)).toBe(7);
    sub.unsubscribe();
  });

  it("counts nothing while hidden, nor in the first window after showing", () => {
    const tasks$ = new Subject<number>();
    const visible$ = new BehaviorSubject(true);
    const seen: number[] = [];
    const sub = strainWindows$(tasks$, visible$).subscribe((n) => seen.push(n));
    vi.advanceTimersByTime(STRAIN_WARMUP_MS + STRAIN_WINDOW_MS);
    const before = seen.length;
    visible$.next(false);
    burst(tasks$, 40);
    vi.advanceTimersByTime(STRAIN_WINDOW_MS);
    visible$.next(true);
    burst(tasks$, 40); // catching up after showing
    vi.advanceTimersByTime(STRAIN_WINDOW_MS);
    expect(seen.slice(before).every((n) => n === 0)).toBe(true);
    sub.unsubscribe();
  });
});

describe("pageTasks$ (#231 review)", () => {
  const original = globalThis.PerformanceObserver;
  afterEach(() => {
    globalThis.PerformanceObserver = original;
    vi.useRealTimers();
  });

  it("counts this page's own long tasks only, not the host page's", () => {
    let deliver: ((names: string[]) => void) | undefined;
    class FakeObserver {
      public static supportedEntryTypes = ["longtask"];
      public constructor(
        cb: (list: { getEntries(): { name: string }[] }) => void,
      ) {
        deliver = (names): void =>
          cb({ getEntries: () => names.map((name) => ({ name })) });
      }
      public observe(): void {}
      public disconnect(): void {}
    }
    globalThis.PerformanceObserver =
      FakeObserver as unknown as typeof PerformanceObserver;
    const seen: number[] = [];
    const sub = pageTasks$(new BehaviorSubject(true)).subscribe((t) =>
      seen.push(t),
    );
    deliver!(["self", "same-origin-ancestor", "self", "cross-origin-ancestor"]);
    sub.unsubscribe();
    expect(seen).toHaveLength(2);
  });

  it("falls back to late timer ticks where long tasks cannot be observed", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    class NoLongTasks {
      public static supportedEntryTypes = ["mark", "measure"];
    }
    globalThis.PerformanceObserver =
      NoLongTasks as unknown as typeof PerformanceObserver;
    const visible$ = new BehaviorSubject(true);
    const seen: number[] = [];
    const sub = pageTasks$(visible$).subscribe((t) => seen.push(t));
    vi.advanceTimersByTime(1000); // on time: nothing
    expect(seen).toHaveLength(0);
    vi.setSystemTime(Date.now() + 400); // the main thread was blocked
    vi.advanceTimersByTime(250);
    expect(seen).toHaveLength(1);
    // Hidden: no ticks at all, so a throttled timer is not mistaken for load.
    visible$.next(false);
    vi.setSystemTime(Date.now() + 5000);
    vi.advanceTimersByTime(1000);
    expect(seen).toHaveLength(1);
    sub.unsubscribe();
  });

  it("reports a tick only when it is late", () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const seen: number[] = [];
    const sub = (lateTicks$() as Observable<number>).subscribe((t) =>
      seen.push(t),
    );
    vi.advanceTimersByTime(2000);
    expect(seen).toHaveLength(0);
    sub.unsubscribe();
  });
});
