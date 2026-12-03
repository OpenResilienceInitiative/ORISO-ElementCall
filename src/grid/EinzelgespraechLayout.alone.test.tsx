/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The Einzelgespräch while one person waits alone for the other (#210):
 * the circle whole and without a seam, the seam's bars under it with the
 * waiting line, and the circle splitting when the other person arrives.
 */
import { type FC, type Ref, useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { animated } from "@react-spring/web";
import { BehaviorSubject } from "rxjs";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { Grid, type TileProps } from "./Grid";
import { makeEinzelgespraechLayouts } from "./EinzelgespraechLayout";
import { type GridLayout, type OneOnOneLayout } from "../state/layout-types";
import { defaultPipAlignment, defaultSpotlightAlignment } from "./CallLayout";
import { EVEN_SHARE, SEAM_BARS } from "../oriso/einzelgespraech";
import { type OrisoWaiting, OrisoWaitingContext } from "../oriso/waitingAlone";
import { OrisoShapeStore, OrisoShapesContext } from "../oriso/useOrisoShape";

beforeAll(() => {
  // `react-use-measure` refuses to run without one, and jsdom has none.
  const Observer = class {
    public observe(): void {}
    public unobserve(): void {}
    public disconnect(): void {}
  } as unknown as typeof ResizeObserver;
  for (const target of [globalThis, globalThis.window, document.defaultView])
    if (target)
      (target as { ResizeObserver?: unknown }).ResizeObserver ??= Observer;
  // Less motion everywhere here, so the seam is where it is going at once
  // unless a test asks for the sweep.
  window.matchMedia ??= ((): MediaQueryList =>
    ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as Partial<MediaQueryList> as MediaQueryList) as typeof window.matchMedia;
});

const seat = (
  id: string,
): {
  speaking$: BehaviorSubject<boolean>;
  audio$: BehaviorSubject<boolean>;
  tile: {
    id: string;
    media$: BehaviorSubject<{
      id: string;
      speaking$: BehaviorSubject<boolean>;
      audioEnabled$: BehaviorSubject<boolean>;
    }>;
  };
} => {
  const speaking$ = new BehaviorSubject(false);
  const audio$ = new BehaviorSubject(true);
  return {
    speaking$,
    audio$,
    tile: {
      id,
      media$: new BehaviorSubject({ id, speaking$, audioEnabled$: audio$ }),
    },
  };
};

const Tile: FC<TileProps<unknown, HTMLDivElement>> = ({ ref, style }) => (
  <animated.div ref={ref as Ref<HTMLDivElement>} style={style} />
);

const setup = (
  waiting: Partial<OrisoWaiting> = {},
): {
  local: ReturnType<typeof seat>;
  remote: ReturnType<typeof seat>;
  arrive: () => void;
  container: HTMLElement;
  shapes: OrisoShapeStore;
} => {
  const local = seat("local-media");
  const remote = seat("remote-media");
  const layouts = makeEinzelgespraechLayouts({
    minBounds$: new BehaviorSubject({ width: 400, height: 700 }),
    spotlightAlignment$: new BehaviorSubject(defaultSpotlightAlignment),
    pipAlignment$: new BehaviorSubject(defaultPipAlignment),
  });
  const aloneModel = {
    type: "grid",
    grid: [local.tile],
    setVisibleTiles: () => {},
  } as unknown as GridLayout;
  const pairModel = {
    type: "one-on-one",
    remote: remote.tile,
    local: local.tile,
  } as unknown as OneOnOneLayout;
  let arrive = (): void => {};
  const Stage: FC = () => {
    const [alone, setAlone] = useState(true);
    arrive = (): void => setAlone(false);
    return alone ? (
      <Grid model={aloneModel} Layout={layouts.alone.scrolling} Tile={Tile} />
    ) : (
      <Grid model={pairModel} Layout={layouts.pair.scrolling} Tile={Tile} />
    );
  };
  const shapes = new OrisoShapeStore();
  const { container } = render(
    <OrisoShapesContext value={shapes}>
      <OrisoWaitingContext
        value={{ video: false, since: null, inviteRequest: null, ...waiting }}
      >
        <Stage />
      </OrisoWaitingContext>
    </OrisoShapesContext>,
  );
  return {
    local,
    remote,
    arrive: () => act(() => arrive()),
    container,
    shapes,
  };
};

describe("waiting alone in the Einzelgespräch (#210)", () => {
  it("shows the circle whole, without a seam, and says what we wait for", () => {
    const { container } = setup();
    expect(container.querySelector('[data-testid="oriso-seam"]')).toBeNull();
    expect(container.querySelector("clipPath")).toBeNull();
    expect(screen.getByText("Waiting for the other person …")).toBeTruthy();
    const waiting = screen.getByTestId("oriso-waiting");
    expect(waiting.querySelectorAll("[data-bar]")).toHaveLength(
      SEAM_BARS.length,
    );
  });

  it("moves the bars while the person waiting speaks", () => {
    const { local } = setup();
    const waiting = screen.getByTestId("oriso-waiting");
    expect(waiting.dataset.active).toBe("false");
    act(() => local.speaking$.next(true));
    expect(waiting.dataset.active).toBe("true");
    act(() => local.speaking$.next(false));
    expect(waiting.dataset.active).toBe("false");
  });

  it("splits the circle from the edge when the other person arrives", () => {
    const { arrive, container } = setup();
    arrive();
    expect(screen.queryByTestId("oriso-waiting")).toBeNull();
    expect(
      container.querySelector('[data-testid="oriso-seam"]'),
    ).not.toBeNull();
    // The first half starts at nothing and is on its way to half the circle:
    // not drawn straight at the even split.
    const seam = container.querySelector("clipPath path")?.getAttribute("d");
    expect(seam).toMatch(/^M0,0 L0,0 /);
    expect(seam).not.toContain(`L${EVEN_SHARE},0`);
  });

  it("does not split a pair that was never waiting", () => {
    const remote = seat("remote-media");
    const local = seat("local-media");
    const layouts = makeEinzelgespraechLayouts({
      minBounds$: new BehaviorSubject({ width: 400, height: 700 }),
      spotlightAlignment$: new BehaviorSubject(defaultSpotlightAlignment),
      pipAlignment$: new BehaviorSubject(defaultPipAlignment),
    });
    const { container } = render(
      <Grid
        model={
          {
            type: "one-on-one",
            remote: remote.tile,
            local: local.tile,
          } as unknown as OneOnOneLayout
        }
        Layout={layouts.pair.scrolling}
        Tile={Tile}
      />,
    );
    expect(
      container.querySelector("clipPath path")?.getAttribute("d"),
    ).toContain(`L${EVEN_SHARE},0`);
  });

  it("shows a crossed-out microphone instead of still bars while muted", () => {
    const { local } = setup();
    expect(screen.queryByTestId("oriso-waiting-muted")).toBeNull();
    act(() => local.audio$.next(false));
    expect(screen.getByTestId("oriso-waiting-muted")).toBeTruthy();
    expect(screen.getByText("Microphone off")).toBeTruthy();
    const waiting = screen.getByTestId("oriso-waiting");
    expect(waiting.querySelectorAll("[data-bar]")).toHaveLength(0);
    // Speaking into a muted microphone moves nothing.
    act(() => local.speaking$.next(true));
    expect(waiting.dataset.active).toBe("false");
  });

  it("says how long the person has been waiting", () => {
    setup({ since: Date.now() - 125_000 });
    expect(screen.getByTestId("oriso-waiting-since").textContent).toBe(
      "for 2:05",
    );
  });

  it("offers no link to somebody who may not hand it out", () => {
    expect(
      setup().container.querySelector("[data-testid=oriso-waiting-invite]"),
    ).toBeNull();
  });

  it("asks the host for the link from the waiting line", () => {
    const inviteRequest = vi.fn(async () => Promise.resolve({ error: "nope" }));
    setup({ inviteRequest });
    fireEvent.click(screen.getByTestId("oriso-waiting-invite"));
    expect(inviteRequest).toHaveBeenCalledTimes(1);
  });

  it("draws no rim light around the person waiting alone", () => {
    const { shapes } = setup();
    expect(shapes.get("local-media")?.radius).toBe("50%");
    expect(shapes.get("local-media")?.speakingAs).toBeUndefined();
  });

  it("puts my own picture over the stage with my camera on, no circle", () => {
    const { container, shapes } = setup({ video: true });
    const stage = screen.getByTestId("einzelgespraech");
    expect(stage.dataset.video).toBeDefined();
    expect(container.querySelector("[data-speaking]")).toBeNull();
    expect(shapes.get("local-media")).toBeUndefined();
    expect(screen.getByText("Waiting for the other person …")).toBeTruthy();
  });
});
