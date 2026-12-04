/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { readableVideoFit, visibleShareWhenCovering } from "./videoFit";

const landscapeTile = { width: 1600, height: 900 };
const portraitTile = { width: 390, height: 700 };
const uprightPhone = { width: 720, height: 1280 };
const laptopCamera = { width: 1280, height: 720 };
const oldWebcam = { width: 640, height: 480 };

describe("visibleShareWhenCovering", () => {
  it("keeps about a third of an upright phone in a landscape tile", () => {
    expect(visibleShareWhenCovering(uprightPhone, landscapeTile)).toBeCloseTo(
      0.316,
      2,
    );
  });

  it("keeps everything when the shapes match", () => {
    expect(visibleShareWhenCovering(laptopCamera, landscapeTile)).toBe(1);
  });

  it("treats unknown sizes as fully visible", () => {
    expect(
      visibleShareWhenCovering({ width: 0, height: 0 }, landscapeTile),
    ).toBe(1);
  });
});

describe("readableVideoFit", () => {
  it("shows an upright phone whole in a landscape tile", () => {
    expect(readableVideoFit("cover", uprightPhone, landscapeTile)).toBe(
      "contain",
    );
  });

  it("shows a laptop camera whole in a tall phone tile", () => {
    expect(readableVideoFit("cover", laptopCamera, portraitTile)).toBe(
      "contain",
    );
  });

  it("still crops a laptop or 4:3 camera in a landscape tile", () => {
    expect(readableVideoFit("cover", laptopCamera, landscapeTile)).toBe(
      "cover",
    );
    expect(readableVideoFit("cover", oldWebcam, landscapeTile)).toBe("cover");
  });

  it("still crops an upright phone in a tall phone tile", () => {
    expect(readableVideoFit("cover", uprightPhone, portraitTile)).toBe("cover");
  });

  it("keeps the requested fit while the picture size is unknown", () => {
    expect(readableVideoFit("cover", undefined, landscapeTile)).toBe("cover");
  });

  it("never crops when contain was asked for", () => {
    expect(readableVideoFit("contain", laptopCamera, landscapeTile)).toBe(
      "contain",
    );
  });
});
