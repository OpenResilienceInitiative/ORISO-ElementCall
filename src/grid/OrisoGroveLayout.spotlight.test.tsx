/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Nobody stands under the shared screen.
 *
 * The live test of 22 October photographed the shared screen's box sitting
 * on the corner of a participant's form. The box is a fixed slot pinned to a
 * corner of the stage, drawn in a layer above the forms — upstream's
 * arrangement, kept — while the forms were packed across the whole stage as
 * though that corner were free.
 *
 * This renders the real layout and reads the rectangles it asks for, rather
 * than re-deriving them: a test that repeated the arithmetic would agree
 * with the layout however wrong both were.
 */
import { render } from "@testing-library/react";
import { BehaviorSubject } from "rxjs";
import { describe, expect, it, vi } from "vitest";
import { type ReactNode } from "react";

vi.mock("./Grid", () => ({
  // The grid's own bookkeeping, which needs a Grid around it. Neither does
  // anything this test can observe.
  useUpdateLayout: (): void => {},
  useVisibleTiles: (): void => {},
  SPEAKING_LAYER: 1,
}));

const { makeOrisoGroveLayout } = await import("./OrisoGroveLayout");
const { OrisoViewContext } = await import("../oriso/useOrisoView");

interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const STAGE = { width: 900, height: 620 };

/** A tile model, cut down to what the grove reads off it. */
const tile = (id: string): unknown => ({
  id,
  media$: new BehaviorSubject({
    id,
    userId: `@${id}:oriso.test`,
    displayName$: new BehaviorSubject(`ruhiger Fuchs ${id}`),
    speaking$: new BehaviorSubject(false),
    handRaised$: new BehaviorSubject(null),
    audioEnabled$: new BehaviorSubject(true),
  }),
});

const placedRects = (
  people: number,
  view: "kreis" | "hain" | "felder" | "kacheln",
  sharing: boolean,
): Rect[] => {
  // Keyed by slot, because the test renderer renders twice and a list would
  // come back with every rectangle in it twice over.
  const rects = new Map<string, Rect>();
  const Slot = ({
    id,
    style,
  }: {
    id: string;
    style?: Record<string, number>;
  }): ReactNode => {
    if (style?.insetBlockStart !== undefined)
      rects.set(id, {
        top: style.insetBlockStart,
        bottom: style.insetBlockStart + (style.blockSize ?? 0),
        left: style.insetInlineStart ?? 0,
        right: (style.insetInlineStart ?? 0) + (style.inlineSize ?? 0),
      });
    return null;
  };
  const layout = makeOrisoGroveLayout({
    minBounds$: new BehaviorSubject(STAGE),
  } as never);
  /*
   * Typed by the props this test actually hands it, not as `unknown`.
   *
   * `(props: unknown) => ReactNode` compiles as a value and then fails in
   * JSX, because an `unknown` prop bag gives the element no props to accept
   * — `tsc` reported exactly that while `vitest`, which does not typecheck,
   * ran the file green.
   */
  const Scrolling = layout.scrolling as unknown as (props: {
    ref: null;
    model: unknown;
    Slot: typeof Slot;
  }) => ReactNode;
  const { container } = render(
    <OrisoViewContext value={view}>
      <Scrolling
        ref={null}
        model={{
          grid: Array.from({ length: people }, (_, i) => tile(`p${i}`)),
          spotlight: sharing ? tile("screen") : undefined,
          setVisibleTiles: () => {},
        }}
        Slot={Slot}
      />
    </OrisoViewContext>,
  );
  // The "+N" mark the grove draws for whoever has no place.
  const mark = container.querySelector('[role="img"]');
  drawnMark = mark !== null;
  const text = mark?.textContent ?? "";
  drawnMore = text.startsWith("+") ? Number(text.slice(1)) : 0;
  return [...rects.values()];
};
/** Whether the last `placedRects` drew a "+N" mark, and its count. */
let drawnMark = false;
let drawnMore = 0;

/**
 * The band the shared screen used to occupy in the corner before B11
 * (upstream's 404x233 box at this stage's width).
 */
const band = 233;

const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/*
 * B11 (Frank, 8 Dec 2026): in every group view the shared screen is as big as
 * the stage allows and everybody sits close together beside it (see
 * `sharePlan`). Nobody on the screen, nobody off the stage — at two people
 * and at forty.
 */
describe.each(["kreis", "hain", "felder", "kacheln"] as const)(
  "the %s, while sharing",
  (view) => {
    describe.each([2, 3, 5, 8, 12, 40] as const)("with %i people", (people) => {
      it("makes the screen big and puts nobody on it", () => {
        const rects = placedRects(people, view, true);
        const screen = rects.find((_, i) => i === 0)!;
        // Everybody up to a dozen; with forty on this small stage the
        // quietest are counted in "+N" rather than squeezing the screen,
        // and the drawn people plus that count are everybody.
        if (people <= 12) expect(drawnMore).toBe(0);
        expect(rects.length - 1 + drawnMore).toBe(people);
        // The mark is drawn exactly when somebody has no place.
        expect(drawnMark).toBe(rects.length - 1 < people);
        // At least three quarters of the stage's width, where the corner
        // view gave it well under two thirds; forty people take more, and
        // still leave the screen well over half.
        expect(screen.right - screen.left).toBeGreaterThan(
          STAGE.width * (people > 12 ? 0.55 : 0.75),
        );
        for (const rect of rects) {
          expect(rect.left).toBeGreaterThanOrEqual(0);
          expect(rect.top).toBeGreaterThanOrEqual(0);
          expect(rect.right).toBeLessThanOrEqual(STAGE.width);
          expect(rect.bottom).toBeLessThanOrEqual(STAGE.height);
        }
        for (const rect of rects.slice(1))
          expect(overlaps(rect, screen)).toBe(false);
      });
    });
  },
);

describe("the grove with nothing shared", () => {
  /*
   * Room for a screen is made only when there is something to make it for.
   */
  it("still uses the whole stage", () => {
    const alone = placedRects(5, "hain", false);
    expect(alone).toHaveLength(5);
    expect(Math.min(...alone.map((r) => r.top))).toBeLessThan(band);
  });
});
