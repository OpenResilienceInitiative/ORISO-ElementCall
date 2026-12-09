/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
  SHARE_PLACES,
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

/** A name at size 1 is about this high, centred on its form. */
const NAME_HEIGHT = 20;
const NAME_GAP = 8;

/** The form, and the name's box beside it. */
function boxesOf(plan: SharePlan, i: number): ShareBox[] {
  const s = plan.seats[i];
  return [
    { x: s.x, y: s.y, width: s.width, height: s.height },
    {
      x: s.x + s.width + NAME_GAP,
      y: s.y + s.height / 2 - NAME_HEIGHT / 2,
      width: s.nameRoom,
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
    const [form, name] = boxesOf(plan, i);
    // On the stage, a name of at least a few characters.
    expect(form.x).toBeGreaterThanOrEqual(0);
    expect(form.y).toBeGreaterThanOrEqual(0);
    expect(name.x + name.width).toBeLessThanOrEqual(stage.width + 0.5);
    expect(form.y + form.height).toBeLessThanOrEqual(stage.height + 0.5);
    expect(name.width).toBeGreaterThanOrEqual(60);
    // Never on the screen, neither form nor name.
    expect(overlap(form, plan.screen)).toBe(false);
    expect(overlap(name, plan.screen)).toBe(false);
    // Never on a neighbour, neither form nor name.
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
        it(`${view}, ${n} people, ${name}: everybody in a place of their own`, () => {
          const plan = sharePlan(n, stage, view);
          checkPlan(plan, n, stage);
          expect(plan.more).toBeNull();
          expect(plan.tight).toBe(false);
          // The screen keeps most of what a 16:9 screen could have.
          const most = Math.min(stage.width, (stage.height * 16) / 9);
          const share = (plan.screen.width * plan.screen.width) / (most * most);
          expect(share).toBeGreaterThan(n <= 10 ? 0.8 : n <= 20 ? 0.6 : 0.35);
        });

  it("pins the laptop raster, the one sketched with Frank on 9 Dec", () => {
    const row = (view: ShareView, n: number): string => {
      const p = sharePlan(n, DESKTOPS.laptop, view);
      const b = p.bands;
      return `${p.form} ${b.top}/${b.end}/${b.start}/${b.bottom} ${Math.round(
        p.screen.width,
      )}`;
    };
    // form, rows top / columns right / columns left / rows below, screen width
    expect([3, 5, 8, 10, 12, 20, 40].map((n) => row("kreis", n))).toEqual([
      "56 1/0/0/0 1319",
      "56 1/0/0/0 1319",
      "40 1/0/0/0 1348",
      "36 1/0/0/0 1355",
      "40 1/0/0/1 1248",
      "36 1/0/0/1 1262",
      "36 2/1/0/1 1184",
    ]);
    expect([3, 5, 8, 10, 12, 20, 40].map((n) => row("hain", n))).toEqual([
      "56 1/0/0/0 1319",
      "56 1/0/0/0 1319",
      "40 1/0/0/0 1348",
      "36 1/0/0/0 1355",
      "48 2/0/0/0 1252",
      "40 1/1/0/0 1256",
      "36 3/1/0/0 1212",
    ]);
  });

  it("is bigger than today's spotlight screen (1200 × 675) for up to 30", () => {
    for (const view of VIEWS)
      for (const n of [3, 5, 10, 12, 20, 30])
        expect(
          sharePlan(n, DESKTOPS.laptop, view).screen.width,
        ).toBeGreaterThan(1200);
  });

  it("gives a few people big forms and many people small ones", () => {
    expect(sharePlan(3, DESKTOPS.laptop, "kreis").form).toBe(56);
    expect(sharePlan(40, DESKTOPS.laptop, "kreis").form).toBe(
      SHARE_PLACES[SHARE_PLACES.length - 1].form,
    );
  });

  it("fills the rows above first", () => {
    for (const view of ["hain", "felder", "kacheln"] as ShareView[]) {
      const plan = sharePlan(5, DESKTOPS.laptop, view);
      for (const seat of plan.seats)
        expect(seat.y + seat.height).toBeLessThanOrEqual(plan.screen.y);
    }
  });

  it("puts the Kreis's rows above and below the screen", () => {
    const plan = sharePlan(12, DESKTOPS.laptop, "kreis");
    expect(plan.seats.filter((s) => s.y < plan.screen.y)).toHaveLength(6);
    expect(
      plan.seats.filter((s) => s.y > plan.screen.y + plan.screen.height),
    ).toHaveLength(6);
  });

  it("staggers the Hain's second row half a place along", () => {
    const plan = sharePlan(12, DESKTOPS.laptop, "hain");
    const rows = [...new Set(plan.seats.map((s) => s.y))].sort((a, b) => a - b);
    expect(rows).toHaveLength(2);
    const first = plan.seats.find((s) => s.y === rows[0])!;
    const second = plan.seats.find((s) => s.y === rows[1])!;
    // Pulled up: closer than a full form apart.
    expect(rows[1] - rows[0]).toBeLessThan(first.height);
    expect(Math.abs(second.x - first.x)).toBeGreaterThan(first.height);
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

  it("counts more people than any raster holds in a +N place", () => {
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
    const xs = new Set(plan.seats.map((s) => s.x));
    expect(xs.size).toBe(2);
    for (const s of plan.seats)
      expect(s.y).toBeGreaterThan(plan.screen.y + plan.screen.height);
  });

  it("sideways: the screen takes the height, one column beside it", () => {
    const plan = sharePlan(40, PHONES.sideways, "hain");
    const shown = plan.seats.filter((_, i) => plan.shown[i]);
    expect(new Set(shown.map((s) => s.x)).size).toBe(1);
    // The column sits right beside the screen, which takes the rest.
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
