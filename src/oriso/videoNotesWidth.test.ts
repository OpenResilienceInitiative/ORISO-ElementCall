/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
  VIDEO_NOTES_MAX_WIDTH,
  VIDEO_NOTES_MIN_WIDTH,
  videoNotesWidth,
} from "./videoNotesWidth";

describe("videoNotesWidth", () => {
  it("keeps the 312px card on a small laptop window", () => {
    expect(videoNotesWidth(720)).toBe(VIDEO_NOTES_MIN_WIDTH);
    expect(videoNotesWidth(1024)).toBe(VIDEO_NOTES_MIN_WIDTH);
  });

  it("grows with a desktop window", () => {
    expect(videoNotesWidth(1280)).toBe(358);
    expect(videoNotesWidth(1440)).toBe(403);
  });

  it("stops at 440px on a wide screen", () => {
    expect(videoNotesWidth(1920)).toBe(VIDEO_NOTES_MAX_WIDTH);
    expect(videoNotesWidth(2560)).toBe(VIDEO_NOTES_MAX_WIDTH);
  });

  it("takes at most 28% of a desktop window, and under 44% of a narrow one", () => {
    for (const width of [720, 900, 1280, 1440, 1920]) {
      expect(videoNotesWidth(width) / width).toBeLessThanOrEqual(0.44);
    }
    for (const width of [1100, 1440, 1920]) {
      expect(videoNotesWidth(width) / width).toBeLessThanOrEqual(0.285);
    }
  });
});
