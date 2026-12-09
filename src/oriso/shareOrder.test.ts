/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
  EMPTY_SHARE_ORDER,
  type ShareOrder,
  nextShareOrder,
} from "./shareOrder";

const people = (
  n: number,
  active: number[] = [],
): {
  id: string;
  active: boolean;
}[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    active: active.includes(i),
  }));

/** Who is shown: the first `shown` of the order. */
const shownOf = (o: ShareOrder, shown: number): string[] =>
  o.order.slice(0, shown);

describe("nextShareOrder (B11, people beside a shared screen)", () => {
  it("keeps the arrival order while nobody hidden speaks", () => {
    const o = nextShareOrder(EMPTY_SHARE_ORDER, people(5), 3);
    expect(o.order).toEqual(["p0", "p1", "p2", "p3", "p4"]);
  });

  it("brings a hidden speaker in by swapping with a quiet place", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(5), 3);
    o = nextShareOrder(o, people(5, [4]), 3);
    expect(shownOf(o, 3)).toContain("p4");
    // Only one place changed: the others did not move.
    const before = ["p0", "p1", "p2"];
    expect(shownOf(o, 3).filter((id, i) => id === before[i])).toHaveLength(2);
  });

  it("does not move anybody who is already shown when they speak", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(5), 3);
    const first = o.order;
    o = nextShareOrder(o, people(5, [1]), 3);
    o = nextShareOrder(o, people(5, [2]), 3);
    o = nextShareOrder(o, people(5), 3);
    expect(o.order).toEqual(first);
  });

  it("does not flicker a speaker in and out when the voice flips", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(5), 3);
    o = nextShareOrder(o, people(5, [4]), 3);
    const withSpeaker = o.order;
    // Quiet again, then speaking again: nobody moves.
    o = nextShareOrder(o, people(5), 3);
    expect(o.order).toEqual(withSpeaker);
    o = nextShareOrder(o, people(5, [4]), 3);
    expect(o.order).toEqual(withSpeaker);
  });

  it("evicts whoever was quiet longest, not a recent speaker", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(6), 3);
    o = nextShareOrder(o, people(6, [0]), 3);
    o = nextShareOrder(o, people(6, [2]), 3);
    o = nextShareOrder(o, people(6), 3);
    // p1 has never spoken: it gives its place to p5.
    o = nextShareOrder(o, people(6, [5]), 3);
    expect(shownOf(o, 3)).toEqual(["p0", "p5", "p2"]);
  });

  it("brings in a hidden raised hand on a desktop's +N (1440x730, 40 people)", () => {
    // 35 shown, five in "+N"; the last one raises a hand.
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(40), 35);
    o = nextShareOrder(o, people(40, [39]), 35);
    expect(shownOf(o, 35)).toContain("p39");
  });

  it("lets new people join at the end and forgets who left", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(3, [1]), 3);
    o = nextShareOrder(
      o,
      [
        { id: "p0", active: false },
        { id: "p2", active: false },
        { id: "p9", active: false },
      ],
      3,
    );
    expect(o.order).toEqual(["p0", "p2", "p9"]);
    expect(Object.keys(o.last)).not.toContain("p1");
  });

  it("returns the same order object when nothing changed", () => {
    const o = nextShareOrder(EMPTY_SHARE_ORDER, people(5, [1]), 3);
    expect(nextShareOrder(o, people(5, [1]), 3)).toBe(o);
  });
});
