/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Where each view puts its names (variant B, #245, Frank 8 Dec 2026).
 *
 * Every view has its free room somewhere else, so each puts the name there
 * rather than over the upper half of the form, where it covered the face:
 *
 *   Kreis            outside the ring, beside the form: right of the forms on
 *                    the right half, left on the left half, above the top
 *                    seat and below the bottom one
 *   Hain             on the form's lower edge — the forms abut, so there is
 *                    no room beside them that is not somebody else's face
 *   Felder, Kacheln  inside the field, at its lower left
 *
 * Each name then shows as much of itself as its room allows (`nameFit`),
 * and two capsules that still meet step down further, the wider one first.
 *
 * Pure: forms are boxes on the stage, names the names the capsules carry,
 * `scale` the chosen name size (#245), `status` what else stands in a
 * capsule.
 */
import {
  CAPSULE_GAP,
  CAPSULE_HEIGHT,
  type NameFit,
  capsuleWidth,
  nameFit,
  stepDown,
} from "./nameFit";

/**
 * `ring`: outside the Kreis, on the line from the ring's centre through the
 * form, so neighbouring names fan out as the ring does. `bottom`: on the
 * form's lower edge. `inside`: inside a field, at its lower left. `beside`:
 * to the right of the form, centred on it — the shared screen's band in a
 * single upright column (B11, `SharePlan.labels`).
 */
export type NamePlace = "ring" | "bottom" | "inside" | "beside";

/**
 * Where a `ring` capsule hangs: the point `dx`, `dy` px from the form's
 * centre, and which point of the capsule sits there, as shares of its width
 * and height (`bx`, `by`). The capsule's edge toward the form sits on the
 * form, so a longer name — the full one on hover — grows away from it.
 */
export interface NameAnchor {
  dx: number;
  dy: number;
  bx: number;
  by: number;
}

export interface NameLabel extends NameFit {
  place: NamePlace;
  anchor?: NameAnchor;
  /**
   * A number so crowded that even it meets its neighbour: the muted
   * microphone and the raised hand's time are kept for screen readers only
   * (the stylesheet hides them visually); the hand itself stays in sight.
   */
  compact?: boolean;
}

export interface LabelForm {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * What a capsule shows beside the name: the raised hand with how long it
 * has been up, and the microphone only while it is off.
 */
export interface LabelStatus {
  hand: boolean;
  muted: boolean;
}

/** The raised hand: icon, gap, "12:03", padding, separator, gap to the name. */
const HAND_PX = 14 + 3 + 5 * 7 + 6 + 1 + 6;
/** The muted microphone and its gap. */
const MUTED_PX = 15 + 6;
/** The raised hand without its time, in a compact capsule. */
const HAND_COMPACT_PX = 14 + 6 + 1 + 6;

/** How much wider than its name a capsule is with this status in it. */
export function statusWidth(status: LabelStatus | undefined): number {
  return (status?.hand ? HAND_PX : 0) + (status?.muted ? MUTED_PX : 0);
}

/** What stands beside this label's name as drawn: a compact one drops the microphone. */
export function labelStatusWidth(
  label: Pick<NameLabel, "compact">,
  status: LabelStatus | undefined,
): number {
  return label.compact ? compactWidth(status) : statusWidth(status);
}

/** A compact capsule's status: the hand without its time, no microphone. */
function compactWidth(status: LabelStatus | undefined): number {
  return status?.hand ? HAND_COMPACT_PX : 0;
}

/**
 * Two numbers that still meet: whichever carries a status drops the muted
 * microphone and the hand's time from view (`compact`), the last width a
 * capsule can give up.
 */
function compactNumbers(
  fits: readonly NameFit[],
  compact: boolean[],
  extra: number[],
  status: readonly (LabelStatus | undefined)[],
  box: (i: number) => LabelForm,
  gap: number,
  changed: (i: number) => void,
): void {
  for (let i = 0; i < fits.length; i++)
    for (let j = i + 1; j < fits.length; j++) {
      if (fits[i].tier !== "number" || fits[j].tier !== "number") continue;
      if (!meet(box(i), box(j), gap)) continue;
      for (const k of [i, j])
        if (!compact[k] && (status[k]?.muted || status[k]?.hand)) {
          compact[k] = true;
          extra[k] = compactWidth(status[k]);
          changed(k);
        }
    }
}

/** The gap between a form's edge and a name standing outside it. */
const OUTSIDE_GAP = 4;
/**
 * The chrome's inset inside a form (`--media-view-fg-inset: 8%`): a name
 * on the form's lower edge sits on that line, not on the outline.
 */
const INSET = 0.08;

/** The capsule a label stands for, on the stage. */
export function labelBox(
  form: LabelForm,
  label: Pick<NameLabel, "place" | "anchor">,
  width: number,
  scale = 1,
): LabelForm {
  const height = CAPSULE_HEIGHT * scale;
  const cx = form.x + form.width / 2;
  const bottom = form.y + form.height * (1 - INSET) - height;
  if (label.place === "inside")
    return { x: form.x + form.width * INSET, y: bottom, width, height };
  if (label.place === "bottom")
    return { x: cx - width / 2, y: bottom, width, height };
  if (label.place === "beside")
    return {
      x: form.x + form.width + OUTSIDE_GAP,
      y: form.y + form.height / 2 - height / 2,
      width,
      height,
    };
  const a = label.anchor ?? { dx: 0, dy: 0, bx: 0.5, by: 0.5 };
  const cy = form.y + form.height / 2;
  return {
    x: cx + a.dx - a.bx * width,
    y: cy + a.dy - a.by * height,
    width,
    height,
  };
}

/**
 * The anchor of a capsule `width` x `height` on the ray at `angle` from the
 * form's centre: the capsule's nearest point a gap outside the form.
 */
export function ringAnchor(
  form: LabelForm,
  angle: number,
  width: number,
  height: number,
  push = 0,
): NameAnchor {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  // Which point of the capsule faces the form: where the ray leaves it.
  const reach = Math.min(
    Math.abs(ux) < 1e-6 ? Infinity : width / 2 / Math.abs(ux),
    Math.abs(uy) < 1e-6 ? Infinity : height / 2 / Math.abs(uy),
  );
  const bx = 0.5 - (reach * ux) / width;
  const by = 0.5 - (reach * uy) / height;
  // Out along the ray until no part of the capsule is over the form: on a
  // diagonal its corner would otherwise reach back over the form's top.
  const r = Math.min(form.width, form.height) / 2;
  const clear = (t: number): boolean => {
    const left = ux * t - bx * width;
    const top = uy * t - by * height;
    const nx = Math.max(left, Math.min(0, left + width));
    const ny = Math.max(top, Math.min(0, top + height));
    return Math.hypot(nx, ny) >= r + OUTSIDE_GAP;
  };
  // The capsule moves away from the circle as `t` grows, so the first
  // clear distance can be bisected to the pixel.
  let lo = r + OUTSIDE_GAP;
  let hi = lo + width + height;
  if (clear(lo)) hi = lo;
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2;
    if (clear(mid)) hi = mid;
    else lo = mid;
  }
  let out = Math.ceil(hi);
  out += push;
  return {
    dx: Math.round(ux * out),
    dy: Math.round(uy * out),
    bx: Math.round(bx * 1000) / 1000,
    by: Math.round(by * 1000) / 1000,
  };
}

/** How wide a centred label on a form's lower edge may grow before it reaches another form. */
function roomFor(
  forms: readonly LabelForm[],
  i: number,
  place: NamePlace,
  stageWidth: number,
  scale: number,
): number {
  const f = forms[i];
  if (place === "inside") return f.width * (1 - 2 * INSET);
  const band = labelBox(f, { place }, 0, scale);
  const gap = CAPSULE_GAP * scale;
  const cx = f.x + f.width / 2;
  let half = Math.min(cx, stageWidth - cx);
  for (const g of forms) {
    if (g === f || g.y >= band.y + band.height || g.y + g.height <= band.y)
      continue;
    const d = g.x + g.width / 2 > cx ? g.x - cx : cx - (g.x + g.width);
    if (d > 0) half = Math.min(half, d - gap / 2);
  }
  return Math.max(0, 2 * half);
}

function meet(a: LabelForm, b: LabelForm, gap: number): boolean {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/**
 * Step down whichever capsules still meet, the wider one first, until none
 * does or every one that does shows its number. `box` is a capsule's place
 * for its current text.
 */
function settle(
  names: readonly string[],
  fits: NameFit[],
  box: (i: number) => LabelForm,
  gap: number,
  stepped: (i: number) => void = (): void => {},
): void {
  for (let round = 0; round < 4; round++) {
    let moved = false;
    for (let i = 0; i < fits.length; i++)
      for (let j = i + 1; j < fits.length; j++) {
        const a = box(i);
        const b = box(j);
        if (!meet(a, b, gap)) continue;
        // The wider one gives way first; a number gives way no further.
        for (const k of a.width >= b.width ? [i, j] : [j, i])
          if (fits[k].tier !== "number") {
            fits[k] = stepDown(names[k] ?? "", fits[k]);
            stepped(k);
            moved = true;
            break;
          }
      }
    if (!moved) break;
  }
}

/** Fit every name on a form's lower edge or inside a field to its room. */
function fitAll(
  forms: readonly LabelForm[],
  names: readonly string[],
  place: "bottom" | "inside",
  stageWidth: number,
  scale: number,
  status: readonly (LabelStatus | undefined)[],
): NameLabel[] {
  const extra = forms.map((_, i) => statusWidth(status[i]));
  const fits = forms.map((_, i) =>
    nameFit(
      names[i] ?? "",
      roomFor(forms, i, place, stageWidth, scale),
      scale,
      extra[i],
    ),
  );
  const box = (i: number): LabelForm =>
    labelBox(
      forms[i],
      { place },
      capsuleWidth(fits[i].text, scale, extra[i]),
      scale,
    );
  const gap = CAPSULE_GAP * scale;
  settle(names, fits, box, gap);
  const compact = forms.map(() => false);
  compactNumbers(fits, compact, extra, status, box, gap, () => {});
  return fits.map((fit, i) => ({
    ...fit,
    place,
    ...(compact[i] ? { compact: true } : {}),
  }));
}

/**
 * The Kreis's names: outside the ring, each on the line from the ring's
 * centre through its form — to the right on the right, above at the top.
 * Each shows as much of itself as fits without reaching another form or
 * the stage's edges (`stageWidth`, and `stageTop`..`stageBottom`); then
 * the capsules that still meet step down.
 */
export function kreisLabels(
  forms: readonly LabelForm[],
  names: readonly string[],
  stageWidth: number,
  scale = 1,
  status: readonly (LabelStatus | undefined)[] = [],
  stageBottom = Infinity,
  stageTop = 0,
): NameLabel[] {
  const n = Math.max(1, forms.length);
  const cx = forms.reduce((s, f) => s + f.x + f.width / 2, 0) / n;
  const cy = forms.reduce((s, f) => s + f.y + f.height / 2, 0) / n;
  const height = CAPSULE_HEIGHT * scale;
  const gap = CAPSULE_GAP * scale;
  const extra = forms.map((_, i) => statusWidth(status[i]));
  // One person, or the middle of nothing: the name goes below.
  const angles = forms.map((f) => {
    const dx = f.x + f.width / 2 - cx;
    const dy = f.y + f.height / 2 - cy;
    return Math.hypot(dx, dy) < 1 ? Math.PI / 2 : Math.atan2(dy, dx);
  });
  // How far a capsule is pushed out beyond the first row of names: on a
  // crowded ring, numbers that would meet stand a row further out.
  const push = forms.map(() => 0);
  /*
   * A capsule's anchor and box for its text and row. A capsule past the
   * stage's edge — only a number can be, the longer forms step down rather
   * than leave — moves in along that edge, and every check below sees it
   * where it is then drawn.
   */
  const placeFor = (
    i: number,
    fit: NameFit,
  ): { anchor: NameAnchor; box: LabelForm } => {
    const width = capsuleWidth(fit.text, scale, extra[i]);
    const anchor = ringAnchor(forms[i], angles[i], width, height, push[i]);
    const box = labelBox(forms[i], { place: "ring", anchor }, width, scale);
    const sx =
      box.x < 0
        ? -box.x
        : box.x + width > stageWidth
          ? stageWidth - box.x - width
          : 0;
    const sy =
      box.y < stageTop
        ? stageTop - box.y
        : box.y + height > stageBottom
          ? stageBottom - box.y - height
          : 0;
    if (sx === 0 && sy === 0) return { anchor, box };
    return {
      anchor: {
        ...anchor,
        dx: Math.round(anchor.dx + sx),
        dy: Math.round(anchor.dy + sy),
      },
      box: { ...box, x: box.x + sx, y: box.y + sy },
    };
  };
  const free = (i: number, b: LabelForm): boolean =>
    b.x >= 0 &&
    b.x + b.width <= stageWidth &&
    b.y >= stageTop &&
    b.y + b.height <= stageBottom &&
    forms.every((g, j) => j === i || !meet(b, g, gap));
  const unshifted = (i: number, fit: NameFit): LabelForm => {
    const width = capsuleWidth(fit.text, scale, extra[i]);
    return labelBox(
      forms[i],
      {
        place: "ring",
        anchor: ringAnchor(forms[i], angles[i], width, height, push[i]),
      },
      width,
      scale,
    );
  };
  const fits = forms.map((_, i) => {
    const name = names[i] ?? "";
    let fit = nameFit(name, Infinity, scale, extra[i]);
    while (fit.tier !== "number" && !free(i, unshifted(i, fit)))
      fit = stepDown(name, fit);
    return fit;
  });
  // Each capsule's place, worked out again only when its text, status or
  // row changes: the pairs below ask for it hundreds of times on a full ring.
  const placed = fits.map((fit, i) => placeFor(i, fit));
  const refresh = (i: number): void => {
    placed[i] = placeFor(i, fits[i]);
  };
  const box = (i: number): LabelForm => placed[i].box;
  settle(names, fits, box, gap, refresh);
  const compact = forms.map(() => false);
  compactNumbers(fits, compact, extra, status, box, gap, refresh);
  // Numbers that still meet: the later one moves a row further out, up to
  // three rows from the ring.
  for (let round = 0; round < 3; round++) {
    let moved = false;
    for (let i = 0; i < fits.length; i++)
      for (let j = i + 1; j < fits.length; j++)
        if (meet(box(i), box(j), gap) && push[j] < 3 * (height + gap)) {
          push[j] += height + gap;
          refresh(j);
          moved = true;
        }
    if (!moved) break;
  }
  return fits.map((fit, i) => ({
    ...fit,
    place: "ring" as const,
    anchor: placed[i].anchor,
    ...(compact[i] ? { compact: true } : {}),
  }));
}

/** The Hain's names: on each form's lower edge. */
export function groveLabels(
  forms: readonly LabelForm[],
  names: readonly string[],
  scale = 1,
  status: readonly (LabelStatus | undefined)[] = [],
  stageWidth = Infinity,
): NameLabel[] {
  return fitAll(forms, names, "bottom", stageWidth, scale, status);
}

/** A field's or a Kachel's name: inside, at the lower left. */
export function fieldLabel(
  form: LabelForm,
  name: string,
  scale = 1,
  status?: LabelStatus,
): NameLabel {
  return {
    ...nameFit(
      name,
      roomFor([form], 0, "inside", Infinity, scale),
      scale,
      statusWidth(status),
    ),
    place: "inside",
  };
}

/**
 * A name beside a form in the shared screen's band, in the `room` px the
 * band leaves it up to the next obstacle (`SharePlan.labels`, B11). The
 * room is on the stage, so it does not grow with the name size; a bigger
 * name steps down sooner instead.
 */
export function besideLabel(
  name: string,
  room: number,
  scale = 1,
  status?: LabelStatus,
): NameLabel {
  return {
    ...nameFit(name, room, scale, statusWidth(status)),
    place: "beside",
  };
}
