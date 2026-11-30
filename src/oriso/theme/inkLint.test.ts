/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { lintInk, usedVars } from "./inkLint";

const rules = (css: string): string[] =>
  lintInk(css).map((finding) => finding.rule);

describe("usedVars", () => {
  it("reads the variable a value draws with, not its fallback", () => {
    expect(usedVars("var(--a, var(--b, #fff))")).toEqual(["--a"]);
    expect(usedVars("2px solid var(--a) var(--b)")).toEqual(["--a", "--b"]);
    expect(usedVars("#fff")).toEqual([]);
  });
});

describe("brand-text-contrast", () => {
  it.each([
    ".a { color: var(--oriso-primary, #a5000a); }",
    ".a { color: var(--m3-primary); }",
    ".a { fill: var(--cpd-color-bg-action-primary-rest); }",
    ".a { stroke: var(--cpd-color-bg-accent-rest); }",
    ".a { outline: 2px solid var(--oriso-primary-hover); }",
    ".a { caret-color: var(--m3-primary-container); }",
  ])("flags a brand fill drawn as ink: %s", (css) => {
    expect(rules(css)).toEqual(["brand-text-contrast"]);
  });

  it("follows a local alias of a brand fill", () => {
    expect(
      rules(
        ".card { --ink: var(--m3-primary); --m3-primary: var(--cpd-color-bg-action-primary-rest); } .notice { color: var(--ink); }",
      ),
    ).toEqual(["brand-text-contrast"]);
  });

  it.each([
    ".a { color: var(--cpd-color-text-action-accent, #a5000a); }",
    ".a { color: var(--oriso-primary-text, #a5000a); }",
    ".a { outline: 2px solid var(--cpd-color-border-focused); }",
    ".a { background: var(--oriso-primary); }",
    ".a { border-color: var(--oriso-primary); background: var(--oriso-primary); }",
    ".a { color: var(--m3-primary-fixed); }",
  ])("lets the legible ink and fills through: %s", (css) => {
    expect(rules(css)).toEqual([]);
  });

  it("skips a declaration with a reasoned ignore comment", () => {
    expect(
      rules(
        ".a {\n  /* ink-lint-ignore: decorative waveform, not text */\n  color: var(--oriso-primary);\n}",
      ),
    ).toEqual([]);
    // Without a reason it does not count.
    expect(
      rules(
        ".a {\n  /* ink-lint-ignore: */\n  color: var(--oriso-primary);\n}",
      ),
    ).toEqual(["brand-text-contrast"]);
  });
});

describe("paired-ink", () => {
  it.each([
    // A literal white on a Träger fill: fine on red, gone on yellow.
    ".badge { background: var(--oriso-primary, #a5000a); color: #fff; }",
    ".a { background: var(--cpd-color-bg-action-primary-rest); color: white; }",
    // A canvas ink on a brand fill.
    ".a { background: var(--cpd-color-bg-action-primary-rest); color: var(--cpd-color-text-primary); }",
    // The brand's ink on another fill ("Gast wählt" / "Auflegen", FE#1134).
    ".a { background: var(--cpd-color-bg-action-secondary-rest); color: var(--cpd-color-text-on-solid-primary); }",
    ".a { background: var(--cpd-color-bg-critical-primary); color: var(--cpd-color-text-on-solid-primary); }",
    ".a { background: var(--m3-primary-container); color: var(--m3-on-primary); }",
  ])("flags a fill with an ink not made for it: %s", (css) => {
    expect(rules(css)).toEqual(["paired-ink"]);
  });

  it.each([
    ".a { background: var(--oriso-primary); color: var(--oriso-on-primary, #fff); }",
    ".a { background: var(--cpd-color-bg-action-primary-rest); color: var(--cpd-color-text-on-solid-primary); }",
    ".a { background: var(--cpd-color-bg-badge-info); color: var(--cpd-color-text-badge-info); }",
    ".a { background: var(--cpd-color-bg-canvas-default); color: var(--cpd-color-text-action-accent); }",
    ".a { background: var(--cpd-color-bg-critical-subtle); color: var(--cpd-color-text-critical-primary); }",
    // A fixed colour on a fixed fill does not depend on the Träger.
    ".hangup { background: var(--oriso-critical, #b1005e); color: #fff; }",
    // A tint over a surface has no single fill to pair with.
    ".a { background: color-mix(in srgb, var(--m3-primary) 8%, transparent); color: var(--cpd-color-text-primary); }",
    ".a { background: var(--oriso-primary); color: currentColor; }",
  ])("lets a matching pair through: %s", (css) => {
    expect(rules(css)).toEqual([]);
  });

  it("reports where the ink is", () => {
    const [finding] = lintInk(
      ".badge {\n  background: var(--oriso-primary);\n  color: #fff;\n}",
    );
    expect(finding).toMatchObject({ line: 3, selector: ".badge" });
  });
});
