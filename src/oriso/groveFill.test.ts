/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The Hain on the whole stage (Frank, 9 Dec 2026): in a wide window the
 * grove was packed into a square in the middle, "wie so ein Magnet",
 * with the sides empty. It now packs into the stage's own rectangle; the
 * forms stay round, only the arrangement takes the stage's shape.
 */
import { describe, expect, it } from "vitest";

import { groveBox, packGrove, packShapes } from "./layout";

const LAPTOP = { width: 1440, height: 700 };
const PHONE = { width: 390, height: 600 };
const seeds = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => `person ${i}`);
const ones = (n: number): number[] => Array.from({ length: n }, () => 1);

describe("the Hain on the whole stage", () => {
  it("spreads across the width of a wide stage", () => {
    for (const count of [12, 20, 28, 40]) {
      const spots = packGrove(seeds(count), LAPTOP, ones(count));
      const left = Math.min(...spots.map((s) => s.x));
      const right = Math.max(...spots.map((s) => s.x + s.size));
      expect({ count, wide: right - left >= 0.75 * LAPTOP.width }).toEqual({
        count,
        wide: true,
      });
    }
  });

  it("gives the forms more room than the square in the middle did", () => {
    for (const count of [12, 20, 40]) {
      const { box } = groveBox(LAPTOP.width, LAPTOP.height);
      const square = packShapes(seeds(count), box, ones(count));
      const whole = packGrove(seeds(count), LAPTOP, ones(count));
      const mean = (xs: { size: number }[]): number =>
        xs.reduce((s, x) => s + x.size, 0) / xs.length;
      expect({ count, bigger: mean(whole) >= 1.2 * mean(square) }).toEqual({
        count,
        bigger: true,
      });
    }
  });

  it("keeps every form on the stage and off the others", () => {
    for (const stage of [LAPTOP, PHONE])
      for (const count of [4, 6, 12, 20, 28, 40]) {
        const spots = packGrove(seeds(count), stage, ones(count));
        for (const s of spots) {
          expect(s.x).toBeGreaterThanOrEqual(0);
          expect(s.y).toBeGreaterThanOrEqual(0);
          expect(s.x + s.size).toBeLessThanOrEqual(stage.width + 1);
          expect(s.y + s.size).toBeLessThanOrEqual(stage.height + 1);
        }
        let deep = 0;
        for (let i = 0; i < spots.length; i++)
          for (let j = i + 1; j < spots.length; j++) {
            const a = spots[i];
            const b = spots[j];
            const d = Math.hypot(
              a.x + a.size / 2 - (b.x + b.size / 2),
              a.y + a.size / 2 - (b.y + b.size / 2),
            );
            // They abut, as the square grove's do: a sliver, never more.
            if (d < 0.95 * ((a.size + b.size) / 2)) deep++;
          }
        expect({ stage: stage.width, count, deep }).toEqual({
          stage: stage.width,
          count,
          deep: 0,
        });
      }
  });
});
