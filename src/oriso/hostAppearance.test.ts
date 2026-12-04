/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { followsHostAppearance, orisoHeaderTone } from "./hostAppearance";

// ORISO-Frontend#1134 (Frank, 30 Nov): a dark 1:1 next to a light group call.
describe("every ORISO call follows the person's scheme", () => {
  it("follows the host in the ORISO design, whatever the call", () => {
    expect(followsHostAppearance(true)).toBe(true);
    expect(followsHostAppearance(false)).toBe(false);
  });

  it.each([
    ["a 1:1 video stage", true],
    ["a group or Kreis on the atmosphere", false],
  ])("gives %s the person's scheme as its header tone", (_, videoStage) => {
    expect(orisoHeaderTone(true, "dark", videoStage)).toBe("dark");
    expect(orisoHeaderTone(true, "light", videoStage)).toBe("light");
  });

  it("keeps the fixed tones only outside the ORISO design", () => {
    expect(orisoHeaderTone(false, "light", true)).toBe("dark");
    expect(orisoHeaderTone(false, "dark", false)).toBe("light");
  });
});
