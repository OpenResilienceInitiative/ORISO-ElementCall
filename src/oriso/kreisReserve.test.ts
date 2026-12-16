/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { kreisPlan } from "./kreis";

describe("kreisPlan with the room reserved (B15)", () => {
  const STAGE = { width: 1200, height: 760 };

  it("does not depend on who is emphasised", () => {
    const quiet = kreisPlan(5, STAGE, new Set(), { reserve: true });
    const loud = kreisPlan(5, STAGE, new Set([0, 3]), { reserve: true });
    expect(loud).toEqual(quiet);
  });

  it("keeps every seat at its listening size, the emphasised one too", () => {
    const plan = kreisPlan(4, STAGE, new Set([1]), { reserve: true });
    expect(new Set(plan.seats.map((s) => s.size)).size).toBe(1);
  });

  it.each([
    [3, 1.3],
    [4, 1.3],
    [6, 1.3],
    [8, 1.3],
    // The product owner's 1.46 pushed four and five off the stage's top
    // edge before the base gave way to it.
    [4, 1.46],
    [5, 1.46],
    [12, 1.46],
  ])(
    "leaves room for one form grown by the emphasis, %i people at %f",
    (count, emphasis) => {
      const plan = kreisPlan(count, STAGE, new Set(), {
        emphasis,
        reserve: true,
      });
      // The full growth where two grown neighbours fit; a crowded ring grows
      // a little less, but still visibly.
      expect(plan.grow).toBeLessThanOrEqual(emphasis);
      expect(plan.grow).toBeGreaterThan(count <= 6 ? emphasis - 0.01 : 1.15);
      // Grown about its own centre, the form stays on the stage.
      for (const s of plan.seats) {
        const grown = s.size * plan.grow;
        const cx = s.x + s.size / 2;
        const cy = s.y + s.size / 2;
        expect(cx - grown / 2).toBeGreaterThanOrEqual(0);
        expect(cy - grown / 2).toBeGreaterThanOrEqual(0);
        expect(cx + grown / 2).toBeLessThanOrEqual(STAGE.width);
        expect(cy + grown / 2).toBeLessThanOrEqual(STAGE.height);
      }
    },
  );

  // Guard: without `reserve` the plan is dev's, whatever the options say.
  it("guard: plans the same as before when nothing is reserved", () => {
    const set = new Set([1]);
    expect(kreisPlan(4, STAGE, set).seats).toEqual(
      kreisPlan(4, STAGE, set, { emphasis: 1.3 }).seats,
    );
  });
});

describe("kreisPlan with the room reserved: two grown neighbours (#231 review)", () => {
  const STAGES = [
    { width: 1440, height: 700 },
    { width: 1024, height: 700 },
    { width: 390, height: 500 },
  ];
  // Two people talking over each other, or a pinned form next to the
  // speaker: both are grown at once, and neither may cover the other.
  it.each(
    STAGES.flatMap((st) =>
      [3, 4, 5, 6, 7, 8, 10, 12].map((n) => [st, n] as const),
    ),
  )("leaves room for two grown neighbours: %o, %i people", (stage, count) => {
    const plan = kreisPlan(count, stage, new Set(), {
      emphasis: 1.46,
      reserve: true,
    });
    for (let i = 0; i < count; i++) {
      const a = plan.seats[i];
      const b = plan.seats[(i + 1) % count];
      const d = Math.hypot(
        a.x + a.size / 2 - (b.x + b.size / 2),
        a.y + a.size / 2 - (b.y + b.size / 2),
      );
      expect(d).toBeGreaterThanOrEqual(
        (a.size * plan.grow + b.size * plan.grow) / 2,
      );
    }
    expect(plan.grow).toBeGreaterThanOrEqual(1);
    expect(plan.grow).toBeLessThanOrEqual(1.46);
  });

  it("keeps the full growth where there is room for it", () => {
    expect(
      kreisPlan(4, { width: 1440, height: 700 }, new Set(), {
        emphasis: 1.46,
        reserve: true,
      }).grow,
    ).toBeCloseTo(1.46, 2);
  });
});
