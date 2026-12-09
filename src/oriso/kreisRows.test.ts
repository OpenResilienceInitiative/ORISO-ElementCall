/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The Kreis for a larger group (Frank, 9 Dec 2026): not one ring of 24px
 * forms in the middle third of a wide stage, but several rows of seats
 * around the centre, "platzoptimiert um einen Kreis, möglichst
 * kreisförmig". A row may be an open arc where the stage is too low for
 * the whole circle: its seats then sit further to the sides, "weil der
 * Bildschirm es so vorgibt".
 */
import { describe, expect, it } from "vitest";

import { kreisPlan, type KreisSpot } from "./kreis";
import { kreisRows, kreisSeats } from "./kreisRows";
import { haloRoomFor } from "./layout";

const LAPTOP = { width: 1440, height: 700 };
const PHONE = { width: 390, height: 600 };
const COUNTS = [4, 6, 9, 12, 16, 20, 24, 28, 32, 40];

const mid = (s: KreisSpot): { x: number; y: number } => ({
  x: s.x + s.size / 2,
  y: s.y + s.size / 2,
});

describe("the Kreis in rows", () => {
  it("never puts two forms on top of each other", () => {
    for (const stage of [LAPTOP, PHONE])
      for (const count of COUNTS) {
        const { seats } = kreisRows(count, stage);
        let touching = 0;
        for (let i = 0; i < seats.length; i++)
          for (let j = i + 1; j < seats.length; j++) {
            const a = mid(seats[i]);
            const b = mid(seats[j]);
            if (
              Math.hypot(a.x - b.x, a.y - b.y) <
              (seats[i].size + seats[j].size) / 2 - 0.5
            )
              touching++;
          }
        expect({ stage: stage.width, count, touching }).toEqual({
          stage: stage.width,
          count,
          touching: 0,
        });
      }
  });

  it("seats everybody, on the stage, clear of the centre", () => {
    for (const stage of [LAPTOP, PHONE])
      for (const count of COUNTS) {
        const { seats, centre } = kreisRows(count, stage);
        const room = haloRoomFor(stage.width, stage.height);
        expect(seats).toHaveLength(count);
        const c = mid(centre);
        for (const s of seats) {
          expect(s.x).toBeGreaterThanOrEqual(room - 0.5);
          expect(s.y).toBeGreaterThanOrEqual(room - 0.5);
          expect(s.x + s.size).toBeLessThanOrEqual(stage.width - room + 0.5);
          expect(s.y + s.size).toBeLessThanOrEqual(stage.height - room + 0.5);
          const m = mid(s);
          expect(Math.hypot(m.x - c.x, m.y - c.y)).toBeGreaterThanOrEqual(
            centre.size / 2 + s.size / 2 - 0.5,
          );
        }
      }
  });

  it("gives a large group forms at least twice the size one ring could", () => {
    for (const [stage, count] of [
      [LAPTOP, 20],
      [LAPTOP, 28],
      [LAPTOP, 40],
      [PHONE, 16],
      [PHONE, 24],
    ] as const) {
      const ring = kreisPlan(count, stage).seats[0].size;
      const rows = Math.min(
        ...kreisRows(count, stage).seats.map((s) => s.size),
      );
      expect({ stage: stage.width, count, bigger: rows >= 2 * ring }).toEqual({
        stage: stage.width,
        count,
        bigger: true,
      });
    }
  });

  // "Die können in 5, in 6, in 7 Reihen hintereinander sitzen."
  it("seats everybody on at most seven circles around the centre", () => {
    for (const stage of [LAPTOP, PHONE])
      for (const count of COUNTS) {
        const { seats, centre } = kreisRows(count, stage);
        const c = mid(centre);
        const radii: number[] = [];
        for (const s of seats) {
          const m = mid(s);
          const r = Math.hypot(m.x - c.x, m.y - c.y);
          if (!radii.some((q) => Math.abs(q - r) < 3)) radii.push(r);
        }
        expect({ stage: stage.width, count, few: radii.length <= 7 }).toEqual({
          stage: stage.width,
          count,
          few: true,
        });
      }
  });

  it("is symmetric: every seat has its mirror image across the middle", () => {
    for (const stage of [LAPTOP, PHONE])
      for (const count of COUNTS) {
        const { seats } = kreisRows(count, stage);
        const unmatched = seats.filter((s) => {
          const m = mid(s);
          return !seats.some((t) => {
            const n = mid(t);
            return (
              Math.abs(n.x - (stage.width - m.x)) < 2 && Math.abs(n.y - m.y) < 2
            );
          });
        }).length;
        expect({ stage: stage.width, count, unmatched }).toEqual({
          stage: stage.width,
          count,
          unmatched: 0,
        });
      }
  });

  it("is as full above the middle as below it", () => {
    // 12 on a laptop put its two outermost seats both at the top.
    for (const stage of [LAPTOP, PHONE])
      for (const count of COUNTS) {
        const { seats } = kreisRows(count, stage);
        const cy = stage.height / 2;
        const above = seats.filter((s) => mid(s).y < cy - 1).length;
        const below = seats.filter((s) => mid(s).y > cy + 1).length;
        expect({
          stage: stage.width,
          count,
          diff: Math.abs(above - below),
        }).toEqual({ stage: stage.width, count, diff: expect.any(Number) });
        expect(Math.abs(above - below)).toBeLessThanOrEqual(1);
      }
  });

  it("uses the width of a wide stage", () => {
    const { seats } = kreisRows(40, LAPTOP);
    const left = Math.min(...seats.map((s) => s.x));
    const right = Math.max(...seats.map((s) => s.x + s.size));
    expect(right - left).toBeGreaterThanOrEqual(0.7 * LAPTOP.width);
  });

  it("gives somebody speaking a bigger form without touching the others", () => {
    const { seats } = kreisRows(28, LAPTOP, new Set([0]));
    const others = seats.filter((_, i) => i !== 0).map((s) => s.size);
    expect(seats[0].size).toBeGreaterThan(Math.max(...others));
    const a = mid(seats[0]);
    for (const s of seats.slice(1)) {
      const b = mid(s);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(
        (seats[0].size + s.size) / 2 - 0.5,
      );
    }
  });
});

/*
 * One ring while it gives the forms almost as much room as rows would — it
 * is the Kreis everybody knows, with the names outside — and rows where
 * they make the forms clearly bigger.
 */
describe("ring or rows", () => {
  it("keeps the single ring for a small group", () => {
    expect(kreisSeats(6, LAPTOP).rows).toBe(1);
    expect(kreisSeats(6, LAPTOP).seats).toEqual(kreisPlan(6, LAPTOP).seats);
  });

  it("takes rows where they make the forms clearly bigger", () => {
    for (const count of [16, 20, 28, 40]) {
      const chosen = kreisSeats(count, LAPTOP);
      expect({ count, rows: chosen.rows > 1 }).toEqual({ count, rows: true });
    }
  });

  it("never gives smaller forms than the ring would", () => {
    for (const stage of [LAPTOP, PHONE])
      for (const count of COUNTS) {
        const ring = kreisPlan(count, stage).seats[0].size;
        const chosen = Math.min(
          ...kreisSeats(count, stage).seats.map((s) => s.size),
        );
        expect({ stage: stage.width, count, ok: chosen >= ring - 0.5 }).toEqual(
          {
            stage: stage.width,
            count,
            ok: true,
          },
        );
      }
  });
});
