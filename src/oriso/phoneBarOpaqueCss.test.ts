/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * ORISO-Frontend#2977: the phone's call bar is opaque. glass.css mixes
 * --oriso-glass-bg on an ancestor, so overriding the tint on the bar changes
 * nothing; the bar has to name its background itself.
 * Asserted on the stylesheet: jsdom paints nothing.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const toolbar = readFileSync("src/oriso/OrisoToolbar.module.css", "utf8");

describe("the phone's call bar", () => {
  it("takes the solid surface colour, unless more contrast is asked for", () => {
    expect(toolbar).toMatch(
      /@media not \(prefers-contrast: more\) \{\s*body:not\(\[data-oriso-contrast-level\]\) \.toolbar\[data-compact\] \{\s*--oriso-glass-bg:\s*var\(--oriso-glass-surface\);/,
    );
  });
});
