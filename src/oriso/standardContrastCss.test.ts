/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The declarations of every rule whose selector is exactly `selector`. */
const rulesFor = (css: string, selector: string): string[] =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(([, sel]) => sel.trim().replace(/\s+/g, " ") === selector)
    .map(([, , body]) => body);

/*
 * Following the host's display at STANDARD contrast must not look like its
 * high contrast (Frank, 3 Dec): the floating bar keeps its shadow, the hard
 * outlines belong to `body[data-oriso-contrast-level]` (medium and high).
 */
describe("standard contrast keeps the call's soft depth", () => {
  const toolbar = readFileSync("src/oriso/OrisoToolbar.module.css", "utf8");

  it("floats the bar on a shadow, and outlines it only with more contrast", () => {
    const standard = rulesFor(toolbar, "[data-oriso-follow-host] .bar").join();
    expect(standard).toMatch(/box-shadow:[^;]*0 4px 8px/);
    expect(standard).not.toMatch(/inset/);
    const contrast = rulesFor(
      toolbar,
      "body[data-oriso-contrast-level] [data-oriso-follow-host] .bar",
    ).join();
    expect(contrast).toMatch(/inset 0 0 0 1px/);
  });

  it("draws no outline around the menu at standard contrast", () => {
    const standard = rulesFor(toolbar, "[data-oriso-follow-host] .menu").join();
    expect(standard).not.toMatch(/inset/);
  });

  it("keeps the phone header's rings quiet at standard contrast", () => {
    const header = readFileSync("src/oriso/OrisoHeader.module.css", "utf8");
    for (const [css, selector] of [
      [toolbar, "[data-oriso-follow-host] .mobileTrigger"],
      [header, "[data-oriso-follow-host] .compactWindowButton"],
    ]) {
      const standard = rulesFor(css, selector).join();
      expect(standard).toMatch(/border-interactive-secondary/);
      expect(standard).not.toMatch(/border-interactive-primary/);
    }
  });
});
