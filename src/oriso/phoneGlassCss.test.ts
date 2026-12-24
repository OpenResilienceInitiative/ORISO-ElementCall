/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * ORISO-Frontend#2977: a counsellor's phone froze in a call. On a phone the
 * bar and the header lie over live video, and a backdrop blur there is
 * recomputed for every video frame on top of decoding and encryption. On a
 * phone they get an opaque surface instead; the desktop keeps its glass.
 * Asserted on the stylesheets: jsdom paints nothing.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");
const rules = (css: string): [string, string][] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);
const body = (css: string, selector: string): string =>
  rules(strip(css))
    .filter(([s]) => s === selector)
    .map(([, b]) => b)
    .join("\n");

const toolbar = readFileSync("src/oriso/OrisoToolbar.module.css", "utf8");
const inCall = readFileSync("src/room/InCallView.module.css", "utf8");
const glass = readFileSync("src/oriso/glass.css", "utf8");

describe("glass on a phone", () => {
  it("the compact (phone) bar has no backdrop blur and an opaque surface", () => {
    const compact = body(toolbar, ".toolbar[data-compact]");
    expect(compact).toMatch(/--oriso-glass-filter:\s*none/);
    expect(compact).toMatch(/--oriso-glass-tint:\s*100%/);
  });

  it("the desktop bar keeps its glass", () => {
    // The blur is the shared token (glass.css); only the compact bar turns
    // it off.
    expect(body(toolbar, ".toolbar")).not.toMatch(/--oriso-glass-filter/);
    expect(body(toolbar, ".bar,\n.mobileTrigger")).toMatch(
      /backdrop-filter:\s*var\(--oriso-glass-filter\)/,
    );
    expect(body(glass, ":root")).toMatch(
      /--oriso-glass-filter:\s*blur\(24px\)/,
    );
  });

  it("the phone header over the scrolled stage is opaque, not blurred", () => {
    const header = body(
      inCall,
      '.inRoom[data-stage-scrolled="true"] > .orisoMobileHeader',
    );
    expect(header).not.toMatch(/backdrop-filter:\s*blur/);
    expect(header).toMatch(/background:\s*rgb\(250 247 245\)/);
  });

  it("the phone's reaction sheet keeps the 44px touch target (#250)", () => {
    expect(body(toolbar, ".interactions")).toMatch(
      /--oriso-reaction-px:\s*44px/,
    );
    // Only the popover may shrink; the sheet wraps instead.
    expect(body(toolbar, ".interactions:not([data-sheet])")).not.toBe("");
    expect(strip(toolbar)).not.toMatch(
      /\.interactions\s*\{\s*--oriso-reaction-px:\s*38px/,
    );
  });
});
