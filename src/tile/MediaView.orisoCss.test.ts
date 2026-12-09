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

/**
 * Each selector (one per comma) of every rule whose body matches `body`,
 * with its specificity and its place in the sheet.
 */
interface Rule {
  selector: string;
  specificity: [number, number, number];
  order: number;
}
function rulesWhere(
  match: (selector: string) => boolean,
  body: RegExp,
): Rule[] {
  const found: Rule[] = [];
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  let rule: RegExpExecArray | null;
  while ((rule = pattern.exec(css)) !== null) {
    if (!body.test(rule[2])) continue;
    for (const part of splitSelectors(rule[1])) {
      const selector = part.replace(/\s+/g, " ").trim();
      if (match(selector))
        found.push({
          selector,
          specificity: specificity(selector),
          order: rule.index,
        });
    }
  }
  return found;
}

/** Split a selector list at its top-level commas, not those inside `:is()`. */
function splitSelectors(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === "(") depth++;
    else if (list[i] === ")") depth--;
    else if (list[i] === "," && depth === 0) {
      parts.push(list.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(list.slice(start));
  return parts;
}

/**
 * A selector's specificity, as far as this sheet needs it: ids, then
 * classes, attributes and pseudo-classes, then types. `:is()` and `:not()`
 * count as their most specific argument, `:where()` as nothing.
 */
function specificity(selector: string): [number, number, number] {
  const total: [number, number, number] = [0, 0, 0];
  const add = (s: [number, number, number]): void => {
    total[0] += s[0];
    total[1] += s[1];
    total[2] += s[2];
  };
  let rest = selector;
  const fn = /:(is|not|has|where)\(/;
  let m: RegExpExecArray | null;
  while ((m = fn.exec(rest)) !== null) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; depth > 0; i++) {
      if (rest[i] === "(") depth++;
      else if (rest[i] === ")") depth--;
    }
    const inner = rest.slice(m.index + m[0].length, i - 1);
    if (m[1] !== "where")
      add(
        splitSelectors(inner)
          .map(specificity)
          .reduce((a, b) => (compare(a, b) >= 0 ? a : b)),
      );
    rest = rest.slice(0, m.index) + " " + rest.slice(i);
  }
  rest = rest.replace(/\[[^\]]*\]/g, () => {
    total[1]++;
    return " ";
  });
  total[0] += (rest.match(/#[\w-]+/g) ?? []).length;
  total[1] += (rest.match(/\.[\w-]+|:(?!:)[\w-]+/g) ?? []).length;
  total[2] += (
    rest.replace(/[.#:][\w-]+/g, " ").match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []
  ).length;
  return total;
}

function compare(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** Whether rule `a` wins over rule `b` where both match. */
function beats(a: Rule, b: Rule): boolean {
  const c = compare(a.specificity, b.specificity);
  return c > 0 || (c === 0 && a.order > b.order);
}

describe("the specificity helper", () => {
  it("counts like the browser", () => {
    expect(specificity(".media.oriso .nameFull")).toEqual([0, 3, 0]);
    expect(
      specificity('.media.oriso:is(:hover, [data-x="1"]) .nameTag > svg'),
    ).toEqual([0, 4, 1]);
    expect(specificity(".a:where(.b, .c) span")).toEqual([0, 1, 1]);
  });
});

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

/** Split at top-level commas (not inside brackets or parentheses). */
function splitTop(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const ch = list[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) {
      out.push(list.slice(start, i).trim());
      start = i + 1;
    }
  }
  out.push(list.slice(start).trim());
  return out.filter((s) => s !== "");
}

/** A selector's specificity [ids, classes/attributes/pseudo-classes, types]. */
function specificity(selector: string): [number, number, number] {
  const total: [number, number, number] = [0, 0, 0];
  const add = (s: [number, number, number]): void => {
    total[0] += s[0];
    total[1] += s[1];
    total[2] += s[2];
  };
  let i = 0;
  while (i < selector.length) {
    const rest = selector.slice(i);
    const fn = /^:(is|not|where)\(/.exec(rest);
    if (fn) {
      let depth = 1;
      let j = i + fn[0].length;
      for (; j < selector.length && depth > 0; j++) {
        if (selector[j] === "(") depth++;
        else if (selector[j] === ")") depth--;
      }
      const args = selector.slice(i + fn[0].length, j - 1);
      if (fn[1] !== "where")
        add(
          splitTop(args)
            .map(specificity)
            .reduce((m, s) => (compare(s, m) > 0 ? s : m), [0, 0, 0]),
        );
      i = j;
      continue;
    }
    const attr = /^\[[^\]]*\]/.exec(rest);
    const cls = /^\.[\w-]+/.exec(rest);
    const pseudoEl = /^::[\w-]+/.exec(rest);
    const pseudo = /^:[\w-]+/.exec(rest);
    const id = /^#[\w-]+/.exec(rest);
    const type = /^[a-zA-Z][\w-]*/.exec(rest);
    const m = attr ?? cls ?? pseudoEl ?? pseudo ?? id ?? type;
    if (m === null) {
      i++;
      continue;
    }
    if (m === id) total[0]++;
    else if (m === pseudoEl || m === type) total[2]++;
    else total[1]++;
    i += m[0].length;
  }
  return total;
}

function compare(
  a: [number, number, number],
  b: [number, number, number],
): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** Every selector (split at commas) of every rule matching a predicate. */
function selectorsWhere(match: (selector: string) => boolean): string[] {
  const out: string[] = [];
  const pattern = /([^{}]+)\{[^{}]*\}/g;
  let rule: RegExpExecArray | null;
  while ((rule = pattern.exec(css)) !== null)
    for (const sel of splitTop(rule[1].trim())) if (match(sel)) out.push(sel);
  return out;
}

describe("a name beside a shared screen (B11)", () => {
  const beside = (sel: string): boolean =>
    sel.includes('[data-oriso-name-place="beside"]') &&
    sel.includes('[data-oriso-speaking="true"]');

  it("keeps a speaker's fitted name, so it stays in its own place", () => {
    const shown = bodiesWhere((s) => beside(s) && s.includes(".nameShown"));
    expect(shown.join("")).toMatch(/display:\s*inline/);
    const full = bodiesWhere((s) => beside(s) && s.includes(".nameFull"));
    expect(full.join("")).toMatch(/clip-path:\s*inset\(50%\)/);
  });

  it("wins over the rule that shows a speaker's full name", () => {
    // The general rule: speaking (or hover, focus) shows `.nameFull` and
    // hides `.nameShown`. Beside a shared screen the speaker's rule must be
    // the more specific one, or the full name reaches into the neighbour.
    for (const part of [".nameShown", ".nameFull"]) {
      const general = selectorsWhere(
        (sel) =>
          sel.includes('[data-oriso-speaking="true"]') &&
          sel.includes(":is(") &&
          sel.endsWith(part),
      );
      const mine = selectorsWhere((sel) => beside(sel) && sel.endsWith(part));
      expect(general.length).toBeGreaterThan(0);
      expect(mine.length).toBeGreaterThan(0);
      for (const g of general)
        for (const m of mine)
          expect(compare(specificity(m), specificity(g))).toBeGreaterThan(0);
    }
  });

  it("still shows the full name on hover and focus", () => {
    const selectors: string[] = [];
    const pattern = /([^{}]+)\{[^{}]*\}/g;
    let rule: RegExpExecArray | null;
    while ((rule = pattern.exec(css)) !== null)
      if (beside(rule[1])) selectors.push(rule[1]);
    expect(selectors.length).toBeGreaterThan(0);
    for (const sel of selectors)
      expect(sel).toMatch(/:not\(\s*:hover,\s*:focus-within\s*\)/);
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

  it("hides the microphone and the hand's time visually, not from screen readers", () => {
    expect(hidden).toMatch(/clip-path:\s*inset\(50%\)/);
    expect(hidden).not.toMatch(/display:\s*none|visibility:\s*hidden/);
  });

  /*
   * The rules that hide and the rules that show again, for each part a
   * compact capsule or a shortened name keeps for screen readers: a reveal
   * that loses on specificity, or ties and comes first, shows nothing
   * (#248 verification).
   */
  const PARTS: readonly (readonly [string, string])[] = [
    ["the full name", ".nameFull"],
    ["the muted microphone", '.nameTag > svg[data-muted="true"]'],
    ["the hand's time", ".orisoHand > span"],
  ];

  for (const [part, target] of PARTS)
    it(`shows ${part} again on hover and on focus, over the rule that hides it`, () => {
      const hide = rulesWhere(
        (sel) => sel.endsWith(target) && !/:hover|:focus/.test(sel),
        /clip-path:\s*inset\(50%\)/,
      );
      const show = rulesWhere(
        (sel) =>
          sel.endsWith(target) &&
          sel.includes(":hover") &&
          sel.includes(":focus-within"),
        /clip-path:\s*none/,
      );
      expect(hide.length).toBeGreaterThan(0);
      expect(show.length).toBeGreaterThan(0);
      for (const h of hide)
        for (const s of show)
          expect({ part, wins: beats(s, h) }).toEqual({ part, wins: true });
    });

  it("gives the hand's symbol its gap back when the time shows again", () => {
    const back = where(
      (sel) =>
        sel.includes('[data-oriso-name-compact="true"]') &&
        sel.includes(":hover") &&
        sel.trim().endsWith(".orisoHand"),
    ).join();
    expect(back).toMatch(/gap:\s*3px/);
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
