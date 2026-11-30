/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Every visible label in the call must read against what is really behind
 * it: 4.5:1, or 3:1 for large text (WCAG 1.4.3); an icon drawn in its text
 * colour 3:1 (WCAG 1.4.11). Ported from ORISO-Frontend
 * (src/components/call/__storybook__/legibleText.ts, #2618), plus icons and
 * an honest "cannot measure" for text over a picture.
 *
 * The lint rules guard the tokens; this measures the rendered page, so a
 * Träger colour that pairs a fill with the wrong ink ("Gast wählt" grey on
 * grey, "Auflegen" dark on magenta, ORISO-Frontend#1134) cannot slip through.
 * It needs a real layout engine: the harness pages call it in Chromium
 * (src/oriso/legibility.rendered.test.ts). jsdom has no layout.
 */
type Rgba = [number, number, number, number];

export const parseColour = (value: string): Rgba | null => {
  const rgb = /^rgba?\(([^)]+)\)$/.exec(value.trim());
  if (rgb) {
    const [r, g, b, a = "1"] = rgb[1].split(/[\s,/]+/).filter(Boolean);
    return [+r, +g, +b, a.endsWith("%") ? parseFloat(a) / 100 : +a];
  }
  const srgb = /^color\(srgb ([^)]+)\)$/.exec(value.trim());
  if (srgb) {
    const [r, g, b, a = "1"] = srgb[1].split(/[\s/]+/).filter(Boolean);
    return [+r * 255, +g * 255, +b * 255, +a];
  }
  return null;
};

const over = (top: Rgba, under: Rgba): Rgba => {
  const a = top[3];
  return [
    top[0] * a + under[0] * (1 - a),
    top[1] * a + under[1] * (1 - a),
    top[2] * a + under[2] * (1 - a),
    1,
  ];
};

const readColour = (value: string): Rgba => {
  const colour = parseColour(value);
  // An unknown colour format must not pass silently.
  if (!colour) throw new Error(`legibleText: cannot read colour "${value}"`);
  return colour;
};

/**
 * The colour behind an element: its background layers, composited down to
 * the first opaque one. Null when a picture (an image, a gradient, the
 * atmosphere, a video) lies in between: that cannot be read from styles.
 */
export const backdrop = (element: Element): Rgba | null => {
  const layers: Rgba[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    const fill = readColour(style.backgroundColor);
    if (fill[3] > 0) {
      layers.push(fill);
      if (fill[3] >= 1) break;
    }
    if (style.backgroundImage !== "none" || node.tagName === "VIDEO") {
      return null;
    }
  }
  return layers.reduceRight<Rgba>(
    (under, layer) => over(layer, under),
    [255, 255, 255, 1],
  );
};

const luminance = ([r, g, b]: Rgba): number => {
  const channel = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

export const contrast = (a: Rgba, b: Rgba): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** The opacity an element is really drawn with, through its ancestors. */
const drawnOpacity = (element: Element): number => {
  let opacity = 1;
  for (let node: Element | null = element; node; node = node.parentElement)
    opacity *= +getComputedStyle(node).opacity;
  return opacity;
};

/** Faded on purpose (disabled controls, decoration); WCAG exempts them. */
const faded = (element: Element): boolean => drawnOpacity(element) < 0.6;

/**
 * Clipped to nothing: a label kept for screen readers only (Compound's
 * closed tooltip is `clip-path: inset(50%)`), never painted.
 */
const clippedAway = (element: Element): boolean => {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (/^inset\(50%/.test(style.clipPath)) return true;
    if (
      style.position === "absolute" &&
      style.clip === "rect(0px, 0px, 0px, 0px)"
    )
      return true;
  }
  return false;
};

const visible = (element: Element): boolean => {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    style.visibility !== "hidden" &&
    !faded(element) &&
    !clippedAway(element)
  );
};

export interface IllegibleItem {
  kind: "text" | "icon";
  text: string;
  ratio: number;
  ink: string;
  needed: number;
}

export interface LegibilityReport {
  illegible: IllegibleItem[];
  /** Labels and icons that were measured. */
  measured: number;
  /** Over a picture, so not measurable from styles. */
  overPicture: number;
}

const ratioOn = (element: Element, ink: string): number | null => {
  const back = backdrop(element);
  if (!back) return null;
  return contrast(over(readColour(ink), back), back);
};

/** Labels and `currentColor` icons under `root` that miss their minimum. */
export const legibility = (root: Element): LegibilityReport => {
  const report: LegibilityReport = {
    illegible: [],
    measured: 0,
    overPicture: 0,
  };
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const label = text.textContent?.trim();
    const element = text.parentElement;
    if (!label || !element || element.closest("svg, style, script")) continue;
    if (!visible(element)) continue;
    const style = getComputedStyle(element);
    const ratio = ratioOn(element, style.color);
    if (ratio === null) {
      report.overPicture += 1;
      continue;
    }
    report.measured += 1;
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && +style.fontWeight >= 700);
    const needed = large ? 3 : 4.5;
    if (ratio < needed)
      report.illegible.push({
        kind: "text",
        text: label,
        ratio: +ratio.toFixed(2),
        ink: style.color,
        needed,
      });
  }
  for (const icon of Array.from(root.querySelectorAll("svg"))) {
    if (icon.getAttribute("fill") !== "currentColor" || !visible(icon))
      continue;
    const ratio = ratioOn(icon, getComputedStyle(icon).color);
    if (ratio === null) {
      report.overPicture += 1;
      continue;
    }
    report.measured += 1;
    if (ratio < 3)
      report.illegible.push({
        kind: "icon",
        text:
          icon.closest("[aria-label],[title]")?.getAttribute("aria-label") ??
          icon.closest("[title]")?.getAttribute("title") ??
          "(icon)",
        ratio: +ratio.toFixed(2),
        ink: getComputedStyle(icon).color,
        needed: 3,
      });
  }
  return report;
};
