/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { conversationStartOf } from "./waitingAlone";

const m = (
  userId: string,
  ts: number,
): { userId: string; createdTs: () => number } => ({
  userId,
  createdTs: () => ts,
});

describe("conversationStartOf (#210)", () => {
  it("is null while one person waits alone", () => {
    expect(conversationStartOf([m("@a", 1000)])).toBeNull();
    expect(conversationStartOf([])).toBeNull();
    expect(conversationStartOf(undefined)).toBeNull();
  });

  it("is the moment the second person joined, not the first", () => {
    expect(conversationStartOf([m("@b", 5000), m("@a", 1000)])).toBe(5000);
  });

  it("counts people, not devices", () => {
    expect(
      conversationStartOf([m("@a", 1000), m("@a", 2000), m("@b", 9000)]),
    ).toBe(9000);
    expect(conversationStartOf([m("@a", 1000), m("@a", 2000)])).toBeNull();
  });

  it("skips a membership that cannot say when it began", () => {
    const broken = {
      userId: "@c",
      createdTs: (): number => {
        throw new Error("no timestamp");
      },
    };
    expect(conversationStartOf([m("@a", 1000), broken])).toBeNull();
  });
});
