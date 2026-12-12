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
    expect(css).toMatch(/var\(--oriso-glass-filter(-text)?\)/);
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

/** The declarations of every rule whose selector is exactly `selector`. */
const rulesFor = (css: string, selector: string): string =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(([, sel]) => sel.trim().replace(/\s+/g, " ") === selector)
    .map(([, , body]) => body)
    .join("\n");

const DARK_HOST =
  "body.cpd-theme-dark [data-oriso-follow-host], body.cpd-theme-dark-hc [data-oriso-follow-host]";

/**
 * The product owner's review of the light scheme (#250, 9 Dec 2026): in
 * light, menus and sheets with rows of text are the solid ORISO dialog
 * surface, the scrim above a phone sheet is light, the icon-only bar,
 * strip and pills stay glass; dark keeps glass everywhere.
 */
describe("light scheme: text surfaces are the solid dialog colour (#250 review)", () => {
  it("makes menus and sheets the solid dialog surface #eae7e8 without a host", () => {
    const root = rulesFor(glass, ":root");
    expect(root).toMatch(/--oriso-glass-surface-text:\s*#eae7e8;/);
    expect(root).toMatch(/--oriso-glass-tint-text:\s*100%;/);
    expect(root).toMatch(/--oriso-glass-filter-text:\s*none;/);
    // The dialog's shadow, without the glass's white rims.
    const shadow = /--oriso-glass-shadow-text:([^;]*);/.exec(root)?.[1] ?? "";
    expect(shadow).toMatch(/0 16px 24px/);
    expect(shadow).not.toMatch(/rgb\(255 255 255/);
  });

  it("takes the host's dialog surface (surface-container-high) when following the host", () => {
    const host = rulesFor(glass, "[data-oriso-follow-host]");
    expect(host).toMatch(
      /--oriso-glass-surface-text:\s*var\(\s*--cpd-color-bg-subtle-primary/,
    );
    expect(host).toMatch(
      /--oriso-glass-bg-text:\s*color-mix\(\s*in srgb,\s*var\(--oriso-glass-surface-text\)\s*var\(--oriso-glass-tint-text\)/,
    );
  });

  it("keeps the glass on text surfaces in dark", () => {
    const dark = rulesFor(glass, DARK_HOST);
    expect(dark).toMatch(
      /--oriso-glass-surface-text:\s*var\(--oriso-glass-surface\)/,
    );
    expect(dark).toMatch(/--oriso-glass-tint-text:\s*86%/);
    expect(dark).toMatch(
      /--oriso-glass-filter-text:\s*var\(--oriso-glass-filter\)/,
    );
    expect(dark).toMatch(
      /--oriso-glass-shadow-text:\s*var\(--oriso-glass-shadow\)/,
    );
  });

  it("puts a light scrim above a phone sheet in light, the dark one in dark", () => {
    const root = rulesFor(glass, ":root");
    expect(root).toMatch(/--oriso-glass-scrim:\s*rgb\(255 255 255 \/ \d+%\)/);
    expect(root).not.toMatch(/--oriso-glass-scrim:\s*rgb\(12 12 13/);
    expect(rulesFor(glass, DARK_HOST)).toMatch(
      /--oriso-glass-scrim:\s*rgb\(12 12 13 \/ 22%\)/,
    );
    const sheet = read("Sheet.module.css");
    expect(sheet).toContain("background: var(--oriso-glass-scrim)");
    expect(sheet).toContain("backdrop-filter: var(--oriso-glass-scrim-filter)");
  });

  it("is the dialog surface at medium contrast in light, the canvas with an edge at high", () => {
    const medium = rulesFor(
      glass,
      'body.cpd-theme-light[data-oriso-contrast-level="medium"], body.cpd-theme-light[data-oriso-contrast-level="medium"] [data-oriso-follow-host]',
    );
    expect(medium).toMatch(
      /--oriso-glass-bg-text:\s*var\(--cpd-color-bg-subtle-primary/,
    );
    expect(medium).toMatch(
      /--oriso-glass-bg:\s*var\(--cpd-color-bg-subtle-primary/,
    );
    const contrast = block(glass, "body[data-oriso-contrast-level],");
    expect(contrast).toMatch(
      /--oriso-glass-bg-text:\s*var\(--cpd-color-bg-canvas-default/,
    );
    expect(contrast).toMatch(/--oriso-glass-shadow-text:/);
  });

  it("keeps the opaque fallbacks on the text surface, not the glass surface", () => {
    for (const media of [
      "@media (prefers-reduced-transparency: reduce)",
      "@supports not (backdrop-filter: blur(1px))",
    ]) {
      const body = glass.slice(glass.indexOf(media));
      const rule = body.slice(0, body.indexOf("\n}"));
      expect(rule).toMatch(
        /--oriso-glass-bg-text:\s*var\(--oriso-glass-surface-text\)/,
      );
    }
  });

  it.each([
    ["Sheet.module.css", '.sheet[data-sheet="true"]'],
    ["OrisoToolbar.module.css", ".menu"],
    ["AtmospherePicker.module.css", ".popover"],
  ])("%s %s is a text surface", (file, selector) => {
    const rule = rulesFor(read(file), selector);
    expect(rule).toContain("background: var(--oriso-glass-bg-text)");
    expect(rule).toContain("backdrop-filter: var(--oriso-glass-filter-text)");
    expect(rule).toContain("box-shadow: var(--oriso-glass-shadow-text)");
  });

  it("keeps the icon-only strip glass, also as a phone sheet", () => {
    // `.menu.interactions[...]` outranks the sheet's `.sheet[data-sheet]`.
    const rule = rulesFor(
      read("OrisoToolbar.module.css"),
      '.interactions:not([data-sheet]), .menu.interactions[data-sheet="true"]',
    );
    expect(rule).toContain("background: var(--oriso-glass-bg)");
    expect(rule).toContain("backdrop-filter: var(--oriso-glass-filter)");
    expect(rule).toContain("box-shadow: var(--oriso-glass-shadow)");
  });

  it("gives phone sheet rows a larger label and icon in light", () => {
    const root = rulesFor(glass, ":root");
    expect(root).toMatch(/--oriso-sheet-row-label:\s*18px/);
    expect(root).toMatch(/--oriso-sheet-row-icon:\s*24px/);
    const dark = rulesFor(glass, DARK_HOST);
    expect(dark).toMatch(/--oriso-sheet-row-label:\s*17px/);
    expect(dark).toMatch(/--oriso-sheet-row-icon:\s*21px/);
    const rows = rulesFor(
      read("OrisoToolbar.module.css"),
      '.menu[data-sheet="true"] .rowLabel, [data-oriso-follow-host] .menu[data-sheet="true"] .rowLabel',
    );
    expect(rows).toContain("var(--oriso-sheet-row-label)");
    const icons = rulesFor(
      read("OrisoToolbar.module.css"),
      '.menu[data-sheet="true"] .row > svg',
    );
    expect(icons).toContain("var(--oriso-sheet-row-icon)");
  });
});

describe("#253 code review (light rework)", () => {
  it("shows a scroll cue at a sheet's lower edge, covered at the end", () => {
    const rule = rulesFor(
      read("Sheet.module.css"),
      '.sheet[data-sheet="true"]',
    );
    expect(rule).toMatch(/background-attachment:\s*local,\s*scroll/);
    expect(rule).toContain("var(--oriso-glass-bg-text) 40%");
  });

  it("keeps the live pointer's dot in high contrast, where the lens is transparent", () => {
    const rule = rulesFor(
      read("OrisoToolbar.module.css"),
      'body[data-oriso-contrast-level="high"] .toggle[data-state="live"] .pointerDot',
    );
    expect(rule).toMatch(/fill:\s*var\(--oriso-glass-bg\)/);
  });
});
