/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
  readableVideoFit,
  videoAspectOf,
  visibleShareWhenCovering,
} from "./videoFit";

const landscapeTile = { width: 1600, height: 900 };
const portraitTile = { width: 390, height: 700 };
const uprightPhone = videoAspectOf({ width: 720, height: 1280 });
const laptopCamera = videoAspectOf({ width: 1280, height: 720 });
const oldWebcam = videoAspectOf({ width: 640, height: 480 });

describe("videoAspectOf", () => {
  it("is the same shape for every simulcast layer of one camera", () => {
    expect(videoAspectOf({ width: 1280, height: 720 })).toBe(1.78);
    expect(videoAspectOf({ width: 640, height: 360 })).toBe(1.78);
    expect(videoAspectOf({ width: 320, height: 180 })).toBe(1.78);
    expect(videoAspectOf({ width: 720, height: 1280 })).toBe(0.56);
  });

  it("is unknown before the first frame", () => {
    expect(videoAspectOf({ width: 0, height: 0 })).toBeUndefined();
  });
});

describe("visibleShareWhenCovering", () => {
  it("keeps about a third of an upright phone in a landscape tile", () => {
    expect(visibleShareWhenCovering(uprightPhone!, landscapeTile)).toBeCloseTo(
      0.315,
      2,
    );
  });

  it("keeps everything when the shapes match", () => {
    expect(visibleShareWhenCovering(16 / 9, landscapeTile)).toBe(1);
  });

  it("treats unknown sizes as fully visible", () => {
    expect(visibleShareWhenCovering(0, landscapeTile)).toBe(1);
    expect(visibleShareWhenCovering(0.56, { width: 0, height: 0 })).toBe(1);
  });
});

describe("readableVideoFit", () => {
  it("shows an upright phone whole in a landscape tile", () => {
    expect(readableVideoFit("cover", uprightPhone, landscapeTile)).toBe(
      "contain",
    );
  });

  it("still crops a laptop camera in a tall phone tile, as it always did", () => {
    // Cropping keeps under a third of it, but the picture is WIDER than the
    // tile: only the upright phone in a wider tile changes (product decision).
    expect(visibleShareWhenCovering(laptopCamera!, portraitTile)).toBeLessThan(
      0.6,
    );
    expect(readableVideoFit("cover", laptopCamera, portraitTile)).toBe("cover");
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

  it("still crops a picture only a little taller than its tile", () => {
    // 4:3 in 16:9 keeps 75%.
    expect(readableVideoFit("cover", oldWebcam, landscapeTile)).toBe("cover");
    // 0.56 in a 0.9 tile keeps 62%.
    expect(readableVideoFit("cover", 0.56, { width: 900, height: 1000 })).toBe(
      "cover",
    );
  });

  it("keeps the requested fit while the picture's shape is unknown", () => {
    expect(readableVideoFit("cover", undefined, landscapeTile)).toBe("cover");
  });

  it("never crops when contain was asked for", () => {
    expect(readableVideoFit("contain", laptopCamera, landscapeTile)).toBe(
      "contain",
    );
  });

  it("does not flip back and forth around the limit", () => {
    // 0.56 in a 0.9 tile keeps 62%: above the 60% limit, inside the band.
    const inBand = { width: 900, height: 1000 };
    expect(readableVideoFit("cover", 0.56, inBand, "cover")).toBe("cover");
    expect(readableVideoFit("cover", 0.56, inBand, "contain")).toBe("contain");
    // 0.56 in a 0.8 tile keeps 70%: past the band, cropped again.
    const past = { width: 800, height: 1000 };
    expect(readableVideoFit("cover", 0.56, past, "contain")).toBe("cover");
    // And well under the limit it is whole whatever it was before.
    expect(readableVideoFit("cover", 0.56, landscapeTile, "cover")).toBe(
      "contain",
    );
  });
});
