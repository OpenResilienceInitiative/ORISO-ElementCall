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
    // Since #250 the bar takes the shared glass tokens: the soft shadow is
    // the host's glass shadow, the 1px outline the contrast level's.
    const glass = readFileSync("src/oriso/glass.css", "utf8");
    expect(rulesFor(toolbar, ".bar").join()).toMatch(
      /box-shadow:\s*var\(--oriso-glass-shadow\)/,
    );
    const standard = rulesFor(glass, "[data-oriso-follow-host]").join();
    const shadow = /--oriso-glass-shadow:([^;]*);/.exec(standard)?.[1] ?? "";
    expect(shadow).toMatch(/0 16px 24px/);
    expect(shadow).not.toMatch(/border-interactive/);
    const contrast = rulesFor(
      glass,
      "body[data-oriso-contrast-level], body[data-oriso-contrast-level] [data-oriso-follow-host]",
    ).join();
    expect(contrast).toMatch(/inset 0 0 0 1px/);
    expect(contrast).toMatch(/border-interactive-primary/);
  });

  it("draws no outline around the menu at standard contrast", () => {
    // Since the light rework (#250 review) the menu's shadow is the text
    // surface's token: the dialog shadow in light, the glass shadow in
    // dark. Neither carries the contrast level's inset outline.
    const glass = readFileSync("src/oriso/glass.css", "utf8");
    expect(rulesFor(toolbar, ".menu").join()).toMatch(
      /box-shadow:\s*var\(--oriso-glass-shadow-text\)/,
    );
    const light = /--oriso-glass-shadow-text:([^;]*);/.exec(
      rulesFor(glass, ":root").join(),
    )?.[1];
    expect(light).toMatch(/0 16px 24px/);
    expect(light).not.toMatch(/inset|border-interactive/);
    const dark = rulesFor(
      glass,
      "body.cpd-theme-dark [data-oriso-follow-host], body.cpd-theme-dark-hc [data-oriso-follow-host]",
    ).join();
    expect(dark).toMatch(
      /--oriso-glass-shadow-text:\s*var\(--oriso-glass-shadow\)/,
    );
  });

  it("keeps the phone header's buttons quiet at standard contrast", () => {
    const header = readFileSync("src/oriso/OrisoHeader.module.css", "utf8");
    const standard = rulesFor(
      header,
      "[data-oriso-follow-host] .compactWindowButton",
    ).join();
    expect(standard).toMatch(/border-interactive-secondary/);
    expect(standard).not.toMatch(/border-interactive-primary/);
    // The ⋮ is glass without a ring (#250); open, it sits on the lens,
    // which is a ring only in high contrast (glass.css).
    expect(rulesFor(toolbar, ".bar, .mobileTrigger").join()).toMatch(
      /background:\s*var\(--oriso-glass-bg\)/,
    );
    const open = rulesFor(
      toolbar,
      '[data-oriso-follow-host] .mobileTrigger[aria-expanded="true"]',
    ).join();
    expect(open).toMatch(/background:\s*var\(--oriso-lens\)/);
    expect(open).toMatch(/box-shadow:\s*var\(--oriso-lens-shadow\)/);
    expect(open).not.toMatch(/tertiary-selected/);
  });
});
