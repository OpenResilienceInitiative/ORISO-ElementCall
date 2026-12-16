/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The 1:1's circle leaves room under it for the names, at the chosen name
 * size too (#245): at ×1.5 the two lines under the circle need about 65px,
 * and on a 300px landscape phone a fixed 40px let them run off the stage.
 */
import { describe, expect, it } from "vitest";

import { einzelCircleSize } from "./EinzelgespraechLayout";

describe("the 1:1's circle on a short stage", () => {
  // A phone on its side: 640 wide, 300 high.
  const W = 640;
  const H = 300;

  it("keeps 40px for the names at normal size, as before", () => {
    // (300 - 40 - 40) * 0.86
    expect(einzelCircleSize(W, H, false, 1)).toBe(189);
  });

  it("leaves the names their room at the bigger sizes", () => {
    // ×1.5: 60px under the circle and 60 above it to keep it centred.
    expect(einzelCircleSize(W, H, false, 1.5)).toBe(155);
    const circle = einzelCircleSize(W, H, false, 1.5);
    // Centred, the circle's lower edge leaves the names their 60px.
    expect((H - circle) / 2).toBeGreaterThanOrEqual(60);
  });

  it("does the same while somebody waits alone", () => {
    // Alone: the name (40px at normal size) and the 64px waiting line.
    expect(einzelCircleSize(W, H, true, 1)).toBe(134);
    expect(einzelCircleSize(W, H, true, 1.5)).toBe(100);
  });

  it("never comes out negative", () => {
    expect(einzelCircleSize(W, 50, true, 1.5)).toBe(0);
  });
});
