/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * A conversation does not re-lay out the stage (B15).
 *
 * Every microphone change used to re-render this layer: the grid's
 * generation went up, the Kreis was planned again (twice: once for the
 * seats, once for the centre) and the speaker's slot changed size. In a
 * scripted group conversation that was about 90 times a minute.
 *
 * This renders the real layout, plays the seeded conversation into the
 * tiles' `speaking$` with the clock in hand, and counts what the layout
 * does. A layer render is counted where the real `useUpdateLayout` bumps
 * the grid's generation — in an effect — so a render React bails out of is
 * not one.
 *
 * Measured on `dev` 9872774 with the same script, for the record:
 *
 *   Kreis, 4 people: 92 renders, 184 plans, 306 slot changes a minute
 *   Kreis, 6 people: 89 renders, 179 plans, 433 slot changes a minute
 *   Hain,  4 people: 92 renders,  92 packs, 368 slot changes a minute
 *   Hain,  6 people: 89 renders,  89 packs, 536 slot changes a minute
 */
import { act, render } from "@testing-library/react";
import { BehaviorSubject, type Observable } from "rxjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ReactNode, useEffect } from "react";

import type * as KreisModule from "../oriso/kreis";
import type * as LayoutModule from "../oriso/layout";
import type * as EmphasisLoadModule from "../oriso/emphasisLoad";
import { type EmphasisLevel } from "../oriso/emphasisLoad";

const counts = { renders: 0, plans: 0, packs: 0 };

vi.mock("./Grid", () => ({
  useUpdateLayout: (): void => {
    useEffect(() => {
      counts.renders++;
    });
  },
  useVisibleTiles: (): void => {},
  SPEAKING_LAYER: 2,
}));
vi.mock("../oriso/kreis", async (original) => {
  const real = await original<typeof KreisModule>();
  return {
    ...real,
    kreisPlan: (
      ...args: Parameters<typeof real.kreisPlan>
    ): ReturnType<typeof real.kreisPlan> => {
      counts.plans++;
      return real.kreisPlan(...args);
    },
  };
});
vi.mock("../oriso/layout", async (original) => {
  const real = await original<typeof LayoutModule>();
  return {
    ...real,
    packShapes: (
      ...args: Parameters<typeof real.packShapes>
    ): ReturnType<typeof real.packShapes> => {
      counts.packs++;
      return real.packShapes(...args);
    },
  };
});

/** The device's load, as the test decides it (`emphasisLoad.ts`). */
const load = {
  level$: new BehaviorSubject<EmphasisLevel>("full"),
  visible$: new BehaviorSubject(true),
};
vi.mock("../oriso/emphasisLoad", async (original) => {
  const real = await original<typeof EmphasisLoadModule>();
  return {
    ...real,
    emphasisLevel$: (): Observable<EmphasisLevel> => load.level$,
    pageVisible$: (): Observable<boolean> => load.visible$,
  };
});

const { makeOrisoGroveLayout } = await import("./OrisoGroveLayout");
const { OrisoPinsContext, OrisoViewContext } =
  await import("../oriso/useOrisoView");
const { OrisoShapeStore, OrisoShapesContext } =
  await import("../oriso/useOrisoShape");
const { conversationScript, scriptIds } =
  await import("../oriso/conversationScript");
const { EMPHASIS_DEFAULTS } = await import("../oriso/speakerEmphasis");

beforeEach(() => {
  load.level$.next("full");
  load.visible$.next(true);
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
afterEach(() => {
  vi.useRealTimers();
});

const MINUTES = 3;

interface Stage {
  speaking: Map<string, BehaviorSubject<boolean>>;
  store: InstanceType<typeof OrisoShapeStore>["emphasis"];
  slotChanges: () => number;
  /** Each slot's area as last laid out, by tile id. */
  areas: () => Map<string, number>;
  /** Moments at which any slot moved or changed size: re-arrangements. */
  layouts: () => number;
  /**
   * Hands the layout a new `grid` array with the same tiles in it, as
   * upstream does whenever its own speaker sorting re-bins somebody.
   */
  rebin: () => void;
}

function stage(
  view: "kreis" | "hain" | "felder",
  people: number,
  {
    sharing = false,
    pinned = [],
  }: { sharing?: boolean; pinned?: string[] } = {},
): Stage {
  const speaking = new Map<string, BehaviorSubject<boolean>>();
  const tiles = scriptIds(people).map((id) => {
    const speaking$ = new BehaviorSubject(false);
    speaking.set(id, speaking$);
    return {
      id,
      media$: new BehaviorSubject({
        id,
        userId: `@${id}:oriso.test`,
        displayName$: new BehaviorSubject(`ruhiger Fuchs ${id}`),
        speaking$,
        handRaised$: new BehaviorSubject(null),
        audioEnabled$: new BehaviorSubject(true),
      }),
    };
  });
  const geometry = new Map<string, string>();
  const areas = new Map<string, number>();
  const moments = new Set<number>();
  let changes = 0;
  const Slot = ({
    id,
    style,
  }: {
    id: string;
    style?: Record<string, number>;
  }): ReactNode => {
    const g = JSON.stringify(style ?? {});
    if (geometry.has(id) && geometry.get(id) !== g) {
      changes++;
      moments.add(Date.now());
    }
    geometry.set(id, g);
    if (style?.inlineSize !== undefined)
      areas.set(id, style.inlineSize * (style.blockSize ?? 0));
    return null;
  };
  const layout = makeOrisoGroveLayout({
    minBounds$: new BehaviorSubject({ width: 1200, height: 760 }),
    spotlightAlignment$: new BehaviorSubject({ block: "end", inline: "end" }),
    pipAlignment$: new BehaviorSubject({ block: "end", inline: "end" }),
  } as never);
  const Scrolling = layout.scrolling as unknown as (props: {
    ref: null;
    model: unknown;
    Slot: typeof Slot;
  }) => ReactNode;
  const shapes = new OrisoShapeStore();
  const store = shapes.emphasis;
  const setVisibleTiles = (): void => {};
  const view$ = (grid: unknown[]): ReactNode => (
    <OrisoShapesContext value={shapes}>
      <OrisoPinsContext value={{ pinned: new Set(pinned), toggle: null }}>
        <OrisoViewContext value={view}>
          <Scrolling
            ref={null}
            model={{
              grid,
              spotlight: sharing ? { id: "screen" } : undefined,
              setVisibleTiles,
            }}
            Slot={Slot}
          />
        </OrisoViewContext>
      </OrisoPinsContext>
    </OrisoShapesContext>
  );
  const { rerender } = render(view$(tiles));
  counts.renders = 0;
  counts.plans = 0;
  counts.packs = 0;
  changes = 0;
  return {
    speaking,
    store,
    slotChanges: () => changes,
    areas: () => areas,
    layouts: () => moments.size,
    rebin: (): void => rerender(view$([...tiles])),
  };
}

/** Plays the script, keeping the clock in step with it. */
function play(s: Stage, people: number, core = people): void {
  let now = 0;
  let n = 0;
  for (const e of conversationScript(people, MINUTES * 60_000, 1, { core })) {
    // Upstream re-bins somebody about once per turn; a new array then.
    if (++n % 7 === 0) act(() => s.rebin());
    act(() => {
      vi.advanceTimersByTime(e.at - now);
    });
    now = e.at;
    act(() => {
      s.speaking.get(e.id)!.next(e.speaking);
    });
  }
  act(() => {
    vi.advanceTimersByTime(5000);
  });
}

describe("a scripted conversation", () => {
  describe.each([4, 6])("with %i people", (people) => {
    it("never re-plans the Kreis or moves a slot in it", () => {
      const s = stage("kreis", people);
      play(s, people);
      expect(counts.plans).toBe(0);
      expect(s.slotChanges()).toBe(0);
    });

    it("re-packs the Hain when the floor passes, not on every sound", () => {
      const s = stage("hain", people);
      play(s, people);
      expect(counts.packs / MINUTES).toBeLessThan(15);
    });
  });
});

describe("a new grid array with the same tiles", () => {
  it("keeps the memory: the floor stays where it was", () => {
    const s = stage("hain", 4);
    act(() => {
      s.speaking.get("p1")!.next(true);
    });
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(counts.packs).toBe(1);
    act(() => s.rebin());
    act(() => {
      vi.advanceTimersByTime(500);
    });
    // Starting over would have dropped p1's floor and re-packed twice.
    expect(counts.packs).toBe(1);
  });

  it("keeps a grown form grown", () => {
    const s = stage("kreis", 4);
    act(() => {
      s.speaking.get("p1")!.next(true);
    });
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    const grown = s.store.get("p1");
    act(() => s.rebin());
    expect(s.store.get("p1")).toBe(grown);
  });
});

describe("the forms' own size", () => {
  it("grows the speaker after the delay, through the store alone", () => {
    const s = stage("kreis", 4);
    act(() => {
      s.speaking.get("p1")!.next(true);
    });
    act(() => {
      vi.advanceTimersByTime(EMPHASIS_DEFAULTS.growDelayMs - 50);
    });
    expect(s.store.get("p1")?.scale ?? 1).toBe(1);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(s.store.get("p1")).toMatchObject({
      scale: EMPHASIS_DEFAULTS.growFactor,
      growing: true,
      durationMs: EMPHASIS_DEFAULTS.growMs,
    });
    expect(counts.plans).toBe(0);
  });

  it("does not grow anybody in the Hain, which re-packs instead", () => {
    const s = stage("hain", 4);
    act(() => {
      s.speaking.get("p1")!.next(true);
    });
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(s.store.get("p1")?.scale).toBe(1);
    expect(counts.packs).toBe(1);
  });
});

describe("under load (emphasisLoad)", () => {
  const speak = (s: Stage, id: string, ms: number): void => {
    act(() => {
      s.speaking.get(id)!.next(true);
    });
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };

  it("does nothing while the page is hidden", () => {
    const s = stage("kreis", 4);
    act(() => load.visible$.next(false));
    const before = s.store.get("p1");
    speak(s, "p1", 3000);
    // Not a single new frame: the entry is the one from before hiding.
    expect(s.store.get("p1")).toBe(before);
    expect(before?.scale ?? 1).toBe(1);
  });

  it("jumps to where the conversation is when the page shows again", () => {
    const s = stage("kreis", 4);
    speak(s, "p1", 3000);
    expect(s.store.get("p1")).toMatchObject({
      scale: EMPHASIS_DEFAULTS.growFactor,
      durationMs: EMPHASIS_DEFAULTS.growMs,
    });
    act(() => load.visible$.next(false));
    act(() => {
      s.speaking.get("p1")!.next(false);
    });
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    act(() => load.visible$.next(true));
    // The first frame after showing again is drawn at once, not animated.
    expect(s.store.get("p1")?.durationMs).toBe(0);
  });

  it("shows only the outline at the lowest level, without re-planning", () => {
    const s = stage("kreis", 4);
    act(() => load.level$.next("outline"));
    speak(s, "p1", 3000);
    expect(s.store.get("p1")?.scale).toBe(1);
    expect(counts.plans).toBe(0);
  });

  it("lets a grown form settle back when the level drops mid-turn", () => {
    const s = stage("kreis", 4);
    speak(s, "p1", 3000);
    expect(s.store.get("p1")?.scale).toBe(EMPHASIS_DEFAULTS.growFactor);
    act(() => load.level$.next("outline"));
    expect(s.store.get("p1")?.scale).toBe(1);
  });
});

describe("while a screen is shared", () => {
  it("lights the outline only: nobody grows", () => {
    const s = stage("kreis", 4, { sharing: true });
    act(() => {
      s.speaking.get("p1")!.next(true);
    });
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(s.store.get("p1")?.scale).toBe(1);
  });
});

describe("the Felder around the conversation group", () => {
  const speak = (s: Stage, id: string, ms: number): void => {
    act(() => {
      s.speaking.get(id)!.next(true);
    });
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };
  const biggest = (s: Stage): string =>
    [...s.areas()].sort((a, b) => b[1] - a[1])[0][0];

  it("starts as an even split", () => {
    const s = stage("felder", 6);
    const areas = [...s.areas().values()];
    expect(Math.max(...areas) / Math.min(...areas)).toBeLessThan(1.3);
  });

  it("gives somebody who talks a field in the speaking wall", () => {
    const s = stage("felder", 6);
    speak(s, "p2", 3000);
    expect(biggest(s)).toBe("p2");
  });

  it("does not move anything for an interjection", () => {
    const s = stage("felder", 6);
    speak(s, "p2", 400);
    act(() => {
      s.speaking.get("p2")!.next(false);
    });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(s.slotChanges()).toBe(0);
  });

  it("keeps a pinned person in the speaking wall", () => {
    const s = stage("felder", 6, { pinned: ["p4"] });
    expect(biggest(s)).toBe("p4");
  });

  it("gives everybody an equal field at the outline level", () => {
    const s = stage("felder", 6);
    act(() => load.level$.next("outline"));
    speak(s, "p2", 3000);
    const areas = [...s.areas().values()];
    expect(Math.max(...areas) / Math.min(...areas)).toBeLessThan(1.3);
  });

  it("re-arranges a few times a minute in a discussion, not on every sound", () => {
    const s = stage("felder", 6);
    play(s, 6, 4);
    // dev re-divided the fields on every microphone change, about 90 a
    // minute with this script.
    expect(s.layouts() / MINUTES).toBeLessThan(15);
  });
});
