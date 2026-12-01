/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Surfaces that follow the person's scheme (ORISO-Frontend#1134, call audit
 * of #2618): their fills and inks are tokens, never fixed colours. A fixed
 * white disc or popover stays light in a dark call, and the per-scheme
 * accent text drawn on it (#ffb4aa in dark) falls to 1.6:1.
 *
 * A literal is allowed only as a var() fallback, and in shadows.
 */
import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const LITERAL =
  /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|\b(?:white|black)\b/i;

/** The value with every var(…) removed, fallbacks included. */
const withoutVars = (value: string): string => {
  let out = "";
  let depth = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (value.startsWith("var(", i)) {
      depth += 1;
      i += 3;
    } else if (depth > 0 && value[i] === "(") depth += 1;
    else if (depth > 0 && value[i] === ")") depth -= 1;
    else if (depth === 0) out += value[i];
  }
  return out;
};

const SURFACES: [string, RegExp][] = [
  ["src/oriso/KreisCentre.module.css", /^\.(?:centre|status)$/],
  [
    "src/oriso/AtmospherePicker.module.css",
    /^\.(?:trigger|popover|text|carrierHint)$/,
  ],
  ["src/oriso/OrisoNotes.module.css", /^\.card$/],
  ["src/settings/DeviceSelection.module.css", /\.options > \*$/],
  ["src/Toast.module.css", /^\.toast(?: > svg)?$/],
];

describe("surfaces that follow the person's scheme take token colours", () => {
  it.each(SURFACES)("%s", (path, selector) => {
    const found: string[] = [];
    let matched = 0;
    postcss.parse(readFileSync(path, "utf8")).walkRules((rule) => {
      if (!selector.test(rule.selector)) return;
      matched += 1;
      rule.walkDecls((decl) => {
        if (!/^(?:background(?:-color)?|color)$/i.test(decl.prop)) return;
        if (LITERAL.test(withoutVars(decl.value)))
          found.push(`${rule.selector} { ${decl.prop}: ${decl.value} }`);
      });
    });
    expect(matched).toBeGreaterThan(0);
    expect(found).toEqual([]);
  });
});

/** The design roles (`--m3-*`) a stylesheet reads. */
const rolesRead = (path: string): string[] => [
  ...new Set(
    [...readFileSync(path, "utf8").matchAll(/var\((--m3-[a-z-]+)/g)].map(
      (m) => m[1],
    ),
  ),
];

describe("the notes menu reads only roles the notes card maps to the scheme", () => {
  // EC#199 review: an unmapped role falls back to its fixed light-theme value
  // (#410001 maroon) and vanishes on the dark menu.
  it("every --m3-* role in ChatMenuDropdown is defined on .card", () => {
    const defined = new Set<string>();
    postcss
      .parse(readFileSync("src/oriso/OrisoNotes.module.css", "utf8"))
      .walkRules(/^\.card$/, (rule) =>
        rule.walkDecls(/^--m3-/, (decl) => {
          defined.add(decl.prop);
        }),
      );
    expect(
      rolesRead("src/oriso/ChatMenuDropdown.module.css").filter(
        (role) => !defined.has(role),
      ),
    ).toEqual([]);
  });
});

describe("the minimised call's speaker band pairs its own fill and inks", () => {
  // EC#199 review: the pip band kept the 92 % white pill while its name took
  // the dark scheme's pale ink.
  const decls = (selector: string): Record<string, string> => {
    const out: Record<string, string> = {};
    postcss
      .parse(readFileSync("src/oriso/WaveBand.module.css", "utf8"))
      .walkRules((rule) => {
        if (rule.selector !== selector) return;
        rule.walkDecls((decl) => {
          out[decl.prop] = decl.value;
        });
      });
    return out;
  };

  it.each([
    ['.band[data-variant="pip"]', "background"],
    ['.band[data-variant="pip"] .name', "color"],
    ['.band[data-variant="pip"][data-speaking="false"] .status', "color"],
  ])("%s sets a token %s", (selector, prop) => {
    const value = decls(selector)[prop];
    expect(value).toBeDefined();
    expect(LITERAL.test(withoutVars(value))).toBe(false);
  });
});
