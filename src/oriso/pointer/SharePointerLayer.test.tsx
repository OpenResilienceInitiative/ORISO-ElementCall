/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BehaviorSubject } from "rxjs";

import { OrisoStageContext } from "../useOrisoIdentities";
import {
  FRESH_NAME_MS,
  POINTER_IDLE_MS,
  SharePointerLayer,
} from "./SharePointerLayer";
import { type PointerChannel, type PointersByShare } from "./PointerChannel";

const SHARE = "@sharer:oriso.org:S";

function rect(width: number, height: number): DOMRect {
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  };
}

function setup({
  pointing = false,
  local = false,
  speakerUserId = null,
  maxPointers,
  constrained,
}: {
  pointing?: boolean;
  local?: boolean;
  speakerUserId?: string | null;
  maxPointers?: number;
  constrained?: boolean;
} = {}): {
  pointers$: BehaviorSubject<PointersByShare>;
  point: ReturnType<typeof vi.fn>;
  tile: HTMLElement;
} {
  const pointers$ = new BehaviorSubject<PointersByShare>(new Map());
  const point = vi.fn();
  const channel = { pointers$, point } as unknown as PointerChannel;
  const { container } = render(
    <OrisoStageContext
      value={{
        identities: new Map([
          [
            "@anna:oriso.org",
            { kind: "initials", bg: "#165E83", ink: "#FFFFFF", initials: "A" },
          ],
        ]),
        parentUrl: null,
        enabled: true,
        pointer: {
          channel,
          pointing,
          displayNameOf: (u: string): string =>
            u === "@anna:oriso.org" ? "Anna Berg" : "Ben Ott",
          ownUserId: "@anna:oriso.org",
          speakerUserId,
          maxPointers,
          constrained,
        },
      }}
    >
      <div data-testid="tile">
        <video data-testid="video" />
        <SharePointerLayer share={SHARE} local={local} />
      </div>
    </OrisoStageContext>,
  );
  const tile = container.querySelector<HTMLElement>('[data-testid="tile"]')!;
  return { pointers$, point, tile };
}

/** jsdom has no PointerEvent; a MouseEvent of that type carries the point. */
function move(target: HTMLElement, clientX: number, clientY: number): void {
  fireEvent(
    target,
    new MouseEvent("pointermove", { bubbles: true, clientX, clientY }),
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      public observe(): void {}
      public disconnect(): void {}
    },
  );
  // An 800×800 tile showing a 16:9 screen: letterboxed, 175px bars.
  // Patched on the prototypes `document` really uses, which in this test
  // environment are not the globals of the same name.
  const videoProto = Object.getPrototypeOf(document.createElement("video"));
  let rectOwner = videoProto;
  while (!Object.hasOwn(rectOwner, "getBoundingClientRect"))
    rectOwner = Object.getPrototypeOf(rectOwner);
  vi.spyOn(rectOwner, "getBoundingClientRect").mockReturnValue(rect(800, 800));
  Object.defineProperty(videoProto, "videoWidth", {
    configurable: true,
    get: () => 1920,
  });
  Object.defineProperty(videoProto, "videoHeight", {
    configurable: true,
    get: () => 1080,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SharePointerLayer", () => {
  it("draws each pointer at its spot on the picture, not on the tile", () => {
    const { pointers$ } = setup();
    act(() =>
      pointers$.next(
        new Map([
          [
            SHARE,
            [
              {
                identity: "@anna:oriso.org:A",
                userId: "@anna:oriso.org",
                x: 0.5,
                y: 0,
                at: 1,
              },
              {
                identity: "@ben:oriso.org:B",
                userId: "@ben:oriso.org",
                x: 1,
                y: 1,
                at: 1,
              },
            ],
          ],
        ]),
      ),
    );
    const [anna, ben] = screen.getAllByTestId("oriso-pointer");
    // Top of the picture is 175px down, below the bar.
    expect(anna.style.transform).toBe("translate(400px, 175px)");
    expect(ben.style.transform).toBe("translate(800px, 625px)");
    expect(within(anna).getByTestId("oriso-pointer-name").textContent).toBe(
      "Anna Berg",
    );
    // Ben is in the bottom-right corner: his name hangs left and up.
    expect(anna.dataset.flipX).toBeUndefined();
    expect(ben.dataset.flipX).toBe("true");
    expect(ben.dataset.flipY).toBe("true");
    // In the person's own ORISO colour.
    expect(anna.style.getPropertyValue("--oriso-pointer-bg")).toBe("#165E83");
    expect(anna.style.getPropertyValue("--oriso-pointer-ink")).toBe("#FFFFFF");
  });

  it("ignores pointers on another share", () => {
    const { pointers$ } = setup();
    act(() =>
      pointers$.next(
        new Map([
          [
            "@other:oriso.org:O",
            [
              {
                identity: "@anna:oriso.org:A",
                userId: "@anna:oriso.org",
                x: 0.5,
                y: 0.5,
                at: 1,
              },
            ],
          ],
        ]),
      ),
    );
    expect(screen.queryByTestId("oriso-pointer")).toBeNull();
  });

  it("fades a pointer that stopped moving, and wakes it when it moves", () => {
    const { pointers$ } = setup();
    const at = (n: number, x: number): void =>
      act(() =>
        pointers$.next(
          new Map([
            [
              SHARE,
              [
                {
                  identity: "@anna:oriso.org:A",
                  userId: "@anna:oriso.org",
                  x,
                  y: 0.5,
                  at: n,
                },
              ],
            ],
          ]),
        ),
      );
    at(1, 0.1);
    const dot = screen.getByTestId("oriso-pointer");
    expect(dot.dataset.idle).toBeUndefined();
    act(() => {
      vi.advanceTimersByTime(POINTER_IDLE_MS);
    });
    expect(dot.dataset.idle).toBe("true");
    at(2, 0.2);
    expect(screen.getByTestId("oriso-pointer").dataset.idle).toBeUndefined();
  });

  it("sends where I point when the switch is on, as a fraction of the picture", () => {
    const { point, tile } = setup({ pointing: true });
    move(tile, 200, 400);
    expect(point).toHaveBeenLastCalledWith(SHARE, { x: 0.25, y: 0.5 });
    // Over the black bar there is nothing to point at.
    move(tile, 200, 50);
    expect(point).toHaveBeenLastCalledWith(SHARE, null);
    fireEvent.pointerLeave(tile);
    expect(point).toHaveBeenLastCalledWith(SHARE, null);
  });

  it("shows me my own dot where I point, and drops it when I leave", () => {
    const { tile } = setup({ pointing: true });
    move(tile, 200, 400);
    const dot = screen.getByTestId("oriso-pointer");
    expect(dot.dataset.mine).toBe("true");
    expect(dot.style.transform).toBe("translate(200px, 400px)");
    expect(within(dot).getByTestId("oriso-pointer-name").textContent).toBe(
      "Anna Berg",
    );
    expect(dot.style.getPropertyValue("--oriso-pointer-bg")).toBe("#165E83");
    fireEvent.pointerLeave(tile);
    expect(screen.queryByTestId("oriso-pointer")).toBeNull();
  });

  it("shows no own dot while the switch is off", () => {
    const { tile } = setup({ pointing: false });
    move(tile, 200, 400);
    expect(screen.queryByTestId("oriso-pointer")).toBeNull();
  });

  it("shows no own dot on my own share", () => {
    const { tile } = setup({ pointing: true, local: true });
    move(tile, 200, 400);
    expect(screen.queryByTestId("oriso-pointer")).toBeNull();
  });

  it("places dots in the tile's own pixels when the tile is scaled", () => {
    // The #2233 live test: the sharer's preview had grown in from scale(0)
    // and every dot sat at ~0.146 of its place, toward the top-left. Here
    // the 800×800 tile is drawn at half size: the client rects say 400×400,
    // its own layout is still 800×800.
    // The prototypes `document` really uses, as in `beforeEach`.
    let sizeOwner = Object.getPrototypeOf(document.createElement("div"));
    while (!Object.hasOwn(sizeOwner, "offsetWidth"))
      sizeOwner = Object.getPrototypeOf(sizeOwner);
    vi.spyOn(sizeOwner, "offsetWidth", "get").mockReturnValue(800);
    let rectOwner = sizeOwner;
    while (!Object.hasOwn(rectOwner, "getBoundingClientRect"))
      rectOwner = Object.getPrototypeOf(rectOwner);
    vi.spyOn(rectOwner, "getBoundingClientRect").mockReturnValue(
      rect(400, 400),
    );
    const { pointers$, point, tile } = setup({ pointing: true });
    act(() =>
      pointers$.next(
        new Map([
          [
            SHARE,
            [
              {
                identity: "@ben:oriso.org:B",
                userId: "@ben:oriso.org",
                x: 0.5,
                y: 0.5,
                at: 1,
              },
            ],
          ],
        ]),
      ),
    );
    // The centre of the picture, in the layer's own 800×800 pixels.
    expect(screen.getByTestId("oriso-pointer").style.transform).toBe(
      "translate(400px, 400px)",
    );
    // And a pointer at the visual centre is the centre of the picture.
    move(tile, 200, 200);
    expect(point).toHaveBeenLastCalledWith(SHARE, { x: 0.5, y: 0.5 });
  });

  it("sends nothing while the switch is off", () => {
    const { point, tile } = setup({ pointing: false });
    move(tile, 200, 400);
    expect(point).not.toHaveBeenCalled();
  });

  it("does not point at my own share", () => {
    const { point, tile } = setup({ pointing: true, local: true });
    move(tile, 200, 400);
    expect(point).not.toHaveBeenCalled();
  });

  it("is hidden from assistive tech and never takes a click", () => {
    setup();
    const layer = screen.getByTestId("oriso-pointer-layer");
    expect(layer.getAttribute("aria-hidden")).toBe("true");
    const css = readFileSync(
      "src/oriso/pointer/SharePointerLayer.module.css",
      "utf8",
    ).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).toMatch(/\.layer\s*\{[^}]*pointer-events:\s*none/);
    // Reduced motion: no easing and no fade animation.
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.pointer[^{]*\{[^}]*transition:\s*none/,
    );
  });
});

/** One position per person on the shared screen, in the order given. */
function at(
  ...people: [user: string, x: number, y: number][]
): PointersByShare {
  return new Map([
    [
      SHARE,
      people.map(([user, x, y]) => ({
        identity: `@${user}:oriso.org:${user.toUpperCase()}`,
        userId: `@${user}:oriso.org`,
        x,
        y,
        at: 1,
      })),
    ],
  ]);
}

const users = (): (string | undefined)[] =>
  screen.getAllByTestId("oriso-pointer").map((p) => p.dataset.user);

describe("calm pointers (#234)", () => {
  it("names only the speaker, with a ring; the others show their icon", () => {
    const { pointers$ } = setup({ speakerUserId: "@ben:oriso.org" });
    act(() => pointers$.next(at(["anna", 0.2, 0.2], ["ben", 0.4, 0.4])));
    act(() => {
      vi.advanceTimersByTime(FRESH_NAME_MS);
    });
    const [anna, ben] = screen.getAllByTestId("oriso-pointer");
    expect(ben.dataset.named).toBe("true");
    expect(anna.dataset.named).toBeUndefined();
    expect(anna.dataset.fresh).toBeUndefined();
  });

  it("says who a pointer is for a moment after it starts", () => {
    const { pointers$ } = setup();
    act(() => pointers$.next(at(["anna", 0.2, 0.2])));
    const anna = screen.getByTestId("oriso-pointer");
    expect(anna.dataset.fresh).toBe("true");
    act(() => pointers$.next(at(["anna", 0.3, 0.2])));
    act(() => {
      vi.advanceTimersByTime(FRESH_NAME_MS);
    });
    expect(anna.dataset.fresh).toBeUndefined();
  });

  it("draws at most three; a fourth waits until one of them stops", () => {
    const { pointers$ } = setup({ maxPointers: 3 });
    act(() =>
      pointers$.next(
        at(["anna", 0.1, 0.1], ["ben", 0.2, 0.2], ["cem", 0.3, 0.3]),
      ),
    );
    expect(users()).toHaveLength(3);
    // Dana starts while three point: she waits, nobody is swapped out.
    act(() =>
      pointers$.next(
        at(
          ["anna", 0.1, 0.1],
          ["ben", 0.2, 0.2],
          ["cem", 0.3, 0.3],
          ["dana", 0.4, 0.4],
        ),
      ),
    );
    expect(users()).toEqual([
      "@anna:oriso.org",
      "@ben:oriso.org",
      "@cem:oriso.org",
    ]);
    // Anna stops: her slot goes to Dana.
    act(() =>
      pointers$.next(
        at(["ben", 0.2, 0.2], ["cem", 0.3, 0.3], ["dana", 0.4, 0.4]),
      ),
    );
    expect(users()).toEqual([
      "@ben:oriso.org",
      "@cem:oriso.org",
      "@dana:oriso.org",
    ]);
  });

  it("keeps the same three elements while four take turns sending (#240 review)", () => {
    const { pointers$ } = setup({ maxPointers: 3 });
    const order = ["anna", "ben", "cem", "dana"];
    const pos: Record<string, number> = {
      anna: 0.1,
      ben: 0.2,
      cem: 0.3,
      dana: 0.4,
    };
    // The channel lists the last sender last; rotate who sends.
    const send = (last: string): void => {
      pos[last] += 0.01;
      const rest = order.filter((u) => u !== last);
      act(() =>
        pointers$.next(
          at(
            ...[...rest, last].map((u): [string, number, number] => [
              u,
              pos[u],
              0.5,
            ]),
          ),
        ),
      );
    };
    send("dana");
    const first = screen.getAllByTestId("oriso-pointer");
    expect(first).toHaveLength(3);
    for (let i = 0; i < 12; i++) send(order[i % 4]);
    const after = screen.getAllByTestId("oriso-pointer");
    expect(after).toHaveLength(3);
    after.forEach((el, i) => expect(el).toBe(first[i]));
  });

  it("keeps each pointer's element while they take turns moving", () => {
    const { pointers$ } = setup();
    act(() => pointers$.next(at(["anna", 0.1, 0.1], ["ben", 0.2, 0.2])));
    const [anna, ben] = screen.getAllByTestId("oriso-pointer");
    // The channel moves whoever moved last to the end of its list.
    act(() => pointers$.next(at(["ben", 0.3, 0.3], ["anna", 0.1, 0.1])));
    const [first, second] = screen.getAllByTestId("oriso-pointer");
    expect(first).toBe(anna);
    expect(second).toBe(ben);
    expect(ben.style.transform).toBe("translate(240px, 310px)");
  });

  it("short of CPU: only the speaker's pointer, without easing", () => {
    const { pointers$ } = setup({
      constrained: true,
      speakerUserId: "@anna:oriso.org",
      maxPointers: 3,
    });
    act(() => pointers$.next(at(["anna", 0.1, 0.1], ["ben", 0.2, 0.2])));
    expect(users()).toEqual(["@anna:oriso.org"]);
    expect(screen.getByTestId("oriso-pointer-layer").dataset.jump).toBe("true");
  });

  it("lets the speaker take a slot when they start, all slots full", () => {
    const { pointers$ } = setup({
      maxPointers: 3,
      speakerUserId: "@dana:oriso.org",
    });
    act(() =>
      pointers$.next(
        at(["anna", 0.1, 0.1], ["ben", 0.2, 0.2], ["cem", 0.3, 0.3]),
      ),
    );
    act(() =>
      pointers$.next(
        at(
          ["anna", 0.1, 0.1],
          ["ben", 0.2, 0.2],
          ["cem", 0.3, 0.3],
          ["dana", 0.4, 0.4],
        ),
      ),
    );
    // Dana has the floor: she takes Anna's slot, the least recently active.
    expect(users()).toEqual([
      "@ben:oriso.org",
      "@cem:oriso.org",
      "@dana:oriso.org",
    ]);
  });

  it("short of CPU, the one slot goes to the speaker when they start", () => {
    const { pointers$ } = setup({
      constrained: true,
      speakerUserId: "@anna:oriso.org",
    });
    act(() => pointers$.next(at(["ben", 0.2, 0.2])));
    expect(users()).toEqual(["@ben:oriso.org"]);
    act(() => pointers$.next(at(["ben", 0.2, 0.2], ["anna", 0.1, 0.1])));
    expect(users()).toEqual(["@anna:oriso.org"]);
  });

  it("short of CPU with nobody speaking: the most recent pointer", () => {
    const { pointers$ } = setup({ constrained: true });
    act(() => pointers$.next(at(["anna", 0.1, 0.1], ["ben", 0.2, 0.2])));
    expect(users()).toEqual(["@ben:oriso.org"]);
  });

  it("turns the name inward where it would run off the picture", () => {
    const { pointers$ } = setup();
    // 800px wide: Anna at 600px has 200px to her right, too little.
    act(() => pointers$.next(at(["anna", 0.75, 0.2], ["ben", 0.5, 0.2])));
    const [anna, ben] = screen.getAllByTestId("oriso-pointer");
    expect(anna.dataset.flipX).toBe("true");
    expect(ben.dataset.flipX).toBeUndefined();
  });

  it("stays lit while the same spot keeps arriving", () => {
    const { pointers$ } = setup();
    const spot = (at: number): PointersByShare =>
      new Map([
        [
          SHARE,
          [
            {
              identity: "@anna:oriso.org:A",
              userId: "@anna:oriso.org",
              x: 0.5,
              y: 0.5,
              at,
            },
          ],
        ],
      ]);
    act(() => pointers$.next(spot(1)));
    act(() => {
      vi.advanceTimersByTime(POINTER_IDLE_MS - 100);
    });
    act(() => pointers$.next(spot(2)));
    act(() => {
      vi.advanceTimersByTime(POINTER_IDLE_MS - 100);
    });
    expect(screen.getByTestId("oriso-pointer").dataset.idle).toBeUndefined();
  });

  it("puts the person's icon in the drop, never an empty one", () => {
    const { pointers$ } = setup();
    // Anna published her letters; Ben published nothing.
    act(() => pointers$.next(at(["anna", 0.1, 0.1], ["ben", 0.2, 0.2])));
    const [anna, ben] = screen.getAllByTestId("oriso-pointer");
    expect(within(anna).getByTestId("oriso-person-letters").textContent).toBe(
      "A",
    );
    // The same stand-in a tile gives him: letters from his name.
    expect(within(ben).getByTestId("oriso-person-letters").textContent).toBe(
      "BO",
    );
  });
});
