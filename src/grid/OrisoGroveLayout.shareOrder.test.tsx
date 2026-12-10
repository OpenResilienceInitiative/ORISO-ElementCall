/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Who gets a place beside a shared screen, through the real layout (B11).
 *
 * `shareOrder.test.ts` pins the rules; this drives them the way a call does:
 * somebody hidden in "+N" speaks, somebody raises a hand, the stage shrinks
 * (a phone turned sideways) — and reads back which tiles the layout drew.
 */
import { act, render } from "@testing-library/react";
import { BehaviorSubject } from "rxjs";
import { describe, expect, it, vi } from "vitest";
import { type ReactNode } from "react";

vi.mock("./Grid", () => ({
  useUpdateLayout: (): void => {},
  useVisibleTiles: (): void => {},
  SPEAKING_LAYER: 1,
}));

const { makeOrisoGroveLayout } = await import("./OrisoGroveLayout");
const { OrisoViewContext } = await import("../oriso/useOrisoView");

interface Person {
  tile: unknown;
  speaking$: BehaviorSubject<boolean>;
  handRaised$: BehaviorSubject<Date | null>;
}

const person = (id: string): Person => {
  const speaking$ = new BehaviorSubject(false);
  const handRaised$ = new BehaviorSubject<Date | null>(null);
  return {
    speaking$,
    handRaised$,
    tile: {
      id,
      media$: new BehaviorSubject({
        id,
        userId: `@${id}:oriso.test`,
        displayName$: new BehaviorSubject(`ruhiger Fuchs ${id}`),
        speaking$,
        handRaised$,
        audioEnabled$: new BehaviorSubject(true),
      }),
    },
  };
};

/** Render the Felder with a shared screen; return who is drawn, live. */
function renderShare(
  people: Person[],
  bounds$: BehaviorSubject<{ width: number; height: number }>,
): { drawn: () => Set<string> } {
  const drawn = new Set<string>();
  let current = new Set<string>();
  const Slot = ({ id }: { id: string }): ReactNode => {
    if (id !== "spotlight") drawn.add(id);
    return null;
  };
  const layout = makeOrisoGroveLayout({ minBounds$: bounds$ } as never);
  const Scrolling = layout.scrolling as unknown as (props: {
    ref: null;
    model: unknown;
    Slot: typeof Slot;
  }) => ReactNode;
  const model = {
    grid: people.map((p) => p.tile),
    spotlight: person("screen").tile,
    setVisibleTiles: (): void => {},
  };
  const ui = (): ReactNode => (
    <OrisoViewContext value="felder">
      <Scrolling ref={null} model={model} Slot={Slot} />
    </OrisoViewContext>
  );
  const { rerender } = render(ui());
  return {
    drawn: (): Set<string> => {
      drawn.clear();
      rerender(ui());
      current = new Set(drawn);
      return current;
    },
  };
}

describe("places beside a shared screen, in the real layout (B11)", () => {
  // 900x620 with forty people: the Felder list shows 14 and counts the rest.
  const crowd = (): Person[] =>
    Array.from({ length: 40 }, (_, i) => person(`p${i}`));

  it("brings a hidden speaker in and keeps everybody else in place", () => {
    const people = crowd();
    const bounds$ = new BehaviorSubject({ width: 900, height: 620 });
    const view = renderShare(people, bounds$);
    const before = view.drawn();
    expect(before.has("p30")).toBe(false);
    act(() => people[30].speaking$.next(true));
    const after = view.drawn();
    expect(after.has("p30")).toBe(true);
    // Exactly one person made room.
    expect([...before].filter((id) => !after.has(id))).toHaveLength(1);
    // Quiet again: the speaker keeps the place (no flicker).
    act(() => people[30].speaking$.next(false));
    expect(view.drawn().has("p30")).toBe(true);
  });

  it("brings a hidden raised hand in before a hidden speaker", () => {
    const people = crowd();
    const bounds$ = new BehaviorSubject({ width: 900, height: 620 });
    const view = renderShare(people, bounds$);
    act(() => {
      people[35].handRaised$.next(new Date());
      people[36].speaking$.next(true);
    });
    const shown = view.drawn();
    expect(shown.has("p35")).toBe(true);
    expect(shown.has("p36")).toBe(true);
  });

  it("keeps a raised hand shown when the stage shrinks to fewer places", () => {
    const people = crowd();
    const bounds$ = new BehaviorSubject({ width: 900, height: 620 });
    const view = renderShare(people, bounds$);
    act(() => people[12].handRaised$.next(new Date()));
    expect(view.drawn().has("p12")).toBe(true);
    // Sideways phone: one column of five places.
    act(() => bounds$.next({ width: 844, height: 390 }));
    const small = view.drawn();
    expect(small.size).toBeLessThan(10);
    expect(small.has("p12")).toBe(true);
  });
});
