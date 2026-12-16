/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Where the names go in each view (variant B, #245, Frank 8 Dec 2026):
 * where the view has room, never over a face, never two on top of each
 * other, at every name size.
 */
import { describe, expect, it } from "vitest";

import { kreisPlan } from "./kreis";
import { kreisSeats } from "./kreisRows";
import { groveBox, haloRoomFor, packGrove, packShapes } from "./layout";
import { trioShapes } from "./trio";
import { CAPSULE_GAP, CAPSULE_HEIGHT, capsuleWidth } from "./nameFit";
import {
  besideLabel,
  fieldLabel,
  fieldLabels,
  groveLabels,
  kreisLabels,
  labelBox,
  type LabelForm,
  type LabelStatus,
  labelStatusWidth,
  labelWidth,
  ringAnchor,
  statusWidth,
  type NameLabel,
} from "./nameLabels";

/*
 * What else stands in the capsules (#248 reviews): nobody muted, everybody
 * muted but one (a lecture), and on top of that a third with a hand up, in
 * all three arrangements of that third.
 */
const handsAt =
  (offset: number) =>
  (count: number): LabelStatus[] =>
    Array.from({ length: count }, (_, i) => ({
      hand: i % 3 === offset,
      muted: i > 0,
    }));
const STATUSES: Readonly<
  Record<string, (count: number) => (LabelStatus | undefined)[]>
> = {
  none: () => [],
  muted: (count) =>
    Array.from({ length: count }, (_, i) => ({ hand: false, muted: i > 0 })),
  hands0: handsAt(0),
  hands1: handsAt(1),
  hands2: handsAt(2),
};
const KINDS = Object.entries(STATUSES);
/** Every count from two to forty: sampling skipped limits (#248 verification). */
const COUNTS = Array.from({ length: 39 }, (_, i) => i + 2);

/** Every label of a view at the same step (Frank, 9 Dec: "Harmonie"). */
function tiers(labels: readonly NameLabel[]): string[] {
  return [...new Set(labels.map((l) => l.tier))];
}

const NAMES = [
  "ruhiger Fuchs 432",
  "Susanne P. · Beraterin",
  "stilles Pferd 907",
  "klare Biene 641",
  "feiner Dachs 255",
  "naher Otter 303",
  "Beratung · Frau Keller",
  "sanfte Eule 118",
  "heller Kranich 760",
  "Mehmet Yılmaz",
  "wacher Luchs 529",
  "leise Möwe 884",
  "Dr. Anna-Lena Großkopf · Supervision",
  "kluger Igel 372",
  "freundliches Reh 215",
  "mutiger Hase 690",
  "ruhige Robbe 431",
  "stiller Biber 158",
  "klarer Specht 806",
  "feine Amsel 247",
];
const names = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => NAMES[i % NAMES.length]);

const LAPTOP = { width: 1440, height: 700 };
const PHONE = { width: 390, height: 600 };

type Box = { l: number; r: number; t: number; b: number };

/** The capsule each label stands for, as the stylesheet draws it. */
function boxes(
  forms: readonly LabelForm[],
  labels: readonly NameLabel[],
  scale: number,
  status: readonly (LabelStatus | undefined)[] = [],
): Box[] {
  return labels.map((label, i) => {
    const b = labelBox(
      forms[i],
      label,
      labelWidth(label, scale, status[i]),
      scale,
    );
    return { l: b.x, r: b.x + b.width, t: b.y, b: b.y + b.height };
  });
}

function meet(a: Box, b: Box): boolean {
  return a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
}

/** The face: the middle of the form's upper part. */
function faceOf(g: LabelForm): Box {
  return {
    l: g.x + g.width * 0.2,
    r: g.x + g.width * 0.8,
    t: g.y + g.height * 0.1,
    b: g.y + g.height * 0.6,
  };
}

/** Whether a capsule reaches into a form's round picture (its inscribed circle). */
function meetsCircle(b: Box, g: LabelForm): boolean {
  const cx = g.x + g.width / 2;
  const cy = g.y + g.height / 2;
  const nx = Math.max(b.l, Math.min(cx, b.r));
  const ny = Math.max(b.t, Math.min(cy, b.b));
  return Math.hypot(nx - cx, ny - cy) < Math.min(g.width, g.height) / 2;
}

/**
 * Compact capsules that did not need to be: at full width, with their
 * microphone and hand time, they would meet no other capsule and no other
 * person's picture (#248 verification: muted microphones went missing for
 * most of a mid-size Hain).
 */
function needlessCompact(
  forms: readonly LabelForm[],
  labels: readonly NameLabel[],
  scale: number,
  status: readonly (LabelStatus | undefined)[],
  stage = { width: Infinity, height: Infinity },
): number[] {
  const drawn = boxes(forms, labels, scale, status);
  const gap = CAPSULE_GAP * scale;
  const n = forms.length;
  const cx = forms.reduce((t, g) => t + g.x + g.width / 2, 0) / n;
  const cy = forms.reduce((t, g) => t + g.y + g.height / 2, 0) / n;
  return labels.flatMap((label, i) => {
    if (!label.compact) return [];
    const width = capsuleWidth(label.text, scale, statusWidth(status[i]));
    const form = forms[i];
    // On the ring a wider capsule hangs further out on its ray, then moves
    // onto the stage, as `kreisLabels` places it.
    const placed =
      label.place === "ring"
        ? {
            ...label,
            anchor: ringAnchor(
              form,
              Math.atan2(
                form.y + form.height / 2 - cy,
                form.x + form.width / 2 - cx,
              ),
              width,
              CAPSULE_HEIGHT * scale,
            ),
          }
        : label;
    // Then onto the stage, as both places do: the ring on all four sides,
    // the lower edge from the sides.
    let f = labelBox(form, { ...placed, anchor: undefined }, width, scale);
    if (label.place === "ring") f = labelBox(form, placed, width, scale);
    f = {
      ...f,
      x: Math.min(Math.max(f.x, 0), stage.width - f.width),
      y:
        label.place === "ring"
          ? Math.min(Math.max(f.y, 0), stage.height - f.height)
          : f.y,
    };
    const full = { l: f.x, r: f.x + f.width, t: f.y, b: f.y + f.height };
    const wide = { ...full, l: full.l - gap, r: full.r + gap };
    const needed =
      drawn.some((c, j) => j !== i && meet(wide, c)) ||
      forms.some((g, j) => j !== i && meetsCircle(full, g));
    return needed ? [] : [i];
  });
}

function overlaps(list: readonly Box[]): number {
  let n = 0;
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) if (meet(list[i], list[j])) n++;
  return n;
}

const kreisForms = (
  count: number,
  stage: { width: number; height: number },
): LabelForm[] =>
  kreisPlan(count, stage).seats.map((s) => ({
    x: s.x,
    y: s.y,
    width: s.size,
    height: s.size,
  }));

describe("the Kreis: names outside the ring, beside their form", () => {
  it("shows every full name on a small ring", () => {
    const forms = kreisForms(6, LAPTOP);
    const labels = kreisLabels(forms, names(6), LAPTOP.width);
    expect(labels.map((l) => l.tier)).toEqual(Array(6).fill("full"));
  });

  it("hangs each name on the outside: above at the top, right on the right, below at the bottom, left on the left", () => {
    const forms = kreisForms(12, LAPTOP);
    const labels = kreisLabels(forms, names(12), LAPTOP.width);
    const at = (i: number): Box => boxes(forms, labels, 1)[i];
    // Seat 0 is at twelve o'clock, seat 3 at three, 6 at six, 9 at nine.
    expect(at(0).b).toBeLessThanOrEqual(forms[0].y);
    expect(at(3).l).toBeGreaterThanOrEqual(forms[3].x + forms[3].width);
    expect(at(6).t).toBeGreaterThanOrEqual(forms[6].y + forms[6].height);
    expect(at(9).r).toBeLessThanOrEqual(forms[9].x);
  });

  it("never puts a name over a face", () => {
    const forms = kreisForms(12, LAPTOP);
    const labels = kreisLabels(forms, names(12), LAPTOP.width);
    const caps = boxes(forms, labels, 1);
    forms.forEach((f, i) =>
      forms.forEach((_, j) => {
        expect({ i, j, meets: meet(caps[i], faceOf(forms[j])) }).toEqual({
          i,
          j,
          meets: false,
        });
      }),
    );
  });

  /*
   * Each limit is the largest count at which every count from two up has
   * no overlap, measured for every count (#248 verification).
   *
   * As far as one ring has room for one line of names, every name at the
   * same step (Frank, 9 Dec 2026). Past these counts the seats are closer
   * together than a capsule is wide or high, even showing only the number;
   * a crowded Kreis gets more rings instead (#245, the follow-up).
   */
  const KREIS_FITS: readonly (readonly [typeof LAPTOP, number, number])[] = [
    [LAPTOP, 1, 32],
    [LAPTOP, 1.25, 24],
    [LAPTOP, 1.5, 22],
    [PHONE, 1, 18],
    [PHONE, 1.25, 16],
    [PHONE, 1.5, 14],
  ];
  // With every third hand up: a hand keeps its symbol even when compact.
  const KREIS_FITS_HANDS: typeof KREIS_FITS = [
    [LAPTOP, 1, 24],
    [LAPTOP, 1.25, 18],
    [LAPTOP, 1.5, 15],
    [PHONE, 1, 15],
    [PHONE, 1.25, 12],
    [PHONE, 1.5, 9],
  ];

  it("keeps every capsule clear of every other, as far as the ring has room, with microphones off and hands up", () => {
    for (const [kind, statusFor] of KINDS)
      for (const [stage, scale, most] of kind.startsWith("hands")
        ? KREIS_FITS_HANDS
        : KREIS_FITS)
        for (const count of COUNTS) {
          if (count > most) continue;
          const forms = kreisForms(count, stage);
          const status = statusFor(count);
          const labels = kreisLabels(
            forms,
            names(count),
            stage.width,
            scale,
            status,
            stage.height,
            0,
          );
          expect({
            kind,
            stage: stage.width,
            scale,
            count,
            overlaps: overlaps(boxes(forms, labels, scale, status)),
          }).toEqual({ kind, stage: stage.width, scale, count, overlaps: 0 });
        }
  });

  it("keeps every name on the stage, on all four sides, whatever stands beside it", () => {
    for (const [kind, statusFor] of KINDS)
      for (const stage of [LAPTOP, PHONE])
        for (const scale of [1, 1.25, 1.5])
          for (const count of COUNTS) {
            const forms = kreisForms(count, stage);
            const status = statusFor(count);
            const labels = kreisLabels(
              forms,
              names(count),
              stage.width,
              scale,
              status,
              stage.height,
              0,
            );
            for (const b of boxes(forms, labels, scale, status))
              expect({
                kind,
                stage: stage.width,
                scale,
                count,
                inside:
                  b.l >= 0 &&
                  b.r <= stage.width &&
                  b.t >= 0 &&
                  b.b <= stage.height,
              }).toEqual({
                kind,
                stage: stage.width,
                scale,
                count,
                inside: true,
              });
          }
  });

  it("keeps every name below a stage that starts lower down the page", () => {
    // The grid passes the stage's own top (`offsetY`), not the page's.
    const top = 120;
    for (const [kind, statusFor] of KINDS)
      for (const stage of [LAPTOP, PHONE])
        for (const scale of [1, 1.25, 1.5])
          for (const count of COUNTS) {
            const forms = kreisPlan(count, {
              ...stage,
              offsetY: top,
            }).seats.map((s) => ({
              x: s.x,
              y: s.y,
              width: s.size,
              height: s.size,
            }));
            const status = statusFor(count);
            const labels = kreisLabels(
              forms,
              names(count),
              stage.width,
              scale,
              status,
              top + stage.height,
              top,
            );
            const above = boxes(forms, labels, scale, status).filter(
              (b) => b.t < top || b.b > top + stage.height,
            ).length;
            expect({ kind, stage: stage.width, scale, count, above }).toEqual({
              kind,
              stage: stage.width,
              scale,
              count,
              above: 0,
            });
          }
  });

  it("moves a name down onto a stage that starts lower down the page", () => {
    // A row of seats against the stage's top edge, 120px down the page,
    // and one below: the names above the row have to come down onto the
    // stage, and the row leaves no more room under its forms than there.
    const top = 120;
    const forms = [
      { x: 100, y: top + 2, width: 60, height: 60 },
      { x: 170, y: top + 2, width: 60, height: 60 },
      { x: 240, y: top + 2, width: 60, height: 60 },
      { x: 170, y: top + 200, width: 60, height: 60 },
    ];
    const labels = kreisLabels(forms, names(4), 400, 1, [], top + 300, top);
    expect(labels[1].place).toBe("ring");
    for (const b of boxes(forms, labels, 1)) {
      expect(b.t).toBeGreaterThanOrEqual(top);
      expect(b.b).toBeLessThanOrEqual(top + 500);
    }
  });

  it("shows every name in the ring at the same step", () => {
    for (const [kind, statusFor] of KINDS)
      for (const stage of [LAPTOP, PHONE])
        for (const scale of [1, 1.25, 1.5])
          for (const count of COUNTS) {
            const forms = kreisForms(count, stage);
            const labels = kreisLabels(
              forms,
              names(count),
              stage.width,
              scale,
              statusFor(count),
              stage.height,
              0,
            );
            expect({
              kind,
              stage: stage.width,
              scale,
              count,
              steps: tiers(labels).length,
            }).toEqual({ kind, stage: stage.width, scale, count, steps: 1 });
          }
  });

  it("keeps the lower-edge fallback on the stage when a seat has no neighbour", () => {
    // Two people on a phone at the biggest size: the ring leaves no room
    // beside them, so the names go on the forms' lower edge, and a full
    // name with a hand in it is wider than the phone.
    const forms = kreisForms(2, PHONE);
    const status = handsAt(1)(2);
    const labels = kreisLabels(
      forms,
      names(2),
      PHONE.width,
      1.5,
      status,
      PHONE.height,
      0,
    );
    expect(labels.map((l) => l.place)).toEqual(["bottom", "bottom"]);
    for (const b of boxes(forms, labels, 1.5, status)) {
      expect(b.l).toBeGreaterThanOrEqual(0);
      expect(b.r).toBeLessThanOrEqual(PHONE.width);
    }
  });

  it("never puts a name over another person's face, as far as the ring has room", () => {
    for (const [kind, statusFor] of KINDS)
      for (const [stage, scale, most] of kind.startsWith("hands")
        ? KREIS_FITS_HANDS
        : KREIS_FITS)
        for (const count of COUNTS) {
          if (count > most) continue;
          const forms = kreisForms(count, stage);
          const status = statusFor(count);
          const labels = kreisLabels(
            forms,
            names(count),
            stage.width,
            scale,
            status,
            stage.height,
            0,
          );
          const caps = boxes(forms, labels, scale, status);
          let covered = 0;
          caps.forEach((c, i) =>
            forms.forEach((g, j) => {
              if (j !== i && meet(c, faceOf(g))) covered++;
            }),
          );
          expect({ kind, stage: stage.width, scale, count, covered }).toEqual({
            kind,
            stage: stage.width,
            scale,
            count,
            covered: 0,
          });
        }
  });

  it("makes no capsule compact that would fit at full width, as far as the ring has room", () => {
    for (const [kind, statusFor] of KINDS)
      for (const [stage, scale, most] of kind.startsWith("hands")
        ? KREIS_FITS_HANDS
        : KREIS_FITS)
        for (const count of COUNTS) {
          if (count > most) continue;
          const forms = kreisForms(count, stage);
          const status = statusFor(count);
          const labels = kreisLabels(
            forms,
            names(count),
            stage.width,
            scale,
            status,
            stage.height,
            0,
          );
          const needless = needlessCompact(forms, labels, scale, status, stage);
          expect({ kind, stage: stage.width, scale, count, needless }).toEqual({
            kind,
            stage: stage.width,
            scale,
            count,
            needless: [],
          });
        }
  });

  it("leaves room for a raised hand beside the name", () => {
    const forms = kreisForms(18, LAPTOP);
    const status = forms.map((_, i) => ({
      hand: i % 3 === 0,
      muted: i % 4 === 0,
    }));
    const labels = kreisLabels(forms, names(18), LAPTOP.width, 1, status);
    const caps = labels.map((l, i) => {
      const extra = labelStatusWidth(l, status[i]);
      const b = labelBox(forms[i], l, capsuleWidth(l.text, 1, extra), 1);
      return { l: b.x, r: b.x + b.width, t: b.y, b: b.y + b.height };
    });
    expect(overlaps(caps)).toBe(0);
  });
});

describe("the Hain: names on the lower edge of the form", () => {
  const grove = (
    count: number,
    stage: { width: number; height: number },
  ): LabelForm[] => {
    const { box, offsetX, offsetY } = groveBox(stage.width, stage.height);
    const seeds = Array.from({ length: count }, (_, i) => `p${i}`);
    const spots = (count === 3 ? trioShapes : packShapes)(
      seeds,
      box,
      seeds.map(() => 1),
    );
    return spots.map((s) => ({
      x: s.x + offsetX,
      y: s.y + offsetY,
      width: s.size,
      height: s.size,
    }));
  };

  it("puts every name on its own form's lower edge", () => {
    const forms = grove(12, LAPTOP);
    for (const label of groveLabels(forms, names(12)))
      expect(label.place).toBe("bottom");
  });

  // A phone's grove of 40 has forms of about 40px, packed edge to edge:
  // past these counts a capsule is taller than the row it stands in.
  const GROVE_FITS: readonly (readonly [typeof LAPTOP, number, number])[] = [
    [LAPTOP, 1, 40],
    [LAPTOP, 1.25, 40],
    [LAPTOP, 1.5, 38],
    [PHONE, 1, 29],
    [PHONE, 1.25, 19],
    [PHONE, 1.5, 13],
  ];
  // A raised hand keeps its symbol even in a compact capsule: with every
  // third hand up, the grove's rows hold fewer names.
  const GROVE_FITS_HANDS: typeof GROVE_FITS = [
    [LAPTOP, 1, 40],
    [LAPTOP, 1.25, 32],
    [LAPTOP, 1.5, 21],
    [PHONE, 1, 15],
    [PHONE, 1.25, 11],
    [PHONE, 1.5, 8],
  ];

  it("keeps every capsule clear of every other, as far as the grove has room, with microphones off and hands up", () => {
    for (const [kind, statusFor] of KINDS)
      for (const [stage, scale, most] of kind.startsWith("hands")
        ? GROVE_FITS_HANDS
        : GROVE_FITS)
        for (const count of COUNTS) {
          if (count > most) continue;
          const forms = grove(count, stage);
          const status = statusFor(count);
          const labels = groveLabels(
            forms,
            names(count),
            scale,
            status,
            stage.width,
          );
          expect({
            kind,
            stage: stage.width,
            scale,
            count,
            overlaps: overlaps(boxes(forms, labels, scale, status)),
          }).toEqual({ kind, stage: stage.width, scale, count, overlaps: 0 });
        }
  });

  it("shows every name in the grove at the same step, and keeps it on the stage", () => {
    for (const [kind, statusFor] of KINDS)
      for (const stage of [LAPTOP, PHONE])
        for (const scale of [1, 1.25, 1.5])
          for (const count of COUNTS) {
            const forms = grove(count, stage);
            const status = statusFor(count);
            const labels = groveLabels(
              forms,
              names(count),
              scale,
              status,
              stage.width,
            );
            const outside = boxes(forms, labels, scale, status).filter(
              (b) => b.l < 0 || b.r > stage.width,
            ).length;
            expect({
              kind,
              stage: stage.width,
              scale,
              count,
              steps: tiers(labels).length,
              outside,
            }).toEqual({
              kind,
              stage: stage.width,
              scale,
              count,
              steps: 1,
              outside: 0,
            });
          }
  });

  it("lets a name pass a round neighbour's corner", () => {
    // The forms are round: the second one's square box reaches into the
    // first one's name line, its round shape does not.
    const forms = [
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 95, y: 75, width: 100, height: 100 },
    ];
    const labels = groveLabels(
      forms,
      ["ruhiger Fuchs 432", "stilles Pferd 907"],
      1,
      [],
      400,
    );
    expect(labels.map((l) => l.text)).toEqual(["Fuchs 432", "Pferd 907"]);
  });

  it("cuts one long short name in the middle rather than show only numbers", () => {
    // Two forms of 96px, 100px apart: "Eichhorn 46" needs about 101px.
    const forms = [
      { x: 0, y: 0, width: 96, height: 96 },
      { x: 100, y: 0, width: 96, height: 96 },
    ];
    const labels = groveLabels(
      forms,
      ["flinkes Eichhorn 46", "stilles Pferd 907"],
      1,
      [],
      400,
    );
    expect(labels.map((l) => l.tier)).toEqual(["short", "short"]);
    expect(labels.map((l) => l.text)).toEqual(["Eichhorn 46", "Pferd 907"]);
    // The first is held narrower than its text; the stylesheet cuts its
    // middle and keeps the number.
    expect(labels[0].max).toBeLessThan(capsuleWidth("Eichhorn 46") - 24);
    expect(labels[1].max).toBeUndefined();
    const [a, b] = boxes(forms, labels, 1);
    expect(meet(a, b)).toBe(false);
  });

  it("makes one capsule with a raised hand compact rather than show only numbers", () => {
    const forms = [
      { x: 0, y: 0, width: 96, height: 96 },
      { x: 110, y: 0, width: 96, height: 96 },
    ];
    const labels = groveLabels(
      forms,
      ["stilles Pferd 907", "naher Otter 303"],
      1,
      [{ hand: true, muted: true }, undefined],
      400,
    );
    expect(labels.map((l) => l.tier)).toEqual(["short", "short"]);
    expect(labels.map((l) => l.compact ?? false)).toEqual([true, false]);
  });

  it("keeps the microphone in sight where nothing is in its way", () => {
    // Seven in a laptop's Hain, all but one muted: on 2f9bac0 none was
    // compact; touching a neighbour's square, not its picture, made four.
    const forms = grove(7, LAPTOP);
    const status = STATUSES.muted(7);
    const labels = groveLabels(forms, names(7), 1, status, LAPTOP.width);
    expect(needlessCompact(forms, labels, 1, status, LAPTOP)).toEqual([]);
  });

  it("makes no capsule compact that would fit at full width, as far as the grove has room", () => {
    for (const [kind, statusFor] of KINDS)
      for (const [stage, scale, most] of kind.startsWith("hands")
        ? GROVE_FITS_HANDS
        : GROVE_FITS)
        for (const count of COUNTS) {
          if (count > most) continue;
          const forms = grove(count, stage);
          const status = statusFor(count);
          const labels = groveLabels(
            forms,
            names(count),
            scale,
            status,
            stage.width,
          );
          const needless = needlessCompact(forms, labels, scale, status, stage);
          expect({ kind, stage: stage.width, scale, count, needless }).toEqual({
            kind,
            stage: stage.width,
            scale,
            count,
            needless: [],
          });
        }
  });

  it("makes only the capsule compact that has to be", () => {
    // Two forms side by side; the first with a raised hand, the second
    // muted. Dropping the first one's hand time is enough to clear them.
    const forms = [
      { x: 0, y: 0, width: 60, height: 60 },
      { x: 70, y: 0, width: 60, height: 60 },
    ];
    const labels = groveLabels(
      forms,
      ["a 1", "b 2"],
      1,
      [
        { hand: true, muted: false },
        { hand: false, muted: true },
      ],
      400,
    );
    expect(labels.map((l) => l.compact ?? false)).toEqual([true, false]);
  });

  it("shows the full name where the form is wide enough", () => {
    const forms = grove(3, LAPTOP);
    expect(groveLabels(forms, names(3)).map((l) => l.tier)).toEqual([
      "full",
      "full",
      "full",
    ]);
  });
});

describe("Felder and Kacheln: the name at the field's lower left", () => {
  const field = { x: 0, y: 0, width: 220, height: 165 };

  it("sits inside, at the bottom left", () => {
    expect(fieldLabel(field, "ruhiger Fuchs 432").place).toBe("inside");
    const box = labelBox(field, { place: "inside" }, 100, 1);
    expect(box.x).toBeLessThan(field.width / 2);
    expect(box.y + box.height).toBeLessThanOrEqual(field.height);
    expect(box.y).toBeGreaterThan(field.height / 2);
  });

  it("shows as much of the name as the field is wide", () => {
    expect(fieldLabel(field, "Beratung · Frau Keller").tier).toBe("full");
    expect(
      fieldLabel({ ...field, width: 130 }, "Beratung · Frau Keller"),
    ).toEqual({ place: "inside", tier: "short", text: "Frau Keller" });
  });

  it("shows every field's name at the same step", () => {
    // Felder of different widths, as the split stage makes them.
    const fields = [
      { x: 0, y: 0, width: 400, height: 300 },
      { x: 400, y: 0, width: 130, height: 300 },
      { x: 530, y: 0, width: 220, height: 300 },
    ];
    const labels = fieldLabels(fields, [
      "ruhiger Fuchs 432",
      "Beratung · Frau Keller",
      "stilles Pferd 907",
    ]);
    expect(tiers(labels)).toEqual(["short"]);
    expect(labels.map((l) => l.text)).toEqual([
      "Fuchs 432",
      "Frau Keller",
      "Pferd 907",
    ]);
  });

  it("keeps the capsule's height in mind at a bigger size", () => {
    expect(labelBox(field, { place: "inside" }, 100, 1.5).height).toBe(
      CAPSULE_HEIGHT * 1.5,
    );
  });
});

/*
 * The shared screen's band (B11, `SharePlan.labels`): in a single upright
 * column the name stands beside the form, as wide as the band leaves it.
 */
describe("beside a form in the shared screen's band", () => {
  const seat = { x: 20, y: 100, width: 44, height: 44 };

  it("stands to the right of the form, centred on it", () => {
    const label = besideLabel("ruhiger Fuchs 432", 200);
    expect(label.place).toBe("beside");
    const box = labelBox(seat, label, 100, 1);
    expect(box.x).toBeGreaterThanOrEqual(seat.x + seat.width);
    expect(box.y + box.height / 2).toBe(seat.y + seat.height / 2);
  });

  it("shows as much of the name as the band's width allows", () => {
    // 64px of reserved name room: "Fuchs 432" needs about 87px.
    expect(besideLabel("ruhiger Fuchs 432", 64).text).toBe("432");
    expect(besideLabel("ruhiger Fuchs 432", 97).text).toBe("Fuchs 432");
    expect(besideLabel("ruhiger Fuchs 432", 97, 1.5).text).toBe("432");
  });
});

/*
 * Names on demand (Frank, 10 Dec 2026, "Variante 1"): where a name that
 * stands all the time would cover a face — its own on a small form, or a
 * neighbour's picture in a crowd — the view's names show only on demand:
 * while the person speaks, on hover and on focus. Screen readers read them
 * always. One rule for the whole view, as with the steps.
 */
describe("names on demand where they would cover a face", () => {
  const VIEWS = ["kreis", "hain"] as const;

  // The arrangement depends on the view, the count and the stage only.
  const made = new Map<string, { forms: LabelForm[]; rows: number }>();
  const layout = (
    view: (typeof VIEWS)[number],
    count: number,
    stage: { width: number; height: number },
  ): { forms: LabelForm[]; rows: number } => {
    const key = `${view}:${count}:${stage.width}x${stage.height}`;
    const known = made.get(key);
    if (known) return known;
    const fresh = arrange(view, count, stage);
    made.set(key, fresh);
    return fresh;
  };
  const arrange = (
    view: (typeof VIEWS)[number],
    count: number,
    stage: { width: number; height: number },
  ): { forms: LabelForm[]; rows: number } => {
    if (view === "kreis") {
      const plan = kreisSeats(count, stage, new Set(), {
        emphasis: 1.46,
        reserve: true,
      });
      return {
        rows: plan.rows,
        forms: plan.seats.map((s) => ({
          x: s.x,
          y: s.y,
          width: s.size,
          height: s.size,
        })),
      };
    }
    const room = Math.round(haloRoomFor(stage.width, stage.height));
    const seeds = Array.from({ length: count }, (_, i) => `p${i}`);
    return {
      rows: 0,
      forms: packGrove(
        seeds,
        { width: stage.width - 2 * room, height: stage.height - 2 * room },
        seeds.map(() => 1),
      ).map((p) => ({
        x: p.x + room,
        y: p.y + room,
        width: p.size,
        height: p.size,
      })),
    };
  };

  const labelsOf = (
    view: (typeof VIEWS)[number],
    forms: LabelForm[],
    rows: number,
    count: number,
    stage: { width: number; height: number },
    scale: number,
    status: readonly (LabelStatus | undefined)[],
  ): NameLabel[] =>
    view === "kreis" && rows === 1
      ? kreisLabels(
          forms,
          names(count),
          stage.width,
          scale,
          status,
          stage.height,
          0,
        )
      : groveLabels(forms, names(count), scale, status, stage.width);

  it("never lets a name that stands all the time cover a face", () => {
    for (const view of VIEWS)
      for (const [kind, statusFor] of KINDS)
        for (const stage of [LAPTOP, PHONE])
          for (const scale of [1, 1.25, 1.5])
            for (let count = 2; count <= 40; count++) {
              const { forms, rows } = layout(view, count, stage);
              const status = statusFor(count);
              const labels = labelsOf(
                view,
                forms,
                rows,
                count,
                stage,
                scale,
                status,
              );
              const ways = new Set(labels.map((l) => l.onDemand === true));
              let covered = 0;
              if (!labels[0]?.onDemand)
                boxes(forms, labels, scale, status).forEach((c, i) =>
                  forms.forEach((g, j) => {
                    if (j === i ? meet(c, faceOf(g)) : meetsCircle(c, g))
                      covered++;
                  }),
                );
              expect({
                view,
                kind,
                stage: stage.width,
                scale,
                count,
                ways: ways.size,
                covered,
              }).toEqual({
                view,
                kind,
                stage: stage.width,
                scale,
                count,
                ways: 1,
                covered: 0,
              });
            }
  });

  it("keeps names in sight where the forms leave them room", () => {
    // A laptop at the normal size: the Kreis to 32, the Hain to 20.
    for (const [view, most] of [
      ["kreis", 32],
      ["hain", 20],
    ] as const)
      for (let count = 2; count <= most; count++) {
        const { forms, rows } = layout(view, count, LAPTOP);
        const labels = labelsOf(view, forms, rows, count, LAPTOP, 1, []);
        expect({ view, count, onDemand: labels[0].onDemand ?? false }).toEqual({
          view,
          count,
          onDemand: false,
        });
      }
  });
});
