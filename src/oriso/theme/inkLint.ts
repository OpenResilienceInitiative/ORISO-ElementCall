/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The two colour lint rules of ORISO-Frontend (#2618), ported to the call's
 * token names. The app runs them in stylelint
 * (`scripts/stylelint/brand-text-contrast.cjs`, `.../paired-ink.cjs`); this
 * repository has no stylelint, so the same logic runs over PostCSS here and
 * `inkLint.css.test.ts` applies it to the call's own stylesheets in vitest.
 *
 * - brand-text-contrast: a Träger colour is a fill. Drawn as text, an icon, a
 *   stroke or a focus ring it can be unreadable (yellow #f9a825 on the light
 *   canvas is 1.9:1). The engine derives a legible brand ink for that:
 *   `--cpd-color-text-action-accent` per scheme, `--oriso-primary-text` for
 *   the call's fixed light chrome.
 * - paired-ink: the background and the text colour of one rule must be made
 *   for each other. The ink on a brand fill is its on-colour
 *   (`--cpd-color-text-on-solid-primary`, `--oriso-on-primary`); an ink made
 *   for the canvas, or a literal like `#fff`, reads for the default red and
 *   vanishes for a yellow Träger.
 *
 * Pure module: CSS text in, findings out. No filesystem.
 */
import postcss, { type Declaration, type Root, type Rule } from "postcss";

export type InkRuleName = "brand-text-contrast" | "paired-ink";

export interface InkFinding {
  rule: InkRuleName;
  line: number;
  selector: string;
  message: string;
}

/** Custom properties a value actually uses: not a var() nested as another var()'s fallback. */
export const usedVars = (value: string): string[] => {
  const names: string[] = [];
  let depth = 0;
  for (let i = 0; i < value.length; i += 1) {
    if (value.startsWith("var(", i)) {
      if (depth === 0) {
        const name = /^var\(\s*(--[\w-]+)/.exec(value.slice(i));
        if (name) names.push(name[1]);
      }
      depth += 1;
      i += 3;
    } else if (value[i] === "(" && depth > 0) {
      depth += 1;
    } else if (value[i] === ")" && depth > 0) {
      depth -= 1;
    }
  }
  return names;
};

/**
 * Colour families. A fill token belongs to the family of the surface it
 * paints; an ink token to the family it was computed against.
 */
type Family =
  | "brand"
  | "brand-container"
  | "info"
  | "critical"
  | "critical-subtle"
  | "surface";

const FILLS: [RegExp, Family][] = [
  [
    /^--(?:oriso-primary(?:-hover)?|m3-primary(?:-hover)?|cpd-color-bg-action-primary-(?:rest|hovered|pressed)|cpd-color-bg-accent-(?:rest|hovered|pressed))$/,
    "brand",
  ],
  [
    /^--(?:m3-primary-container|cpd-color-bg-accent-selected|cpd-color-bg-badge-accent)$/,
    "brand-container",
  ],
  [
    /^--(?:m3-secondary-container|cpd-color-bg-badge-info|cpd-color-bg-info-subtle)$/,
    "info",
  ],
  [
    /^--(?:oriso-critical|m3-error|cpd-color-bg-critical-(?:primary|hovered))$/,
    "critical",
  ],
  [
    /^--(?:m3-error-container|cpd-color-bg-critical-subtle(?:-hovered)?)$/,
    "critical-subtle",
  ],
  [
    /^--(?:m3-surface[\w-]*|m3-background|cpd-color-bg-canvas-default|cpd-color-bg-subtle-(?:primary|secondary)|cpd-color-bg-action-(?:secondary|tertiary)-[\w-]+|cpd-color-bg-badge-default|cpd-color-theme-bg)$/,
    "surface",
  ],
];

const INKS: [RegExp, Family][] = [
  [
    /^--(?:oriso-on-primary|m3-on-primary|cpd-color-(?:text|icon)-on-solid-primary)$/,
    "brand",
  ],
  [
    /^--(?:m3-on-primary-container|cpd-color-text-badge-accent)$/,
    "brand-container",
  ],
  [/^--(?:m3-on-secondary-container|cpd-color-text-badge-info)$/, "info"],
  [/^--(?:m3-on-error|oriso-on-critical)$/, "critical"],
  [/^--m3-on-error-container$/, "critical-subtle"],
  [
    /^--(?:m3-on-surface(?:-variant)?|m3-on-background|oriso-primary-text|cpd-color-text-(?:primary|secondary|placeholder|disabled|action-primary|action-accent|critical-primary|success-primary|info-primary|link-external)|cpd-color-icon-(?:primary|secondary|tertiary|quaternary|disabled)(?:-alpha)?|cpd-color-icon-(?:accent|critical|success|info)-primary)$/,
    "surface",
  ],
];

/** Inks a family's fill may carry besides its own. */
const ALSO_READS_ON: Partial<Record<Family, Family[]>> = {
  // Compound draws the critical text on its subtle critical fill.
  "critical-subtle": ["surface"],
};

const familyOf = (
  name: string,
  table: [RegExp, Family][],
): Family | undefined => table.find(([pattern]) => pattern.test(name))?.[1];

/** The Träger fills: what must not be drawn as text, icon, stroke or ring. */
const BRAND_FILL =
  /^--(?:oriso-primary(?:-hover)?|m3-primary(?:-hover|-container)?|cpd-color-bg-action-primary-(?:rest|hovered|pressed)|cpd-color-bg-accent-(?:rest|hovered|pressed|selected)|cpd-color-bg-badge-accent)$/;

const INK_PROPERTIES =
  /^(?:color|fill|stroke|caret-color|-webkit-text-fill-color|text-decoration-color|outline|outline-color)$/i;

const LITERAL_COLOUR =
  /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|\b(?:white|black)\b/i;

/**
 * Local custom properties of a stylesheet (`--m3-primary: var(--cpd-…)`), so
 * an alias of a brand fill is still a brand fill. Followed a few steps; a
 * name defined twice keeps every definition.
 */
const aliases = (root: Root): Map<string, string[]> => {
  const map = new Map<string, string[]>();
  root.walkDecls((decl) => {
    if (!decl.prop.startsWith("--")) return;
    map.set(decl.prop, [...(map.get(decl.prop) ?? []), decl.value]);
  });
  return map;
};

/** The token names a value draws with, through the stylesheet's aliases. */
const resolvedVars = (
  value: string,
  local: Map<string, string[]>,
): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  let frontier = usedVars(value);
  for (let step = 0; step < 4 && frontier.length; step += 1) {
    const next: string[] = [];
    for (const name of frontier) {
      if (seen.has(name)) continue;
      seen.add(name);
      out.push(name);
      for (const definition of local.get(name) ?? [])
        next.push(...usedVars(definition));
    }
    frontier = next;
  }
  return out;
};

const lineOf = (decl: Declaration): number => decl.source?.start?.line ?? 0;

const selectorOf = (decl: Declaration): string =>
  decl.parent?.type === "rule" ? (decl.parent as Rule).selector : "";

const brandTextContrast = (
  root: Root,
  local: Map<string, string[]>,
): InkFinding[] => {
  const found: InkFinding[] = [];
  root.walkDecls((decl) => {
    if (!INK_PROPERTIES.test(decl.prop)) return;
    const token = resolvedVars(decl.value, local).find((name) =>
      BRAND_FILL.test(name),
    );
    if (!token) return;
    found.push({
      rule: "brand-text-contrast",
      line: lineOf(decl),
      selector: selectorOf(decl),
      message:
        `"${token}" is a brand fill colour and may be unreadable as ${decl.prop}. ` +
        "Use var(--cpd-color-text-action-accent) (per scheme) or var(--oriso-primary-text) (the fixed light chrome); keep the fill token for backgrounds.",
    });
  });
  return found;
};

const pairedInk = (root: Root, local: Map<string, string[]>): InkFinding[] => {
  const found: InkFinding[] = [];
  root.walkRules((node) => {
    let fill: { family: Family; token: string } | null = null;
    let ink: { decl: Declaration; family?: Family; token: string } | null =
      null;
    node.each((child) => {
      if (child.type !== "decl") return;
      if (/^background(?:-color)?$/i.test(child.prop)) {
        // A tint or gradient over a surface has no single fill to pair with.
        if (/color-mix\(|gradient\(/i.test(child.value)) return;
        for (const name of resolvedVars(child.value, local)) {
          const family = familyOf(name, FILLS);
          if (family) {
            fill = { family, token: name };
            break;
          }
        }
      } else if (/^color$/i.test(child.prop)) {
        const names = resolvedVars(child.value, local);
        const known = names
          .map((name) => ({ name, family: familyOf(name, INKS) }))
          .find((entry) => entry.family);
        if (known) {
          ink = { decl: child, family: known.family, token: known.name };
        } else if (
          names.length === 0 &&
          LITERAL_COLOUR.test(child.value) &&
          !/currentcolor|inherit|transparent/i.test(child.value)
        ) {
          ink = { decl: child, token: child.value };
        }
      }
    });
    if (!fill || !ink) return;
    const { family: fillFamily, token: fillToken } = fill as {
      family: Family;
      token: string;
    };
    const {
      decl,
      family: inkFamily,
      token: inkToken,
    } = ink as {
      decl: Declaration;
      family?: Family;
      token: string;
    };
    if (inkFamily === undefined) {
      // A literal ink only fails on a fill that changes with the Träger.
      if (fillFamily !== "brand" && fillFamily !== "brand-container") return;
    } else if (
      inkFamily === fillFamily ||
      ALSO_READS_ON[fillFamily]?.includes(inkFamily)
    ) {
      return;
    }
    found.push({
      rule: "paired-ink",
      line: lineOf(decl),
      selector: node.selector,
      message: `"${inkToken}" is not the ink for the fill "${fillToken}" (${fillFamily}). Use that fill's own on-colour so the label stays legible for every Träger colour.`,
    });
  });
  return found;
};

/**
 * Both rules over one stylesheet. A declaration preceded by
 * `/* ink-lint-ignore: <reason> *\/` is skipped; the reason is mandatory.
 */
export const lintInk = (css: string): InkFinding[] => {
  const root = postcss.parse(css);
  const ignored = new Set<number>();
  root.walkComments((comment) => {
    const match = /^ink-lint-ignore:\s*(\S.*)$/.exec(comment.text.trim());
    if (!match) return;
    const next = comment.next();
    if (next?.source?.start) ignored.add(next.source.start.line);
  });
  const local = aliases(root);
  return [...brandTextContrast(root, local), ...pairedInk(root, local)]
    .filter((finding) => !ignored.has(finding.line))
    .sort((a, b) => a.line - b.line);
};
