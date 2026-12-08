/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Subject, firstValueFrom, toArray } from "rxjs";
import { afterEach, describe, expect, it } from "vitest";

import {
  STRAIN_LONG_TASKS,
  emphasisLevel$,
  nextLevel,
  pageVisible$,
  paramsForLevel,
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
