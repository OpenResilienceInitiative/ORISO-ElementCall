/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { pondRate } from "./Atmosphere";

describe("pondRate", () => {
  it("wakes five times a second on a desktop", () => {
    expect(
      pondRate({ coarsePointer: false, width: 1440, cores: 8, memoryGb: 16 }),
    ).toBe(5);
  });

  it("wakes three times a second on a machine that reports little memory or few cores", () => {
    expect(
      pondRate({ coarsePointer: false, width: 1440, cores: 8, memoryGb: 4 }),
    ).toBe(3);
    expect(
      pondRate({ coarsePointer: false, width: 1440, cores: 4, memoryGb: 8 }),
    ).toBe(3);
  });

  it("does not trust a core count alone (Firefox resistFingerprinting reports two)", () => {
    expect(pondRate({ coarsePointer: false, width: 1440, cores: 2 })).toBe(5);
  });

  it("wakes twice a second on a phone: a touch screen that is also small", () => {
    expect(pondRate({ coarsePointer: true, width: 390, cores: 8 })).toBe(2);
    expect(pondRate({ coarsePointer: true, width: 1023 })).toBe(2);
    expect(pondRate({ coarsePointer: true, width: 1024 })).toBe(5);
  });

  it("does not treat a narrow desktop window or panel as a phone", () => {
    expect(pondRate({ coarsePointer: false, width: 390, cores: 8 })).toBe(5);
  });

  it("assumes a capable desktop when the browser says nothing", () => {
    expect(pondRate({ coarsePointer: false, width: 1440 })).toBe(5);
  });
});
