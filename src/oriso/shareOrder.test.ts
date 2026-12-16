/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
  EMPTY_SHARE_ORDER,
  type ShareOrder,
  type SharePerson,
  nextShareOrder,
} from "./shareOrder";

/** `n` people p0…p(n-1); some speaking, some with a raised hand. */
const people = (
  n: number,
  speaking: number[] = [],
  hands: number[] = [],
): SharePerson[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    speaking: speaking.includes(i),
    hand: hands.includes(i),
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

  it("keeps the same order array while nobody moves (no extra render)", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(5), 3);
    const first = o.order;
    o = nextShareOrder(o, people(5, [1]), 3);
    expect(o.order).toBe(first);
  });

  it("does not flicker a speaker in and out when the voice flips", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(5), 3);
    o = nextShareOrder(o, people(5, [4]), 3);
    const withSpeaker = o.order;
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
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(40), 35);
    o = nextShareOrder(o, people(40, [], [39]), 35);
    expect(shownOf(o, 35)).toContain("p39");
  });

  it("brings a hidden hand in when the places shrink (phone turned sideways)", () => {
    // Upright: 12 places, the hand at p9 is shown.
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(20, [], [9]), 12);
    expect(shownOf(o, 12)).toContain("p9");
    // Sideways: 5 places. Nobody's activity changes, the hand must stay.
    o = nextShareOrder(o, people(20, [], [9]), 5);
    expect(shownOf(o, 5)).toContain("p9");
  });

  it("lets a raised hand take a speaker's place when all places are active", () => {
    // Two places, both speaking; a hidden hand and a hidden speaker.
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(4), 2);
    o = nextShareOrder(o, people(4, [0, 1, 3], [2]), 2);
    expect(shownOf(o, 2)).toContain("p2");
    expect(shownOf(o, 2)).not.toContain("p3");
  });

  it("lets several hidden people compete: hands first, then speakers", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(8), 3);
    // p5 and p7 speak, p6 raises a hand; places p0..p2 are quiet.
    o = nextShareOrder(o, people(8, [5, 7], [6]), 3);
    expect(new Set(shownOf(o, 3))).toEqual(new Set(["p5", "p6", "p7"]));
    // Now one quiet place, three hidden active: only the hand gets in.
    o = nextShareOrder(EMPTY_SHARE_ORDER, people(6, [0, 1]), 3);
    o = nextShareOrder(o, people(6, [0, 1, 3, 4], [5]), 3);
    expect(shownOf(o, 3)).toContain("p5");
  });

  it("fills a leaver's place in place, so nobody else moves", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(6), 3);
    // p1 leaves; p4 speaks and should take exactly p1's place.
    const left = people(6, [4]).filter((p) => p.id !== "p1");
    o = nextShareOrder(o, left, 3);
    expect(shownOf(o, 3)).toEqual(["p0", "p4", "p2"]);
  });

  it("fills a leaver's place with the next hidden person when nobody is active", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(6), 3);
    o = nextShareOrder(
      o,
      people(6).filter((p) => p.id !== "p0"),
      3,
    );
    expect(shownOf(o, 3)).toEqual(["p3", "p1", "p2"]);
  });

  it("keeps the places of people arriving one by one", () => {
    let o = EMPTY_SHARE_ORDER;
    for (let n = 1; n <= 6; n++) o = nextShareOrder(o, people(n), 3);
    expect(o.order).toEqual(["p0", "p1", "p2", "p3", "p4", "p5"]);
  });

  it("puts a newcomer into the place of somebody who left in the same step", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(3), 3);
    o = nextShareOrder(
      o,
      [
        { id: "p0", speaking: false, hand: false },
        { id: "p2", speaking: false, hand: false },
        { id: "p9", speaking: false, hand: false },
      ],
      3,
    );
    expect(o.order).toEqual(["p0", "p9", "p2"]);
  });

  it("gives up the last place on a tie among quiet people", () => {
    // Nobody shown has ever been active: the bottom-right place goes, the
    // top-left stays.
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(5), 3);
    o = nextShareOrder(o, people(5, [4]), 3);
    expect(shownOf(o, 3)).toEqual(["p0", "p1", "p4"]);
  });

  it("does not react when the same active people only come in another order", () => {
    const o = nextShareOrder(EMPTY_SHARE_ORDER, people(5, [1, 3]), 3);
    const swapped = people(5, [1, 3]);
    [swapped[1], swapped[3]] = [swapped[3], swapped[1]];
    expect(nextShareOrder(o, swapped, 3)).toBe(o);
  });

  it("forgets who left", () => {
    let o = nextShareOrder(EMPTY_SHARE_ORDER, people(3, [1]), 3);
    o = nextShareOrder(
      o,
      people(3).filter((p) => p.id !== "p1"),
      3,
    );
    expect(Object.keys(o.last)).not.toContain("p1");
  });

  it("returns the same object when nothing changed", () => {
    const o = nextShareOrder(EMPTY_SHARE_ORDER, people(5, [1]), 3);
    expect(nextShareOrder(o, people(5, [1]), 3)).toBe(o);
  });
});
