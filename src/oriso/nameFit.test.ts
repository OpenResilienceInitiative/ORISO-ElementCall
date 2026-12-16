/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Variant B (#245, Frank 8 Dec 2026): a name is shown in one line, as much
 * of it as fits — the full name, a short name, or the number alone — never
 * wrapped into syllables.
 */
import { describe, expect, it } from "vitest";

import { nameFit, numberName, shortName } from "./nameFit";

describe("the short name", () => {
  it("keeps the animal and the number of a pseudonym", () => {
    expect(shortName("ruhiger Fuchs 432")).toBe("Fuchs 432");
    expect(shortName("freundliches Reh 215")).toBe("Reh 215");
  });

  it("keeps a person's first name and initial, without role or title", () => {
    expect(shortName("Susanne P. · Beraterin")).toBe("Susanne P.");
    expect(shortName("Mehmet Yılmaz")).toBe("Mehmet Y.");
    expect(shortName("Dr. Anna-Lena Großkopf · Supervision")).toBe(
      "Anna-Lena G.",
    );
  });

  it("keeps the person rather than the word 'Beratung'", () => {
    expect(shortName("Beratung · Frau Keller")).toBe("Frau Keller");
  });

  it("leaves a name that is already short", () => {
    expect(shortName("Ida")).toBe("Ida");
  });

  it("leaves a bare number as it is, without a leading space", () => {
    expect(shortName("432")).toBe("432");
  });
});

describe("the number alone", () => {
  it("is the number that tells two foxes apart", () => {
    expect(numberName("ruhiger Fuchs 432")).toBe("432");
  });

  it("is the initials where there is no number", () => {
    expect(numberName("Mehmet Yılmaz")).toBe("MY");
    expect(numberName("Beratung · Frau Keller")).toBe("FK");
  });

  it("tells two one-word names apart by their first three letters", () => {
    // "A" was both Anna and Andreas (#248 review).
    expect(numberName("Anna")).toBe("Ann");
    expect(numberName("Andreas")).toBe("And");
    expect(numberName("Ida")).toBe("Ida");
  });
});

describe("how much of a name fits", () => {
  // "ruhiger Fuchs 432" is 17 letters: about 143px as a capsule at normal
  // size, "Fuchs 432" about 87px, "432" about 45px.
  const name = "ruhiger Fuchs 432";

  it("shows the full name where it fits", () => {
    expect(nameFit(name, 150)).toEqual({ tier: "full", text: name });
  });

  it("steps down to the short name, then to the number", () => {
    expect(nameFit(name, 100)).toEqual({ tier: "short", text: "Fuchs 432" });
    expect(nameFit(name, 60)).toEqual({ tier: "number", text: "432" });
  });

  it("still shows the number where nothing fits", () => {
    expect(nameFit(name, 10)).toEqual({ tier: "number", text: "432" });
  });

  it("steps down sooner at a bigger name size", () => {
    expect(nameFit(name, 150, 1.5)).toEqual({
      tier: "short",
      text: "Fuchs 432",
    });
  });

  it("leaves room for a raised hand beside the name", () => {
    // The hand with its time takes about 61px at normal size.
    expect(nameFit(name, 150, 1, 61).tier).toBe("short");
  });
});
