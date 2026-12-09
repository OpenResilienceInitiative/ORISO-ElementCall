/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { pondRate } from "./Atmosphere";

describe("pondRate", () => {
  it("wakes five times a second on a desktop with room to spare", () => {
    expect(
      pondRate({ coarsePointer: false, width: 1440, cores: 8, memoryGb: 16 }),
    ).toBe(5);
  });

  it("moves less on a slow machine", () => {
    expect(
      pondRate({ coarsePointer: false, width: 1440, cores: 4, memoryGb: 16 }),
    ).toBe(2);
    expect(
      pondRate({ coarsePointer: false, width: 1440, cores: 8, memoryGb: 4 }),
    ).toBe(2);
  });

  it("moves least on a phone", () => {
    expect(pondRate({ coarsePointer: true, width: 1440, cores: 8 })).toBe(1);
    expect(pondRate({ coarsePointer: false, width: 390, cores: 8 })).toBe(1);
  });

  it("assumes a capable desktop when the browser does not say", () => {
    expect(pondRate({ coarsePointer: false, width: 1440 })).toBe(5);
  });
});
