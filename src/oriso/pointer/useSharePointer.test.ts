/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { MAX_POINTERS, pointerFull } from "./useSharePointer";
import { type PointersByShare } from "./PointerChannel";

const on = (share: string, n: number): [string, never[]] => [
  share,
  Array.from({ length: n }, (_, i) => ({
    identity: `@p${i}:oriso.org:D`,
    userId: `@p${i}:oriso.org`,
    x: 0.5,
    y: 0.5,
    at: 1,
  })) as never[],
];

describe("whether I have to wait to point (#234, #240 review)", () => {
  it("waits at exactly MAX_POINTERS on the shared screen, not before", () => {
    const share = "@cyrus:oriso.org:S";
    const below: PointersByShare = new Map([on(share, MAX_POINTERS - 1)]);
    const at: PointersByShare = new Map([on(share, MAX_POINTERS)]);
    expect(pointerFull(below, [share], MAX_POINTERS)).toBe(false);
    expect(pointerFull(at, [share], MAX_POINTERS)).toBe(true);
  });

  it("counts per screen: a second, free screen keeps the pointer free", () => {
    const a = "@cyrus:oriso.org:S";
    const b = "@dana:oriso.org:S";
    const m: PointersByShare = new Map([on(a, MAX_POINTERS), on(b, 1)]);
    expect(pointerFull(m, [a, b], MAX_POINTERS)).toBe(false);
    expect(
      pointerFull(new Map([on(a, 2), on(b, 2)]), [a, b], MAX_POINTERS),
    ).toBe(false);
    expect(
      pointerFull(
        new Map([on(a, MAX_POINTERS), on(b, MAX_POINTERS)]),
        [a, b],
        MAX_POINTERS,
      ),
    ).toBe(true);
  });

  it("is never full while nobody else shares", () => {
    expect(pointerFull(new Map(), [], MAX_POINTERS)).toBe(false);
  });
});
