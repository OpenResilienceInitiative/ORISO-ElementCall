/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { QUIET_FOCUS, focusOnOpen, trackInputModality } from "./inputModality";

describe("focus when a menu opens (#209)", () => {
  trackInputModality(document);
  const title = (): HTMLElement => {
    const p = document.createElement("p");
    p.tabIndex = -1;
    document.body.append(p);
    return p;
  };

  it("draws no ring on the title after a tap, but still focuses it", () => {
    document.dispatchEvent(new Event("pointerdown"));
    const el = title();
    focusOnOpen(el);
    expect(document.activeElement).toBe(el);
    expect(el.hasAttribute(QUIET_FOCUS)).toBe(true);
    // The quiet mark goes with the focus: the next focus shows its ring.
    el.blur();
    expect(el.hasAttribute(QUIET_FOCUS)).toBe(false);
    el.remove();
  });

  it("keeps the ring for a keyboard", () => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    const el = title();
    focusOnOpen(el);
    expect(document.activeElement).toBe(el);
    expect(el.hasAttribute(QUIET_FOCUS)).toBe(false);
    el.remove();
  });
});
