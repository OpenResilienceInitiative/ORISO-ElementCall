/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
  coverScale,
  splitName,
  NAME_TAIL_CHARS,
  SHARE_RADIUS,
  rectangularStage,
  roundStage,
} from "./shape";

describe("cutting a name that does not fit", () => {
  it("keeps the number that tells two foxes apart", () => {
    // A plain ellipsis gives "naher O…", which removes the one part of a
    // pseudonym that identifies anybody.
    const { head, tail } = splitName("naher Otter 303");
    expect(head + tail).toBe("naher Otter 303");
    expect(tail).toBe(" 303");
  });

  it("protects exactly the tail it promises", () => {
    expect(splitName("ruhiger Fuchs 432").tail).toHaveLength(NAME_TAIL_CHARS);
  });

  it("never cuts a letter in half", () => {
    /*
     * The two pieces are rendered in separate spans, so a cut between the
     * halves of a surrogate pair comes out as two replacement glyphs. A
     * pseudonym is somebody's name here, and mangling it is not cosmetic.
     *
     * `\u{1D49C}` is a supplementary-plane letter: one code point, two
     * UTF-16 units. Fourth from the end, a UTF-16 slice splits it.
     */
    const name = "Fuchs \u{1D49C} 43";
    const { head, tail } = splitName(name);
    expect(head + tail).toBe(name);
    expect(head).not.toMatch(/[\uD800-\uDBFF]$/);
    expect(tail).not.toMatch(/^[\uDC00-\uDFFF]/);
    // Four code points of tail, which is what `NAME_TAIL_CHARS` promises.
    expect([...tail]).toHaveLength(NAME_TAIL_CHARS);
  });

  it("leaves a short name whole, with nothing to protect", () => {
    expect(splitName("Mika")).toEqual({ head: "Mika", tail: "" });
    expect(splitName("Ida")).toEqual({ head: "Ida", tail: "" });
  });

  it("never loses or invents a character", () => {
    for (const name of [
      "a",
      "ab",
      "abcde",
      "ruhiger Fuchs 432",
      "   padded   ",
      "Übergroße Nachtigall 7",
    ]) {
      const { head, tail } = splitName(name);
      expect(head + tail).toBe(name.trim());
    }
  });
});

describe("covering a leaning frame", () => {
  it("needs no growth when the form is upright", () => {
    expect(coverScale(0)).toBe(1);
  });

  it("grows by cos + sin, which is what a rotated square needs", () => {
    // 11 degrees is the design's widest lean. Without this a camera shows
    // four wedges of background in the corners.
    expect(coverScale(11)).toBeCloseTo(
      Math.cos((11 * Math.PI) / 180) + Math.sin((11 * Math.PI) / 180),
      10,
    );
  });

  it("does not care which way the form leans", () => {
    expect(coverScale(-7.3)).toBeCloseTo(coverScale(7.3), 10);
  });
});

describe("the spotlight's forms (#2233)", () => {
  it("draws people as rounded rectangles in every spotlight layout", () => {
    for (const type of [
      "spotlight-landscape",
      "spotlight-portrait",
      "spotlight-expanded",
    ])
      expect(rectangularStage(type, false)).toBe(true);
  });

  it("keeps the one-to-one video stage's rectangles", () => {
    expect(rectangularStage("one-on-one", true)).toBe(true);
  });

  it("leaves the grove, the Einzelgespräch and the minimised call alone", () => {
    for (const type of ["grid", "one-on-one", "pip"])
      expect(rectangularStage(type, false)).toBe(false);
  });

  it("draws both people of a 1:1 beside a shared screen as circles (#2233)", () => {
    for (const type of ["spotlight-landscape", "spotlight-portrait"])
      expect(roundStage(type, true)).toBe(true);
  });

  it("keeps a group's spotlight rectangles and the 1:1's own stages", () => {
    expect(roundStage("spotlight-landscape", false)).toBe(false);
    for (const type of ["one-on-one", "grid", "pip"])
      expect(roundStage(type, true)).toBe(false);
  });

  it("gives a shared screen the design's slight 24px corner", () => {
    expect(SHARE_RADIUS).toBe("var(--cpd-space-6x)");
  });
});
