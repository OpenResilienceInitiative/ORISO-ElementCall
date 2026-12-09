/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
  type ShareBox,
  type SharePlan,
  type ShareView,
  sharePlan,
  shareTight,
} from "./shareLayout";

const VIEWS: ShareView[] = ["kreis", "hain", "felder", "kacheln"];
const DESKTOPS = {
  laptop: { width: 1440, height: 830 },
  call: { width: 1440, height: 730 },
  small: { width: 1280, height: 680 },
  tablet: { width: 900, height: 620 },
};
const PHONES = {
  phone: { width: 390, height: 700 },
  narrow: { width: 320, height: 560 },
  sideways: { width: 844, height: 390 },
};
const COUNTS = [1, 2, 3, 5, 8, 10, 12, 15, 20, 30, 40];

/** A list's name at size 1 is about this high, centred on its picture. */
const NAME_HEIGHT = 20;
const NAME_GAP = 8;

/**
 * What a person takes on the stage: the form or rectangle, and for a list
 * the name beside it. The Hain's forms touch and overlap by design, so a
 * form counts with a tenth taken off each side.
 */
function boxesOf(plan: SharePlan, i: number): ShareBox[] {
  const s = plan.seats[i];
  const inset = plan.look === "forms" ? s.width * 0.1 : 0;
  const body = {
    x: s.x + inset,
    y: s.y + inset,
    width: s.width - 2 * inset,
    height: s.height - 2 * inset,
  };
  if (s.name !== "beside") return [body];
  return [
    body,
    {
      x: s.x + s.width + NAME_GAP,
      y: s.y + s.height / 2 - NAME_HEIGHT / 2,
      width: s.nameRoom - NAME_GAP,
      height: NAME_HEIGHT,
    },
  ];
}

const overlap = (a: ShareBox, b: ShareBox): boolean =>
  a.x < b.x + b.width - 0.5 &&
  b.x < a.x + a.width - 0.5 &&
  a.y < b.y + b.height - 0.5 &&
  b.y < a.y + a.height - 0.5;

function checkPlan(
  plan: SharePlan,
  n: number,
  stage: { width: number; height: number },
): void {
  expect(plan.seats).toHaveLength(n);
  expect(plan.shown).toHaveLength(n);
  const shown = plan.shown.flatMap((s, i) => (s ? [i] : []));
  expect(shown.length + (plan.more?.count ?? 0)).toBe(n);
  // The places come first, the "+N" mark holds the rest.
  expect(shown).toEqual(shown.map((_, i) => i));
  for (const i of shown) {
    const seat = plan.seats[i];
    expect(seat.x).toBeGreaterThanOrEqual(0);
    expect(seat.y).toBeGreaterThanOrEqual(0);
    expect(seat.y + seat.height).toBeLessThanOrEqual(stage.height + 0.5);
    for (const box of boxesOf(plan, i)) {
      expect(box.x + box.width).toBeLessThanOrEqual(stage.width + 0.5);
      // Never on the screen.
      expect(overlap(box, plan.screen)).toBe(false);
    }
    if (seat.name === "beside") expect(seat.nameRoom).toBeGreaterThan(60);
    // Never on a neighbour.
    for (const j of shown)
      if (j > i)
        for (const a of boxesOf(plan, i))
          for (const b of boxesOf(plan, j)) expect(overlap(a, b)).toBe(false);
  }
}

describe("sharePlan on a desktop", () => {
  for (const view of VIEWS)
    for (const [name, stage] of Object.entries(DESKTOPS))
      for (const n of COUNTS)
        it(`${view}, ${n} people, ${name}: everybody beside the screen`, () => {
          const plan = sharePlan(n, stage, view);
          checkPlan(plan, n, stage);
          expect(plan.tight).toBe(false);
          // The screen keeps most of what a 16:9 screen could have.
          const most = Math.min(stage.width, (stage.height * 16) / 9);
          expect(plan.screen.width / most).toBeGreaterThan(
            n > 15 ? 0.55 : 0.65,
          );
        });

  it("pins the laptop layouts, view by view (9 Dec 2026)", () => {
    const row = (view: ShareView, n: number): string => {
      const p = sharePlan(n, DESKTOPS.laptop, view);
      const b = p.bands;
      return `${n}: ${p.look} ${Math.round(p.size)} ${b.top}/${b.end}/${
        b.start
      }/${b.bottom} ${Math.round(p.screen.width)} +${p.more?.count ?? 0}`;
    };
    const table = (view: ShareView): string[] =>
      [3, 6, 12, 20, 40].map((n) => row(view, n));
    // look, size, rows above / columns right / columns left / rows below,
    // screen width, people without a place
    expect(table("kreis")).toEqual([
      "3: forms 120 0/1/0/0 1252 +0",
      "6: forms 104 0/1/0/0 1274 +0",
      "12: forms 80 0/0/0/1 1241 +0",
      "20: forms 80 0/1/0/1 1241 +0",
      "40: forms 56 0/1/1/1 1264 +0",
    ]);
    expect(table("hain")).toEqual([
      "3: forms 120 0/1/0/0 1298 +0",
      "6: forms 120 0/1/0/0 1298 +0",
      "12: forms 96 0/2/0/0 1240 +0",
      "20: forms 72 0/2/0/0 1283 +0",
      "40: forms 56 0/3/0/0 1265 +0",
    ]);
    expect(table("felder")).toEqual([
      "3: rectangles 180 0/1/0/0 1176 +0",
      "6: rectangles 114 0/1/0/0 1264 +0",
      "12: rectangles 96 0/2/0/0 1152 +0",
      "20: list 0 0/1/0/0 1240 +0",
      "40: list 0 0/2/0/0 1056 +0",
    ]);
    expect(table("kacheln")).toEqual([
      "3: tiles 150 0/1/0/0 1216 +0",
      "6: tiles 114 0/1/0/0 1264 +0",
      "12: tiles 72 0/2/0/0 1216 +0",
      "20: tiles 72 0/2/0/0 1216 +0",
      "40: tiles 72 0/4/0/0 1008 +0",
    ]);
  });

  it("shows a few people big and many people small", () => {
    for (const view of VIEWS)
      expect(sharePlan(3, DESKTOPS.laptop, view).size).toBeGreaterThan(
        sharePlan(40, DESKTOPS.laptop, view).size,
      );
  });

  it("puts the Kreis around the screen for many: right, left and below", () => {
    const plan = sharePlan(40, DESKTOPS.laptop, "kreis");
    const { screen } = plan;
    const right = plan.seats.filter((s) => s.x >= screen.x + screen.width);
    const left = plan.seats.filter((s) => s.x + s.width <= screen.x);
    const below = plan.seats.filter((s) => s.y >= screen.y + screen.height);
    expect(right.length).toBeGreaterThan(5);
    expect(left.length).toBeGreaterThan(5);
    expect(below.length).toBeGreaterThan(5);
  });

  it("leaves the Kreis's forms room to grow when they speak", () => {
    const plan = sharePlan(20, DESKTOPS.laptop, "kreis");
    const grown = plan.seats.map((s) => ({
      x: s.x - s.width * 0.1,
      y: s.y - s.height * 0.1,
      width: s.width * 1.2,
      height: s.height * 1.2,
    }));
    for (let i = 0; i < grown.length; i++) {
      expect(overlap(grown[i], plan.screen)).toBe(false);
      for (let j = i + 1; j < grown.length; j++)
        expect(overlap(grown[i], plan.seats[j])).toBe(false);
    }
  });

  it("packs the Hain in a honeycomb: every other column half a form lower", () => {
    const plan = sharePlan(20, DESKTOPS.laptop, "hain");
    const columns = [...new Set(plan.seats.map((s) => Math.round(s.x)))].sort(
      (a, b) => a - b,
    );
    expect(columns).toHaveLength(2);
    const tops = columns.map((x) =>
      Math.min(
        ...plan.seats.filter((s) => Math.round(s.x) === x).map((s) => s.y),
      ),
    );
    expect(Math.abs(tops[1] - tops[0]) % plan.size).not.toBe(0);
  });

  it("names the Felder inside their rectangles, and lists many", () => {
    expect(
      sharePlan(6, DESKTOPS.laptop, "felder").seats.every(
        (s) => s.name === "inside" && s.width / s.height > 1.3,
      ),
    ).toBe(true);
    const list = sharePlan(30, DESKTOPS.laptop, "felder");
    expect(list.look).toBe("list");
    expect(list.seats.every((s) => s.name === "beside")).toBe(true);
  });

  it("puts the Felder, the Kacheln and the Hain on one side only", () => {
    for (const view of ["hain", "felder", "kacheln"] as ShareView[]) {
      const plan = sharePlan(20, DESKTOPS.laptop, view);
      for (const s of plan.seats)
        expect(s.x).toBeGreaterThanOrEqual(
          plan.screen.x + plan.screen.width - 0.5,
        );
    }
  });

  it("adds the header's height to every y", () => {
    const flat = sharePlan(10, DESKTOPS.laptop, "kreis");
    const below = sharePlan(10, { ...DESKTOPS.laptop, offsetY: 64 }, "kreis");
    expect(below.screen.y).toBeCloseTo(flat.screen.y + 64);
    below.seats.forEach((s, i) =>
      expect(s.y).toBeCloseTo(flat.seats[i].y + 64),
    );
  });

  it("follows the screen's own aspect ratio", () => {
    const plan = sharePlan(5, DESKTOPS.laptop, "kreis", 4 / 3);
    expect(plan.screen.width / plan.screen.height).toBeCloseTo(4 / 3);
  });

  it("counts more people than any layout holds in a +N place", () => {
    const plan = sharePlan(400, DESKTOPS.small, "felder");
    checkPlan(plan, 400, DESKTOPS.small);
    expect(plan.more?.count).toBeGreaterThan(0);
  });

  it("draws nothing on an empty stage", () => {
    expect(sharePlan(5, { width: 0, height: 0 }, "kreis").seats).toEqual([]);
    expect(sharePlan(0, DESKTOPS.laptop, "kreis").seats).toEqual([]);
  });
});

describe("sharePlan on a phone", () => {
  for (const view of VIEWS)
    for (const [name, stage] of Object.entries(PHONES))
      for (const n of COUNTS)
        it(`${view}, ${n} people, ${name}: the screen first, the rest counted`, () => {
          const plan = sharePlan(n, stage, view);
          checkPlan(plan, n, stage);
          expect(plan.tight).toBe(true);
        });

  it("upright: the screen over the full width at the top, two columns below", () => {
    const plan = sharePlan(12, PHONES.phone, "kreis");
    expect(plan.screen.width).toBeCloseTo(PHONES.phone.width - 16);
    expect(new Set(plan.seats.map((s) => s.x)).size).toBe(2);
    for (const s of plan.seats)
      expect(s.y).toBeGreaterThan(plan.screen.y + plan.screen.height);
  });

  it("sideways: the screen takes the height, one column beside it", () => {
    const plan = sharePlan(40, PHONES.sideways, "hain");
    const shown = plan.seats.filter((_, i) => plan.shown[i]);
    expect(new Set(shown.map((s) => s.x)).size).toBe(1);
    expect(shown[0].x).toBeCloseTo(plan.screen.x + plan.screen.width + 8);
    expect(plan.screen.height).toBeGreaterThan(PHONES.sideways.height * 0.9);
    expect(plan.more?.count).toBe(40 - shown.length);
  });

  it("knows a phone's stage", () => {
    expect(shareTight(PHONES.phone)).toBe(true);
    expect(shareTight(PHONES.sideways)).toBe(true);
    expect(shareTight(DESKTOPS.laptop)).toBe(false);
    expect(shareTight(DESKTOPS.tablet)).toBe(false);
  });
});
