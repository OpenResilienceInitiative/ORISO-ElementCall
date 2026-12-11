/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
  GROUP_DEFAULTS,
  type GroupState,
  INITIAL_GROUP,
  arrangeRows,
  groupFields,
  memberWeights,
  settleWeights,
  stepGroup,
  zoneShare,
} from "./conversationGroup";

const P = GROUP_DEFAULTS;
const IDS = Array.from({ length: 12 }, (_, i) => `p${i}`);

/** Plays [id, from, to] speech and steps every 250 ms up to `until`. */
function play(
  speech: [string, number, number][],
  until: number,
  ids = IDS,
): GroupState {
  let state = INITIAL_GROUP;
  for (let t = 0; t <= until; t += 250) {
    const speaking = new Map(
      ids.map((id) => [
        id,
        speech.some(([who, a, b]) => who === id && a <= t && t < b),
      ]),
    );
    state = stepGroup(state, t, speaking, P);
  }
  return state;
}

describe("stepGroup", () => {
  it("does not take anybody in for an interjection", () => {
    expect(play([["p1", 0, 500]], 2000).members).toEqual([]);
  });

  it("takes a person in after about joinMs of speech", () => {
    expect(play([["p1", 0, 1250]], 1250).members).toEqual([]);
    expect(play([["p1", 0, 1750]], 1750).members).toEqual(["p1"]);
  });

  it("fades a share by half over the half-life", () => {
    const s = play([["p1", 0, 4000]], 4000 + P.halfLifeMs);
    const at4 = play([["p1", 0, 4000]], 4000).share.get("p1")!;
    expect(s.share.get("p1")! / at4).toBeCloseTo(0.5, 2);
  });

  it("lets a member go once their share has faded", () => {
    const s = play([["p1", 0, 3000]], 3000 + 4 * P.halfLifeMs);
    expect(s.members).toEqual([]);
  });

  it("keeps members in the order they joined", () => {
    const s = play(
      [
        ["p5", 0, 3000],
        ["p2", 4000, 7000],
        ["p9", 8000, 11000],
      ],
      12000,
    );
    expect(s.members).toEqual(["p5", "p2", "p9"]);
  });

  it("lets the smallest share go when a fifth person talks at length", () => {
    const s = play(
      [
        ["p1", 0, 2000],
        ["p2", 2000, 6000],
        ["p3", 6000, 10000],
        ["p4", 10000, 14000],
        ["p5", 14000, 20000],
      ],
      20000,
    );
    expect(s.members).toHaveLength(P.maxMembers);
    expect(s.members).not.toContain("p1");
    expect(s.members).toContain("p5");
  });
});

describe("memberWeights", () => {
  it("grows a newcomer with a long contribution and shrinks the earlier ones", () => {
    const speech: [string, number, number][] = [
      ["p1", 0, 4000],
      ["p2", 4000, 8000],
      ["p3", 8000, 12000],
    ];
    const early = memberWeights(play(speech, 10000), P);
    const late = memberWeights(play(speech, 12000), P);
    expect(late.get("p3")!).toBeGreaterThan(early.get("p3")!);
    expect(late.get("p1")!).toBeLessThan(early.get("p1")!);
  });

  it("never gives a quiet member less than the floor of an even split", () => {
    const s = play(
      [
        ["p1", 0, 2000],
        ["p2", 2000, 30000],
      ],
      30000,
    );
    const w = memberWeights(s, P);
    expect(w.get("p1")!).toBeGreaterThanOrEqual(P.memberFloor);
  });
});

describe("zoneShare", () => {
  it("grows with the group, up to its cap", () => {
    expect(zoneShare(0, P)).toBe(0);
    expect(zoneShare(1, P)).toBe(P.zoneOne);
    expect(zoneShare(3, P)).toBeCloseTo(P.zoneOne + 2 * P.zoneStep);
    expect(zoneShare(10, P)).toBe(P.zoneMax);
  });
});

describe("groupFields", () => {
  const RECT = { x: 0, y: 0, w: 1200, h: 700 };
  const area = (c: { w: number; h: number }): number => c.w * c.h;

  it("places everybody once, inside the stage, without overlaps", () => {
    const members = ["p3", "p7", "p1"];
    const cells = groupFields(
      IDS,
      members,
      new Map(members.map((id) => [id, 1])),
      RECT,
      P,
    );
    expect(cells.map((c) => c.id).sort()).toEqual([...IDS].sort());
    for (const c of cells) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x + c.w).toBeLessThanOrEqual(RECT.w);
      expect(c.y + c.h).toBeLessThanOrEqual(RECT.h);
    }
    const total = cells.reduce((t, c) => t + area(c), 0);
    expect(total).toBeCloseTo(RECT.w * RECT.h, -2);
  });

  it("gives the group the zone and the listeners equal fields beside it", () => {
    const members = ["p3", "p7", "p1"];
    const cells = groupFields(
      IDS,
      members,
      new Map(members.map((id) => [id, 1])),
      RECT,
      P,
    );
    const zone = cells.filter((c) => members.includes(c.id));
    const rest = cells.filter((c) => !members.includes(c.id));
    const zoneArea = zone.reduce((t, c) => t + area(c), 0);
    expect(zoneArea / (RECT.w * RECT.h)).toBeCloseTo(zoneShare(3, P), 1);
    // On a wide stage the zone is on the left.
    expect(Math.max(...zone.map((c) => c.x + c.w))).toBeLessThanOrEqual(
      Math.min(...rest.map((c) => c.x)),
    );
    // A member's field is bigger than any listener's.
    expect(Math.min(...zone.map(area))).toBeGreaterThan(
      Math.max(...rest.map(area)),
    );
  });

  it("puts the zone on top on a tall stage", () => {
    const tall = { x: 0, y: 0, w: 390, h: 640 };
    const cells = groupFields(IDS.slice(0, 6), ["p2"], new Map(), tall, P);
    const mine = cells.find((c) => c.id === "p2")!;
    expect(mine.y).toBe(0);
    expect(mine.w).toBe(tall.w);
  });

  it("sizes members by weight", () => {
    const members = ["p1", "p2"];
    const cells = groupFields(
      IDS.slice(0, 6),
      members,
      new Map([
        ["p1", 1.5],
        ["p2", 0.5],
      ]),
      RECT,
      P,
    );
    const a = area(cells.find((c) => c.id === "p1")!);
    const b = area(cells.find((c) => c.id === "p2")!);
    expect(a / b).toBeCloseTo(3, 0);
  });

  it("is an even split when nobody is in the group", () => {
    const cells = groupFields(IDS.slice(0, 4), [], new Map(), RECT, P);
    const areas = cells.map(area);
    expect(Math.max(...areas) / Math.min(...areas)).toBeLessThan(1.05);
  });
});

describe("settleWeights", () => {
  const w = (pairs: [string, number][]): Map<string, number> => new Map(pairs);

  it("keeps the drawn weights while shares only drift", () => {
    const drawn = w([
      ["a", 1],
      ["b", 1],
    ]);
    expect(
      settleWeights(
        drawn,
        w([
          ["a", 1.2],
          ["b", 0.8],
        ]),
        P,
      ),
    ).toBe(drawn);
  });

  it("takes new weights once one moved by minChange", () => {
    const next = w([
      ["a", 1.4],
      ["b", 0.6],
    ]);
    expect(
      settleWeights(
        w([
          ["a", 1],
          ["b", 1],
        ]),
        next,
        P,
      ),
    ).toBe(next);
  });

  it("takes new weights whenever the group changed", () => {
    const next = w([
      ["a", 1],
      ["c", 1],
    ]);
    expect(
      settleWeights(
        w([
          ["a", 1],
          ["b", 1],
        ]),
        next,
        P,
      ),
    ).toBe(next);
  });
});

describe("arrangeRows", () => {
  const area = (c: { w: number; h: number }): number => c.w * c.h;

  it("keeps fields near square: three in a tall zone are two rows, not strips", () => {
    const cells = arrangeRows(
      ["a", "b", "c"],
      { x: 0, y: 0, w: 450, h: 650 },
      () => 1,
    );
    for (const c of cells)
      expect(Math.max(c.w / c.h, c.h / c.w)).toBeLessThan(2.2);
  });

  it("fills its rectangle exactly, in order", () => {
    const rect = { x: 10, y: 20, w: 500, h: 300 };
    const ids = ["a", "b", "c", "d", "e", "f", "g"];
    const cells = arrangeRows(ids, rect, (id) => (id === "c" ? 2 : 1));
    expect(cells.map((c) => c.id)).toEqual(ids);
    expect(cells.reduce((t, c) => t + area(c), 0)).toBe(rect.w * rect.h);
  });
});
