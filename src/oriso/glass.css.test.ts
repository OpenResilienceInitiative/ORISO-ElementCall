/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * ORISO call glass (#250, docs/design/call-glass.md): one set of tokens,
 * every floating surface on them.
 */
const read = (file: string): string =>
  readFileSync(join(__dirname, file), "utf8");
const glass = read("glass.css");

/** The body of the first rule whose selector list starts with `selector`. */
function block(css: string, selector: string): string {
  const start = css.indexOf(`${selector}`);
  expect(start, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", start);
  return css.slice(open, css.indexOf("\n}", open));
}

const TOKENS = [
  "--oriso-glass-bg",
  "--oriso-glass-bg-text",
  "--oriso-glass-filter",
  "--oriso-glass-shadow",
  "--oriso-glass-ink",
  "--oriso-lens",
  "--oriso-lens-ink",
  "--oriso-lens-shadow",
  "--oriso-touch-min",
];

describe("ORISO glass tokens (#250)", () => {
  it("declares every token for the document", () => {
    const root = block(glass, ":root {");
    for (const token of TOKENS) expect(root).toContain(`${token}:`);
  });

  it("re-derives the veils where the host's look is decided", () => {
    // A custom property resolves where it is declared: without these the
    // host's surface would never reach the veil.
    const host = block(glass, "[data-oriso-follow-host] {");
    expect(host).toContain("--oriso-glass-surface:");
    expect(host).toContain("--oriso-glass-bg:");
    expect(host).toContain("--oriso-glass-bg-text:");
  });

  it("is opaque with an edge in medium and high contrast, a ring in high", () => {
    const contrast = block(glass, "body[data-oriso-contrast-level],");
    expect(contrast).toMatch(/--oriso-glass-filter:\s*none/);
    expect(contrast).toMatch(
      /--oriso-glass-bg:\s*var\(--cpd-color-bg-canvas-default/,
    );
    const high = block(glass, 'body[data-oriso-contrast-level="high"],');
    expect(high).toMatch(/--oriso-lens:\s*transparent/);
    expect(high).toContain("inset 0 0 0 2px");
  });

  it("keeps the dark glass over a video stage dense, and opaque wherever the glass is", () => {
    // #253 review: a 55% copy in two files stayed see-through in high
    // contrast and let white icons fade over a yellow stage.
    expect(block(glass, ":root {")).toContain(
      "--oriso-glass-bg-dark: rgb(28 28 26 / 72%)",
    );
    const contrast = block(glass, "body[data-oriso-contrast-level],");
    expect(contrast).toContain("--oriso-glass-bg-dark: rgb(28 28 26);");
    for (const file of ["ViewSwitcher.module.css", "WaveBand.module.css"]) {
      const css = read(file);
      expect(css).toContain("var(--oriso-glass-bg-dark)");
      expect(css).not.toContain("rgb(28 28 26 / 55%)");
    }
  });

  it("drops the veil for reduced transparency and without backdrop blur", () => {
    expect(glass).toContain("@media (prefers-reduced-transparency: reduce)");
    expect(glass).toContain("@supports not (backdrop-filter: blur(1px))");
  });

  it.each([
    "OrisoToolbar.module.css",
    "Sheet.module.css",
    "AtmospherePicker.module.css",
    "WaitingLine.module.css",
    "WaveBand.module.css",
    "ViewSwitcher.module.css",
  ])("%s takes the tokens, not its own copy of the glass", (file) => {
    const css = read(file);
    expect(css).toMatch(/var\(--oriso-glass-bg(-text)?\)/);
    expect(css).toContain("var(--oriso-glass-filter)");
    // The recipe's raw values live in glass.css only.
    expect(css).not.toContain("saturate(190%)");
    expect(css).not.toContain("#eae7e8");
  });
});

describe("phone sheets (#250, #253 review)", () => {
  it("turns the sheet's rise off for reduced motion with the sheet's own selector", () => {
    // `.sheet { animation: none }` would lose to `.sheet[data-sheet="true"]`.
    const css = read("Sheet.module.css");
    const reduced = css.slice(css.indexOf("prefers-reduced-motion"));
    expect(reduced).toMatch(
      /\.sheet\[data-sheet="true"\][^{]*\{\s*animation: none/,
    );
  });
});
