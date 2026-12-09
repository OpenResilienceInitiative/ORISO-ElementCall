/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Two ORISO tile rules, asserted against the stylesheet itself.
 *
 * Both bugs these pin were selectors that did not match the DOM they were
 * written for, and no rendering test in this repository could see either:
 * jsdom applies no CSS, and the browser harness mounts `OrisoFace` rather
 * than `MediaView`. Both survived a round of review each.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { SHARE_RADIUS } from "../oriso/shape";

// Read from the repository root: vitest runs there, and `import.meta.url` is
// not a file URL once Vite has transformed this module.
// Comments are stripped first: these rules document the selectors they
// REPLACED, so a naive parse reads "`> *` was wrong here" as part of a
// selector and the assertions below fail on their own prose.
const css = readFileSync("src/tile/MediaView.module.css", "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** The declarations of every rule whose selector matches a predicate. */
function bodiesWhere(match: (selector: string) => boolean): string[] {
  const bodies: string[] = [];
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  let rule: RegExpExecArray | null;
  while ((rule = pattern.exec(css)) !== null) {
    if (match(rule[1])) bodies.push(rule[2]);
  }
  return bodies;
}

const reEnables = (): string[] =>
  bodiesWhere((selector) => selector.includes(".oriso")).flatMap((body, i) =>
    /pointer-events:\s*auto/.test(body) ? [String(i)] : [],
  );

describe("only the visible form takes the pointer", () => {
  it("turns every ORISO tile's root off and something back on", () => {
    /*
     * The Einzelgespräch's halves included. They used to rely on a clip path
     * on the ROOT for this, and that clip also cut off the names, which stand
     * under the circle. The clip is the face's now, and a clipped face is
     * hit-tested along its clip.
     */
    const off = bodiesWhere(
      (selector) => selector.trim() === ".media.oriso",
    ).filter((body) => /pointer-events:\s*none/.test(body));
    expect(off.length).toBeGreaterThan(0);
    expect(reEnables().length).toBeGreaterThan(0);
  });

  it("never re-enables the whole chrome layer", () => {
    /*
     * `.fg` is absolutely positioned across the entire tile. The first
     * version of this fix used `> *`, which re-enabled it and handed the
     * transparent square corners straight back — so the fix did nothing while
     * looking exactly right.
     */
    const selectors: string[] = [];
    const pattern = /([^{}]+)\{([^{}]*)\}/g;
    let rule: RegExpExecArray | null;
    while ((rule = pattern.exec(css)) !== null) {
      if (/pointer-events:\s*auto/.test(rule[2])) selectors.push(rule[1]);
    }
    for (const selector of selectors) {
      expect(selector).not.toMatch(/>\s*\*/);
      // `.fg button` is fine; `> .fg` or a bare `.fg` as the subject is not.
      expect(selector).not.toMatch(/\.fg\s*(,|$)/);
    }
  });
});

describe("the names stand under the circle", () => {
  /*
   * Section 2b: plain text under the circle, the left half's name at its
   * left edge and the right half's at its right edge. Dev showed two dark
   * capsules at the top of the circle instead (`place-self: start start`
   * inside the shared box), and jsdom applies no CSS, so only the stylesheet
   * can say where they go.
   */
  const halfChrome = (): string[] =>
    bodiesWhere(
      (selector) =>
        selector.includes('[data-oriso-half="true"] > .fg') &&
        !selector.includes("button"),
    );

  it("moves the chrome layer out of the circle, below it", () => {
    const rules = halfChrome();
    expect(rules.length).toBe(1);
    expect(rules[0]).toMatch(/inset-block-start:\s*calc\(100% \+ \d+px\)/);
    expect(rules[0]).toMatch(/inline-size:\s*50%/);
    // Above every shape in the stage.
    expect(rules[0]).toMatch(/z-index:\s*var\(--oriso-z-names, 6\)/);
  });

  it("puts each name on its own side, its `⋮` on the outside", () => {
    const start = bodiesWhere((selector) =>
      selector.includes('[data-oriso-side="start"] > .fg'),
    );
    const end = bodiesWhere((selector) =>
      selector.includes('[data-oriso-side="end"] > .fg'),
    );
    // Each half's names stand from the circle's middle outward, so on a
    // small circle they may reach past its edge but never into the other
    // half's.
    expect(start.join()).toMatch(/inset-inline-end:\s*50%/);
    expect(end.join()).toMatch(/inset-inline-start:\s*50%/);
    for (const side of [start, end])
      expect(side.join()).toMatch(
        /inline-size:\s*max\(\s*50%,\s*min\(calc\(200px \* var\(--oriso-name-scale, 1\)\), 50vw - 16px\)\s*\)/,
      );
    expect(end.join()).toMatch(/flex-direction:\s*row-reverse/);
  });

  it("drops the capsule for plain text in the design's type", () => {
    const tag = bodiesWhere(
      (selector) =>
        selector.includes('[data-oriso-half="true"] .nameTag') &&
        !selector.includes(">"),
    ).join();
    expect(tag).toMatch(/background:\s*none/);
    // The canvas follows the person's scheme (ORISO-Frontend#1134): the
    // scheme's text colour, the design's ink only as the fallback.
    expect(tag).toMatch(
      /color:\s*var\(--cpd-color-text-primary, rgb\(45 44 40\)\)/,
    );

    const name = bodiesWhere((selector) =>
      selector.includes(".orisoLabel > .name"),
    ).join();
    // At the chosen name size (#245): 14px at normal.
    expect(name).toMatch(
      /font:\s*500 calc\(14px \* var\(--oriso-name-scale, 1\)\)/,
    );
  });

  it("says who is talking in the primary colour and who listens in grey", () => {
    const status = bodiesWhere(
      (selector) => selector.trim() === ".media.oriso .orisoStatus",
    ).join();
    expect(status).toMatch(
      /font:\s*400 calc\(12px \* var\(--oriso-name-scale, 1\)\)/,
    );
    expect(status).toMatch(
      /color:\s*var\(--cpd-color-text-secondary, rgb\(120 118 125\)\)/,
    );
    const speaking = bodiesWhere((selector) =>
      selector.includes('.orisoStatus[data-speaking="true"]'),
    ).join();
    // Text: the legible brand ink, not the fill (a light Träger colour).
    expect(speaking).toMatch(
      /color:\s*var\(--cpd-color-text-action-accent, #a5000a\)/,
    );
  });

  it("never targets a button that is not a child of the tile", () => {
    /*
     * The options button is rendered inside `.fg`, not as a child of the
     * tile, so `[data-oriso-half] > button` never matched anything. `.fg >
     * button` is where it actually is.
     */
    const selectors: string[] = [];
    const pattern = /([^{}]+)\{([^{}]*)\}/g;
    let rule: RegExpExecArray | null;
    while ((rule = pattern.exec(css)) !== null) {
      if (rule[1].includes('[data-oriso-half="true"]')) selectors.push(rule[1]);
    }
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      expect(selector).not.toMatch(/\]\s*>\s*button/);
    }
  });
});

/*
 * S4, design 5a: on video the name always stands in a dark capsule — bare
 * or pale text on a moving picture cannot be read.
 */
describe("a name on video", () => {
  it("always sits in a dark, mostly opaque capsule", () => {
    const [quiet] = bodiesWhere(
      (selector) =>
        selector.includes('[data-oriso-rectangular="true"]') &&
        !selector.includes("speaking") &&
        /\.nameTag\s*$/.test(selector.trim()),
    ).filter((body) => /background:/.test(body));
    const rgba = /background:\s*rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)/.exec(
      quiet ?? "",
    );
    expect(rgba).not.toBeNull();
    const [, r, g, b, alpha] = rgba!.map(Number);
    expect(Math.max(r, g, b)).toBeLessThan(64);
    expect(alpha).toBeGreaterThanOrEqual(70);
  });
});

describe("a shared screen in the ORISO design (#2233, R25)", () => {
  it("is a rectangle with the design's slight corner, wherever it is drawn", () => {
    /*
     * On the tile itself rather than on the spotlight around it: the
     * spotlight's `.contents` drops its corner to 0 when maximised, and the
     * grove's fixed slot has none of its own.
     */
    const bodies = bodiesWhere((selector) =>
      selector.includes('[data-oriso-share="true"]'),
    );
    expect(bodies.join()).toContain(
      `--media-view-border-radius: ${SHARE_RADIUS}`,
    );
  });
});

/*
 * The name size (#245) reaches the names through one custom property; a
 * typo in either selector would switch the setting off without a sound.
 */
describe("the name size", () => {
  it("sets the factor for 'Groß' and 'Sehr groß'", () => {
    const at = (size: string): string[] =>
      bodiesWhere(
        (sel) => sel.trim() === `[data-oriso-name-size="${size}"] .media.oriso`,
      );
    expect(at("gross").join()).toMatch(/--oriso-name-scale:\s*1\.25/);
    expect(at("sehrGross").join()).toMatch(/--oriso-name-scale:\s*1\.5/);
  });

  it("scales the capsule's type and height with it", () => {
    const capsule = bodiesWhere(
      (sel) => sel.trim() === ".media.oriso .nameTag",
    ).join();
    expect(capsule).toMatch(
      /font-size:\s*calc\(12px \* var\(--oriso-name-scale, 1\)\)/,
    );
    expect(capsule).toMatch(
      /block-size:\s*calc\(26px \* var\(--oriso-name-scale, 1\)\)/,
    );
  });
});

/*
 * A compact capsule (#245) keeps its muted microphone and its hand's time
 * for screen readers only, and shows them again on hover and on focus.
 */
describe("a compact capsule", () => {
  // Selectors as one line: the formatter breaks long ones.
  const where = (match: (sel: string) => boolean): string[] =>
    bodiesWhere((sel) => match(sel.replace(/\s+/g, " ")));
  const hidden = where((sel) =>
    sel.includes('[data-oriso-name-compact="true"] .orisoHand > span'),
  ).join();
  const shown = where(
    (sel) =>
      sel.includes(":hover") &&
      sel.includes('[data-oriso-name-compact="true"]') &&
      sel.includes(".orisoHand > span"),
  ).join();

  it("hides the microphone and the hand's time visually, not from screen readers", () => {
    expect(hidden).toMatch(/clip-path:\s*inset\(50%\)/);
    expect(hidden).not.toMatch(/display:\s*none|visibility:\s*hidden/);
  });

  it("shows them again on hover and on focus", () => {
    expect(shown).toMatch(/clip-path:\s*none/);
    expect(
      where(
        (sel) =>
          sel.includes(":focus-within") &&
          sel.includes('[data-oriso-name-compact="true"]'),
      ).length,
    ).toBeGreaterThan(0);
  });
});

describe("a name on the lower edge", () => {
  it("follows the layout's shift onto the stage", () => {
    const body = bodiesWhere(
      (sel) =>
        sel.trim() === '.media.oriso[data-oriso-name-place="bottom"] .nameTag',
    ).join();
    expect(body).toMatch(/left:\s*calc\(50% \+ var\(--oriso-name-dx, 0px\)\)/);
  });
});
