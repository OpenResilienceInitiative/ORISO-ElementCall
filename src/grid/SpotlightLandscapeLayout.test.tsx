/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Swapping speakers in and out of the spotlight must not re-render the whole
 * spotlight layout (upstream element-hq/element-call#4158): only the
 * spotlight's own slot follows the spotlight media.
 */
import { act, render } from "@testing-library/react";
import { BehaviorSubject, of } from "rxjs";
import { describe, expect, it, vi } from "vitest";
import { type ReactNode } from "react";

vi.mock("./Grid", () => ({
  // The grid's own bookkeeping, which needs a Grid around it. Neither does
  // anything this test can observe.
  useUpdateLayout: (): void => {},
  useVisibleTiles: (): void => {},
}));

const { makeSpotlightLandscapeLayout } =
  await import("./SpotlightLandscapeLayout");

describe("SpotlightLandscapeLayout", () => {
  it("does not re-render the grid when the spotlight media changes", () => {
    const spotlightMedia$ = new BehaviorSubject<unknown[]>([{ id: "a" }]);
    const renders = vi.fn();
    const Slot = ({ id }: { id: string }): ReactNode => {
      renders(id);
      return null;
    };
    const { scrolling: Scrolling } = makeSpotlightLandscapeLayout({
      minBounds$: of({ width: 800, height: 600 }),
      spotlightAlignment$: new BehaviorSubject({
        inline: "end",
        block: "end",
      }),
      pipAlignment$: new BehaviorSubject({ inline: "end", block: "start" }),
    } as never);
    const model = {
      type: "spotlight-landscape",
      spotlight: { media$: spotlightMedia$ },
      grid: [{ id: "a" }, { id: "b" }],
      setVisibleTiles: (): void => {},
    };

    render(
      <Scrolling ref={null} model={model as never} Slot={Slot as never} />,
    );
    const before = renders.mock.calls.length;
    expect(before).toBeGreaterThan(0);

    act(() => spotlightMedia$.next([{ id: "a" }, { id: "b" }]));
    act(() => spotlightMedia$.next([{ id: "b" }]));

    expect(renders.mock.calls.length).toBe(before);
  });
});
