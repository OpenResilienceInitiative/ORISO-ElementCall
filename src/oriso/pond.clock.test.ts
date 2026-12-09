/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The pond wakes a few times a second, not on every display frame, and stops
 * cleanly. jsdom has no canvas, so the 2D context is a stub: what is under
 * test is the clock, not the drawing.
 */
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

type Pond = HTMLElement & {
  frame: () => void;
  step: () => void;
  stop: () => void;
  loop: () => void;
  blurPx: (b: number) => number;
  t: number;
};

const stubContext = (): CanvasRenderingContext2D =>
  new Proxy(
    {},
    {
      get: (_t, key) =>
        key === "createRadialGradient" || key === "createLinearGradient"
          ? (): { addColorStop: () => void } => ({
              addColorStop: (): void => {},
            })
          : (): void => {},
      set: () => true,
    },
  ) as CanvasRenderingContext2D;

let Pond: new () => Pond;

beforeAll(async () => {
  for (const C of new Set([HTMLCanvasElement, window.HTMLCanvasElement]))
    vi.spyOn(C.prototype, "getContext").mockImplementation(
      stubContext as never,
    );
  vi.stubGlobal(
    "ResizeObserver",
    class {
      public observe(): void {}
      public disconnect(): void {}
    },
  );
  await import("./pond.js");
  // The test environment's global registry is not the document's, so the
  // tag is not upgraded by createElement; construct the class directly.
  Pond = customElements.get("oriso-pond") as unknown as new () => Pond;
});

let el: Pond;
const make = (rate?: string): Pond => {
  const p = new Pond();
  p.setAttribute("palette", "fluss");
  if (rate !== undefined) p.setAttribute("rate", rate);
  return p;
};

beforeEach(() => {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
});

afterEach(() => {
  el?.remove();
  vi.useRealTimers();
});

const framesIn = (ms: number): number => {
  const spy = vi.spyOn(el, "frame");
  vi.advanceTimersByTime(ms);
  const n = spy.mock.calls.length;
  spy.mockRestore();
  return n;
};

describe("the pond's clock", () => {
  it("wakes about `rate` times a second, not on every display frame", () => {
    el = make("5");
    document.body.appendChild(el);
    const n = framesIn(2000);
    expect(n).toBeGreaterThanOrEqual(8);
    expect(n).toBeLessThanOrEqual(11);
  });

  it("never wakes less than twice a second", () => {
    el = make("1");
    document.body.appendChild(el);
    const n = framesIn(2000);
    expect(n).toBeGreaterThanOrEqual(3);
    expect(n).toBeLessThanOrEqual(5);
  });

  it("stops completely, including a wake already scheduled", () => {
    el = make("5");
    document.body.appendChild(el);
    vi.advanceTimersByTime(100); // a wake is pending now
    el.stop();
    expect(framesIn(2000)).toBe(0);
  });

  it("resumes smoothly after a long gap instead of jumping", () => {
    el = make("5");
    document.body.appendChild(el);
    vi.advanceTimersByTime(1000);
    el.stop();
    const before = el.t;
    // A minute passes with nothing scheduled, as in a hidden tab.
    vi.advanceTimersByTime(60_000);
    el.step();
    el.stop();
    // At most two wakes' worth (2 / rate seconds), on the doubled clock.
    expect(el.t - before).toBeLessThanOrEqual((2 / 5) * 2 + 1e-9);
  });
});

describe("the pond on resize", () => {
  it("repaints at once while running, not on the next wake", () => {
    el = make("5");
    document.body.appendChild(el);
    const spy = vi.spyOn(el, "frame");
    (el as Pond & { resize: () => void }).resize();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it("repaints once per animation frame while a window is dragged", () => {
    el = make("5");
    document.body.appendChild(el);
    el.stop();
    const p = el as Pond & { resize: () => void; scheduleResize: () => void };
    const spy = vi.spyOn(p, "resize");
    p.scheduleResize();
    p.scheduleResize();
    p.scheduleResize();
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe("the pond's blur on the small canvas", () => {
  it("keeps the original blur size in CSS pixels at every pixel ratio", () => {
    el = make("5");
    document.body.appendChild(el);
    const p = el as Pond & { sx: number; dpr: number };
    p.sx = 0.25;
    p.dpr = 1;
    expect(el.blurPx(16)).toBe(4);
    p.dpr = 2;
    expect(el.blurPx(16)).toBe(2);
  });
});
