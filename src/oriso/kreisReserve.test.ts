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

  it("keeps every seat at its listening size", () => {
    const plan = kreisPlan(4, STAGE, new Set(), { reserve: true });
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
      expect(plan.grow).toBeCloseTo(emphasis, 2);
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

  it("plans the same as before when nothing is reserved", () => {
    const set = new Set([1]);
    expect(kreisPlan(4, STAGE, set).seats).toEqual(
      kreisPlan(4, STAGE, set, { emphasis: 1.3 }).seats,
    );
  });
});
