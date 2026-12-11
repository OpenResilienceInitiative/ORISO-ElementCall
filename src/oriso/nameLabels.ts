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
 * All names of a view then show the same step — full, short or number —
 * the longest at which every capsule clears the others (`oneStep`).
 *
 * Pure: forms are boxes on the stage, names the names the capsules carry,
 * `scale` the chosen name size (#245), `status` what else stands in a
 * capsule.
 */
import {
  CAPSULE_GAP,
  CAPSULE_HEIGHT,
  CAPSULE_PAD,
  CHAR_PX,
  type NameFit,
  type NameTier,
  capsuleWidth,
  nameFit,
  numberName,
  shortName,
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
   * The most px the name itself may take, where a short name is held
   * narrower than its text (`groveLabels` in rows): the stylesheet cuts its
   * middle and keeps the number ("Eich…46"). Absent: the whole text.
   */
  max?: number;
  /**
   * A number so crowded that even it meets its neighbour: the muted
   * microphone and the raised hand's time are kept for screen readers only
   * (the stylesheet hides them visually); the hand itself stays in sight.
   */
  compact?: boolean;
  /**
   * The view's names show only on demand — while the person speaks, on
   * hover and on focus (Frank, 10 Dec 2026): standing all the time, one of
   * them would cover a face. Set for every name of a view or for none. The
   * name stays in the page for screen readers.
   */
  onDemand?: boolean;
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

/** How wide a label's capsule is drawn, a cut short name included. */
export function labelWidth(
  label: Pick<NameLabel, "text" | "max" | "compact">,
  scale: number,
  status: LabelStatus | undefined,
): number {
  const full = capsuleWidth(label.text, scale, labelStatusWidth(label, status));
  if (label.max === undefined) return full;
  const text = capsuleWidth(label.text, scale) - CAPSULE_PAD * scale;
  return full - Math.max(0, text - label.max);
}

/** A compact capsule's status: the hand without its time, no microphone. */
function compactWidth(status: LabelStatus | undefined): number {
  return status?.hand ? HAND_COMPACT_PX : 0;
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
    return {
      x: cx - width / 2 + (label.anchor?.dx ?? 0),
      y: bottom,
      width,
      height,
    };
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
  const out = Math.ceil(hi);
  return {
    dx: Math.round(ux * out),
    dy: Math.round(uy * out),
    bx: Math.round(bx * 1000) / 1000,
    by: Math.round(by * 1000) / 1000,
  };
}

function meet(a: LabelForm, b: LabelForm, gap: number): boolean {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/** Whether a capsule reaches into a form's round picture (its inscribed circle). */
function meetsPicture(box: LabelForm, form: LabelForm): boolean {
  const cx = form.x + form.width / 2;
  const cy = form.y + form.height / 2;
  const nx = Math.max(box.x, Math.min(cx, box.x + box.width));
  const ny = Math.max(box.y, Math.min(cy, box.y + box.height));
  return Math.hypot(nx - cx, ny - cy) < Math.min(form.width, form.height) / 2;
}

/** The steps a name can show, longest first. */
const TIERS: readonly NameTier[] = ["full", "short", "number"];

/** What a name shows at a step. */
function fitAt(name: string, tier: NameTier): NameFit {
  if (tier === "full") return { tier, text: name };
  if (tier === "short") return { tier, text: shortName(name) };
  return { tier, text: numberName(name) };
}

/** The stage a view's names must stay on. */
interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** `box` moved the least distance that brings it inside `bounds`. */
function shiftInto(box: LabelForm, bounds: Bounds): { sx: number; sy: number } {
  const sx =
    box.x < bounds.left
      ? bounds.left - box.x
      : box.x + box.width > bounds.right
        ? bounds.right - box.x - box.width
        : 0;
  const sy =
    box.y < bounds.top
      ? bounds.top - box.y
      : box.y + box.height > bounds.bottom
        ? bounds.bottom - box.y - box.height
        : 0;
  return { sx, sy };
}

/**
 * One step for every name in a view (Frank, 9 Dec 2026: one step per seat
 * looked like "ein riesengroßer Haufen Chaos"): the longest step at which
 * every capsule stays on the stage, clear of every other form and of every
 * other capsule. Where not even the numbers clear each other, the numbers
 * that still meet go compact — their muted microphone and their hand's time
 * are kept for screen readers only — and what meets after that is the limit
 * of the view (documented in the tests).
 *
 * `boxAt(i, fit, extra)` is where capsule `i` would stand with that text and
 * that much status beside it, already moved onto the stage.
 */
function oneStep(
  forms: readonly LabelForm[],
  names: readonly string[],
  status: readonly (LabelStatus | undefined)[],
  scale: number,
  boxAt: (i: number, fit: NameFit, extra: number) => LabelForm,
  fits: (i: number, box: LabelForm) => boolean,
): { fits: NameFit[]; compact: boolean[]; boxes: LabelForm[] } {
  const gap = CAPSULE_GAP * scale;
  const extra = forms.map((_, i) => statusWidth(status[i]));
  const clear = (boxes: readonly LabelForm[]): boolean =>
    boxes.every(
      (b, i) =>
        fits(i, b) &&
        forms.every((g, j) => j === i || !meetsForm(b, g, gap)) &&
        boxes.every((c, j) => j <= i || !meet(b, c, gap)),
    );
  for (const tier of TIERS) {
    const at = forms.map((_, i) => fitAt(names[i] ?? "", tier));
    const boxes = at.map((fit, i) => boxAt(i, fit, extra[i]));
    if (tier === "number" || clear(boxes)) {
      const compact = forms.map(() => false);
      const shrink = (k: number): void => {
        if (compact[k] || !(status[k]?.muted || status[k]?.hand)) return;
        compact[k] = true;
        extra[k] = compactWidth(status[k]);
        boxes[k] = boxAt(k, at[k], extra[k]);
      };
      if (tier === "number") {
        // A capsule over another person's picture first (#248
        // verification): a hand's time pushed it there, past the stage's
        // edge. The picture is the form's round middle, not its square:
        // the Hain's forms overlap each other's squares by design.
        boxes.forEach((b, k) => {
          if (forms.some((g, j) => j !== k && meetsPicture(b, g))) shrink(k);
        });
        for (let i = 0; i < boxes.length; i++)
          for (let j = i + 1; j < boxes.length; j++) {
            // The wider one first; the other only if they still meet.
            const order = boxes[i].width >= boxes[j].width ? [i, j] : [j, i];
            for (const k of order) {
              if (!meet(boxes[i], boxes[j], gap)) break;
              shrink(k);
            }
          }
        // A pair compacted early may have been cleared since by a third
        // going compact: whoever fits at full width again shows it all.
        boxes.forEach((_, k) => {
          if (!compact[k]) return;
          const full = boxAt(k, at[k], statusWidth(status[k]));
          const free =
            boxes.every((c, j) => j === k || !meet(full, c, gap)) &&
            forms.every((g, j) => j === k || !meetsPicture(full, g));
          if (free) {
            compact[k] = false;
            extra[k] = statusWidth(status[k]);
            boxes[k] = full;
          } else boxAt(k, at[k], extra[k]);
        });
      }
      return { fits: at, compact, boxes };
    }
  }
  throw new Error("unreachable: the number step always returns");
}

/**
 * How wide a centred label on a form's lower edge may grow before it
 * reaches another form — and never wider than the stage, where a seat has
 * no neighbour in its row (#248 verification: 396px on a 390px phone).
 */
function roomUnder(
  forms: readonly LabelForm[],
  i: number,
  scale: number,
  stageWidth: number,
): number {
  const f = forms[i];
  const band = labelBox(f, { place: "bottom" }, 0, scale);
  const gap = CAPSULE_GAP * scale;
  const cx = f.x + f.width / 2;
  let half = Infinity;
  for (const g of forms) {
    if (g === f) continue;
    // The neighbour as the round form it is: how close its outline comes
    // to the name line, and so how far the name may reach towards it.
    const gx = g.x + g.width / 2;
    const gy = g.y + g.height / 2;
    // The same clearance `meetsForm` asks for, or the step it allows here
    // fails there.
    const r = ROUND * Math.min(g.width, g.height) + gap;
    const dy = Math.max(band.y - gy, 0, gy - (band.y + band.height));
    if (dy >= r) continue;
    // Half a pixel short of touching: exactly touching reads as meeting.
    const reach = Math.abs(gx - cx) - Math.sqrt(r * r - dy * dy) - 0.5;
    if (gx !== cx) half = Math.min(half, reach);
  }
  return Math.max(0, Math.min(2 * half, stageWidth));
}

/**
 * How round a form is taken to be: a circle of this share of its side as
 * radius. The forms are blobs close to circles; a little under a half keeps
 * a name clear of a blob's fuller sides.
 */
const ROUND = 0.48;

/**
 * Whether a capsule comes within `gap` of a form, taken as the round shape
 * it is rather than its square box: on a crowded stage a name may pass a
 * neighbour's empty corner.
 */
function meetsForm(box: LabelForm, form: LabelForm, gap: number): boolean {
  const gx = form.x + form.width / 2;
  const gy = form.y + form.height / 2;
  const r = ROUND * Math.min(form.width, form.height) + gap;
  const nx = Math.max(box.x, Math.min(gx, box.x + box.width));
  const ny = Math.max(box.y, Math.min(gy, box.y + box.height));
  return Math.hypot(gx - nx, gy - ny) < r;
}

/**
 * The Kreis's names: outside the ring, each on the line from the ring's
 * centre through its form — to the right on the right, above at the top —
 * all at one step (`oneStep`), on the stage (`stageWidth`, and
 * `stageTop`..`stageBottom`).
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
  const ring = ringLabels(
    forms,
    names,
    stageWidth,
    scale,
    status,
    stageBottom,
    stageTop,
  );
  /*
   * Where the ring leaves no room beside its seats — a phone's three forms
   * of 140px on 390px, or two people side by side at a bigger name size,
   * on a laptop too — one step for everybody would make that every name's
   * number. On the forms' lower edge, as in the Hain, the names may then
   * show more; the longer step wins.
   */
  const rank = (labels: readonly NameLabel[]): number =>
    Math.max(0, ...labels.map((l) => TIERS.indexOf(l.tier)));
  if (rank(ring) === 0) return onDemandWhere(forms, ring, scale, status);
  const bottom = groveLabels(forms, names, scale, status, stageWidth);
  return rank(bottom) < rank(ring)
    ? bottom
    : onDemandWhere(forms, ring, scale, status);
}

/**
 * Whether a capsule reaches into a face: its own form's (the middle of its
 * upper part, where the picture's face is) or any other person's picture.
 */
function coversAFace(
  forms: readonly LabelForm[],
  labels: readonly NameLabel[],
  scale: number,
  status: readonly (LabelStatus | undefined)[],
): boolean {
  return labels.some((label, i) => {
    const box = labelBox(
      forms[i],
      label,
      labelWidth(label, scale, status[i]),
      scale,
    );
    return forms.some((g, j) =>
      j === i
        ? box.x < g.x + g.width * 0.8 &&
          g.x + g.width * 0.2 < box.x + box.width &&
          box.y < g.y + g.height * 0.6 &&
          g.y + g.height * 0.1 < box.y + box.height
        : meetsPicture(box, g),
    );
  });
}

/**
 * The view's names on demand where, standing all the time, one would cover
 * a face (Frank, 10 Dec 2026, "Name nur auf Nachfrage"): on a phone's small
 * forms a readable name on the lower edge reaches the mouth, and in a
 * crowded room a number reaches a neighbour's picture. All of them or none,
 * so the view stays one picture.
 */
function onDemandWhere(
  forms: readonly LabelForm[],
  labels: NameLabel[],
  scale: number,
  status: readonly (LabelStatus | undefined)[],
): NameLabel[] {
  return coversAFace(forms, labels, scale, status)
    ? labels.map((l) => ({ ...l, onDemand: true }))
    : labels;
}

function ringLabels(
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
  const bounds = {
    left: 0,
    right: stageWidth,
    top: stageTop,
    bottom: stageBottom,
  };
  // One person, or the middle of nothing: the name goes below.
  const angles = forms.map((f) => {
    const dx = f.x + f.width / 2 - cx;
    const dy = f.y + f.height / 2 - cy;
    return Math.hypot(dx, dy) < 1 ? Math.PI / 2 : Math.atan2(dy, dx);
  });
  const moved = forms.map(() => false);
  const anchors: NameAnchor[] = forms.map(() => ({
    dx: 0,
    dy: 0,
    bx: 0.5,
    by: 0.5,
  }));
  // Where capsule `i` stands: on its ray, then moved onto the stage. Only a
  // number can need the move; longer steps that would leave it are refused.
  const boxAt = (i: number, fit: NameFit, extra: number): LabelForm => {
    const width = capsuleWidth(fit.text, scale, extra);
    const anchor = ringAnchor(forms[i], angles[i], width, height);
    const box = labelBox(forms[i], { place: "ring", anchor }, width, scale);
    const { sx, sy } = shiftInto(box, bounds);
    // Not rounded: half a pixel of rounding put capsules past the edge.
    anchors[i] = { ...anchor, dx: anchor.dx + sx, dy: anchor.dy + sy };
    moved[i] = sx !== 0 || sy !== 0;
    return { ...box, x: box.x + sx, y: box.y + sy };
  };
  // A capsule that had to move onto the stage does not fit at this step.
  const result = oneStep(forms, names, status, scale, boxAt, (i) => !moved[i]);
  // The anchors of the step that won, as its boxes were last placed.
  result.boxes.forEach((_, i) =>
    boxAt(
      i,
      result.fits[i],
      result.compact[i] ? compactWidth(status[i]) : statusWidth(status[i]),
    ),
  );
  return result.fits.map((fit, i) => ({
    ...fit,
    place: "ring" as const,
    anchor: anchors[i],
    ...(result.compact[i] ? { compact: true } : {}),
  }));
}

/**
 * The Hain's names: on each form's lower edge, all at one step, no wider
 * than the room its row leaves, and moved in from the stage's sides.
 */
export function groveLabels(
  forms: readonly LabelForm[],
  names: readonly string[],
  scale = 1,
  status: readonly (LabelStatus | undefined)[] = [],
  stageWidth = Infinity,
): NameLabel[] {
  const bounds = {
    left: 0,
    right: stageWidth,
    top: -Infinity,
    bottom: Infinity,
  };
  const room = forms.map((_, i) => roomUnder(forms, i, scale, stageWidth));
  /*
   * How wide a capsule may be beside the others on its line: the distance
   * to the nearest neighbour whose name stands at the same height. Rows of
   * equal forms set their names at equal distances, and a short name a few
   * pixels too long would otherwise drop every name in the room to its
   * number; it is cut in the middle instead ("Eich…46"), keeping the number.
   */
  const height = CAPSULE_HEIGHT * scale;
  const gap = CAPSULE_GAP * scale;
  const cap = forms.map((f, i) => {
    const y = f.y + f.height;
    const cx = f.x + f.width / 2;
    let c = room[i];
    forms.forEach((g, j) => {
      if (j === i || Math.abs(g.y + g.height - y) >= height) return;
      c = Math.min(c, Math.abs(g.x + g.width / 2 - cx) - gap);
    });
    return c;
  });
  // The narrowest a cut short name may get: two letters, "…" and the number.
  const shortest = (text: string): number =>
    (Math.min([...text].length, 2 + 1 + 4) * CHAR_PX + CAPSULE_PAD) * scale;
  const shift = forms.map(() => 0);
  const maxText: (number | undefined)[] = forms.map(() => undefined);
  // A short name that does not fit with its status beside it goes compact
  // first: one raised hand should not drop the whole room to numbers.
  const squeezed = forms.map(() => false);
  const boxAt = (i: number, fit: NameFit, given: number): LabelForm => {
    let extra = given;
    squeezed[i] = false;
    if (
      fit.tier === "short" &&
      capsuleWidth(fit.text, scale, extra) > cap[i] &&
      (status[i]?.hand || status[i]?.muted)
    ) {
      extra = compactWidth(status[i]);
      squeezed[i] = true;
    }
    let width = capsuleWidth(fit.text, scale, extra);
    maxText[i] = undefined;
    if (fit.tier === "short" && width > cap[i]) {
      const cut = Math.max(cap[i], shortest(fit.text) + extra * scale);
      maxText[i] = Math.max(0, cut - (CAPSULE_PAD + extra) * scale);
      width = cut;
    }
    const box = labelBox(forms[i], { place: "bottom" }, width, scale);
    shift[i] = shiftInto(box, bounds).sx;
    return { ...box, x: box.x + shift[i] };
  };
  const result = oneStep(
    forms,
    names,
    status,
    scale,
    boxAt,
    (i, box) => box.width <= room[i],
  );
  /*
   * `cap` is cautious: it keeps a name from its neighbour's middle, not
   * from its neighbour's capsule. A squeezed capsule that at full width,
   * with its microphone and hand's time, meets no other capsule and no
   * other picture shows them after all (#248 verification).
   */
  result.fits.forEach((fit, i) => {
    if (fit.tier !== "short" || !squeezed[i]) return;
    const width = capsuleWidth(fit.text, scale, statusWidth(status[i]));
    const placed = labelBox(forms[i], { place: "bottom" }, width, scale);
    const sx = shiftInto(placed, bounds).sx;
    const full = { ...placed, x: placed.x + sx };
    if (
      width <= stageWidth &&
      result.boxes.every((c, j) => j === i || !meet(full, c, gap)) &&
      forms.every((g, j) => j === i || !meetsPicture(full, g))
    ) {
      squeezed[i] = false;
      maxText[i] = undefined;
      shift[i] = sx;
      result.boxes[i] = full;
    }
  });
  const labels = result.fits.map((fit, i) => ({
    ...fit,
    place: "bottom" as const,
    ...(shift[i] === 0
      ? {}
      : { anchor: { dx: shift[i], dy: 0, bx: 0.5, by: 1 } }),
    ...(maxText[i] === undefined ? {} : { max: maxText[i] }),
    ...(result.compact[i] || (fit.tier === "short" && squeezed[i])
      ? { compact: true }
      : {}),
  }));
  return onDemandWhere(forms, labels, scale, status);
}

/** A field's or a Kachel's name: inside, at the lower left. */
export function fieldLabel(
  form: LabelForm,
  name: string,
  scale = 1,
  status?: LabelStatus,
): NameLabel {
  return {
    ...nameFit(name, form.width * (1 - 2 * INSET), scale, statusWidth(status)),
    place: "inside",
  };
}

/**
 * Felder and Kacheln: every field's name at one step, the longest that
 * fits the narrowest field it has to fit.
 */
export function fieldLabels(
  forms: readonly LabelForm[],
  names: readonly string[],
  scale = 1,
  status: readonly (LabelStatus | undefined)[] = [],
): NameLabel[] {
  const each = forms.map((f, i) =>
    fieldLabel(f, names[i] ?? "", scale, status[i]),
  );
  const worst = Math.max(...each.map((l) => TIERS.indexOf(l.tier)), 0);
  return forms.map((_, i) => ({
    ...fitAt(names[i] ?? "", TIERS[worst]),
    place: "inside" as const,
  }));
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
