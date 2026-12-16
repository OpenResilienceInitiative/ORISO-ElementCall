/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import "./orisoScene.js";

/*
 * The browser features the element reads when its module loads or when it is
 * connected, as stand-ins the tests can drive: the reduced-motion query, a
 * ResizeObserver and the long-task observer. Hoisted, so they are in place
 * before the module is imported.
 */
const page = vi.hoisted(() => {
  const motionListeners = new Set<() => void>();
  const motion = {
    matches: false,
    addEventListener: (_: string, f: () => void): void => {
      motionListeners.add(f);
    },
    removeEventListener: (_: string, f: () => void): void => {
      motionListeners.delete(f);
    },
  };
  globalThis.matchMedia = ((): unknown => motion) as typeof matchMedia;

  const resizeCallbacks = new Set<() => void>();
  globalThis.ResizeObserver = class {
    private readonly cb: () => void;
    public constructor(cb: () => void) {
      this.cb = cb;
    }
    public observe(): void {
      resizeCallbacks.add(this.cb);
    }
    public unobserve(): void {}
    public disconnect(): void {
      resizeCallbacks.delete(this.cb);
    }
  } as unknown as typeof ResizeObserver;

  type Entries = { getEntries: () => object[] };
  const longTaskCallbacks = new Set<(list: Entries) => void>();
  globalThis.PerformanceObserver = class {
    private readonly cb: (list: Entries) => void;
    public constructor(cb: (list: Entries) => void) {
      this.cb = cb;
    }
    public observe(): void {
      longTaskCallbacks.add(this.cb);
    }
    public disconnect(): void {
      longTaskCallbacks.delete(this.cb);
    }
  } as unknown as typeof PerformanceObserver;

  return {
    /** The person switches "reduce motion" on or off in their system. */
    setReducedMotion(on: boolean): void {
      motion.matches = on;
      for (const f of motionListeners) f();
    },
    /** Every ResizeObserver reports, as on layout. */
    resize(): void {
      for (const f of resizeCallbacks) f();
    },
    /** The page reports this many long tasks. */
    longTasks(n: number): void {
      const list = { getEntries: (): object[] => Array.from({ length: n }) };
      for (const f of longTaskCallbacks) f(list);
    },
  };
});

/*
 * The rule that decides how lively the backdrop may be. jsdom has no 2D
 * canvas, so by default nothing is painted; the element still decides its
 * level. The lifecycle tests below switch on a 2D stub (`painting`), so the
 * scene is built, painted and runs its clock. WebGL answers as a hardware GPU unless a case
 * says otherwise with the `no-gpu` attribute.
 *
 * The test setup installs a second jsdom window over the first, and the
 * module registered the element in the realm its globals came from; so the
 * element is made with its own constructor and lives in that realm's
 * document.
 */
type Scene = HTMLElement & { lod: number };

const Ctor = customElements.get("oriso-scene")!;
const realm = (new Ctor() as HTMLElement).ownerDocument;
// The module makes its canvases with the global `document`, which belongs
// to the other window: stub the canvas of every window in play.
const canvases = [
  ...new Set([
    HTMLCanvasElement.prototype,
    realm.defaultView!.HTMLCanvasElement.prototype,
    document.defaultView!.HTMLCanvasElement.prototype,
  ]),
];
const realGetContext = canvases.map((c) => c.getContext);
const hardwareGl = {
  getExtension: (name: string): object | null =>
    name === "WEBGL_debug_renderer_info"
      ? { UNMASKED_RENDERER_WEBGL: 0x9246 }
      : name === "WEBGL_lose_context"
        ? { loseContext: (): void => {} }
        : null,
  getParameter: (): string => "ANGLE (Intel, Mesa Intel UHD Graphics)",
};

/**
 * A 2D context that accepts every drawing call. Gradients are the only
 * return values the scenes use, and the stub serves as its own gradient.
 */
function context2d(): CanvasRenderingContext2D {
  const fields: Record<string | symbol, unknown> = {};
  const ctx: CanvasRenderingContext2D = new Proxy(fields, {
    get: (t, k): unknown => (k in t ? t[k] : (): unknown => ctx),
    set: (t, k, v): boolean => {
      t[k] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return ctx;
}
let painting = false;

beforeAll(() => {
  for (const c of canvases)
    c.getContext = function (type: string) {
      if (type === "webgl") return hardwareGl;
      return type === "2d" && painting ? context2d() : null;
    } as typeof c.getContext;
});
afterAll(() => {
  canvases.forEach((c, i) => (c.getContext = realGetContext[i]));
});
afterEach(() => realm.body.replaceChildren());

const make = (attributes: Record<string, string>): Scene => {
  const el = new Ctor() as Scene;
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  return el;
};

const levelFor = (attributes: Record<string, string>): number => {
  const el = make({ scene: "wald", tone: "light", ...attributes });
  realm.body.append(el);
  return el.lod;
};

describe("how lively the backdrop may be", () => {
  it("is full for two people in the circle on a desktop with a GPU", () => {
    expect(levelFor({ people: "2", layout: "kreis", device: "desktop" })).toBe(
      3,
    );
  });

  it.each([
    ["four people", { people: "4", layout: "kreis" }, 2],
    ["five people and more", { people: "5", layout: "kreis" }, 1],
    ["the Felder", { people: "3", layout: "felder" }, 2],
    ["the Kacheln", { people: "3", layout: "kacheln" }, 1],
    ["the spotlight", { people: "3", layout: "spotlight" }, 1],
    ["a phone", { people: "2", layout: "kreis", device: "phone" }, 1],
    ["no GPU", { people: "2", layout: "kreis", "no-gpu": "" }, 2],
    [
      "a carrier's ceiling",
      { people: "2", layout: "kreis", intensity: "1" },
      1,
    ],
  ])("gets calmer with %s", (_, attributes, level) => {
    expect(levelFor(attributes)).toBe(level);
  });

  it.each([
    ["the call reports CPU pressure", { overloaded: "" }],
    ["the person asked for less motion", { "reduced-motion": "" }],
  ])("stands still when %s", (_, attributes) => {
    expect(levelFor({ people: "2", layout: "kreis", ...attributes })).toBe(0);
  });

  it("takes the strictest of all reasons", () => {
    expect(
      levelFor({
        people: "4",
        layout: "kacheln",
        device: "phone",
        "no-gpu": "",
      }),
    ).toBe(1);
  });

  it("follows a changed head count while the call runs", () => {
    const el = make({ people: "3", layout: "kreis" });
    realm.body.append(el);
    expect(el.lod).toBe(3);
    el.setAttribute("people", "6");
    expect(el.lod).toBe(1);
  });

  it("treats a level that is not a number as no setting", () => {
    expect(levelFor({ people: "2", layout: "kreis", lod: "x" })).toBe(3);
    expect(levelFor({ people: "2", layout: "kreis", intensity: "x" })).toBe(3);
    expect(levelFor({ people: "2", layout: "kreis", lod: "0" })).toBe(0);
  });

  it("says why it chose its level", () => {
    const el = make({ people: "5", layout: "kacheln" });
    let reasons: string[] = [];
    el.addEventListener("lodchange", (e) => {
      reasons = (e as CustomEvent<{ reasons: string[] }>).detail.reasons;
    });
    realm.body.append(el);
    expect(reasons.length).toBeGreaterThan(0);
  });
});

/*
 * What the element does over time: how often it builds, when its clock runs
 * and what it leaves behind. Painted with the 2D stub, on fake timers and a
 * fake animation frame, and with the stand-ins above.
 */
describe("a backdrop in a running call", () => {
  type Stats = { builds?: number; ticks?: number; stepDowns?: string[] };
  const stats = (): Stats =>
    (globalThis as unknown as { __orisoScene: Stats }).__orisoScene;
  let hidden = false;

  beforeEach(() => {
    painting = true;
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "performance",
      ],
    });
    hidden = false;
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    });
  });
  afterEach(() => {
    realm.body.replaceChildren();
    page.setReducedMotion(false);
    vi.useRealTimers();
    painting = false;
    delete (document as { hidden?: boolean }).hidden;
  });

  const lively = { scene: "wald", tone: "light", people: "2", layout: "kreis" };
  const mount = (): Scene => {
    const el = make(lively);
    realm.body.append(el);
    page.resize();
    return el;
  };
  const ticksOver = (ms: number): number => {
    const before = stats().ticks ?? 0;
    vi.advanceTimersByTime(ms);
    return (stats().ticks ?? 0) - before;
  };
  const setHidden = (h: boolean): void => {
    hidden = h;
    document.dispatchEvent(new Event("visibilitychange"));
  };

  it("builds once when it arrives with its attributes in place", () => {
    const before = stats().builds ?? 0;
    // Parsed markup: the element is upgraded with every attribute already
    // set, which reports each of them before it is connected.
    realm.body.innerHTML =
      '<oriso-scene scene="wald" tone="light" people="2" layout="kreis" device="desktop"></oriso-scene>';
    page.resize(); // the observer's first report: the size is unchanged
    vi.advanceTimersByTime(500);
    expect((stats().builds ?? 0) - before).toBe(1);
  });

  it("builds again when its size really changes", () => {
    const el = mount();
    const before = stats().builds ?? 0;
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
      width: 800,
      height: 600,
    } as DOMRect);
    page.resize();
    vi.advanceTimersByTime(500);
    expect((stats().builds ?? 0) - before).toBe(1);
  });

  it("stops its clock while the tab is hidden", () => {
    mount();
    expect(ticksOver(1000)).toBeGreaterThan(5);
    setHidden(true);
    expect(ticksOver(5000)).toBe(0);
    setHidden(false);
    expect(ticksOver(1000)).toBeGreaterThan(5);
  });

  it("leaves no frame or timer behind when it goes away", () => {
    const el = mount();
    vi.advanceTimersByTime(1000);
    el.remove();
    expect(vi.getTimerCount()).toBe(0);
    expect(ticksOver(5000)).toBe(0);
  });

  it("steps down when long tasks pile up after joining", () => {
    const el = mount();
    expect(el.lod).toBe(3);
    // Joining blocks the page whatever the backdrop does: not counted.
    page.longTasks(3);
    expect(el.lod).toBe(3);
    vi.advanceTimersByTime(21_000);
    page.longTasks(3);
    expect(el.lod).toBe(2);
    expect(stats().stepDowns?.at(-1)).toMatch(/^3->2/);
  });

  it("stands still at once when motion is reduced mid-call", () => {
    const el = mount();
    expect(el.lod).toBe(3);
    page.setReducedMotion(true);
    expect(el.lod).toBe(0);
    expect(ticksOver(2000)).toBe(0);
    page.setReducedMotion(false);
    expect(el.lod).toBe(3);
  });

  it("does not replay its intro when motion is allowed again", () => {
    page.setReducedMotion(true);
    const el = mount();
    const root = el.shadowRoot!.querySelector(".root")!;
    page.setReducedMotion(false);
    expect(root.classList.contains("intro")).toBe(false);
  });
});
