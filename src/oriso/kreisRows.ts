/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The Kreis for a larger group, in rows (Frank, 9 Dec 2026).
 *
 * One ring around the centre gave 40 people forms of 24px in the middle
 * third of a wide stage, and the names beside them no room at all. Frank:
 * "Die können in 5, in 6, in 7 Reihen hintereinander sitzen … platzoptimiert
 * um einen Kreis, möglichst kreisförmig." So the seats stand on circles
 * around the centre, one behind the other, as big as the stage allows.
 *
 * A circle may be wider than the stage is high. It is then an open arc:
 * the seats that would stand above or below the stage are left out, and
 * that row's people sit further to the sides instead ("wenn dann oben ein
 * paar nicht passen, dann lässt du sie weg und packst sie weiter links
 * rein, weil der Bildschirm so vorgibt").
 *
 * Inner rows fill first. The last row takes its people evenly spread over
 * the room it has, in mirror pairs, so the room is as calm on the left as
 * on the right. Somebody speaking or pinned grows into the gap kept around
 * every seat, so they never touch a neighbour.
 *
 * Pure: the centre and the indicator are the single ring's (`kreisPlan`).
 */
import {
  KREIS_EMPHASIS,
  type KreisPlan,
  type KreisSpot,
  kreisPlan,
} from "./kreis";
import { haloRoomFor } from "./layout";

/** The gap kept around every seat, as a share of the form. */
const SPACE = 0.15;
/** The largest form, as a share of the stage's shorter side (`kreisPlan`'s crowd). */
const LARGEST = 0.25;
/** The smallest form worth trying; below it the single ring is no worse. */
const SMALLEST = 12;
/**
 * How much smaller the forms may get to save a row: fewer rows are more of
 * a circle ("möglichst kreisförmig"), as long as the forms stay this big.
 */
const FEWER_ROWS = 0.92;

/** A seat's place: its row and where its middle is. */
interface Seat {
  row: number;
  angle: number;
  x: number;
  y: number;
}

/** A stretch of a row's circle that lies on the stage, as angles. */
interface Arc {
  from: number;
  length: number;
}

export interface KreisRows extends KreisPlan {
  /** How many rows the seats stand in. */
  rows: number;
}

interface Layout {
  size: number;
  rows: { r: number; arcs: Arc[]; capacity: number }[];
}

export function kreisRows(
  count: number,
  stage: { width: number; height: number; offsetY?: number },
  emphasised: ReadonlySet<number> = new Set(),
): KreisRows {
  const ring = kreisPlan(count, stage, emphasised);
  const { centre, indicator } = ring;
  if (count <= 0) return { ...ring, rows: 0 };
  const offsetY = stage.offsetY ?? 0;
  const room = haloRoomFor(stage.width, stage.height);
  const bounds = {
    left: room,
    right: stage.width - room,
    top: offsetY + room,
    bottom: offsetY + stage.height - room,
  };
  // The stage's own middle, not the rounded disc's: half a pixel off made
  // the room's two sides fit different seats.
  const cx = stage.width / 2;
  const cy = offsetY + stage.height / 2;
  const inner = centre.size / 2;
  const largest = Math.floor(Math.min(stage.width, stage.height) * LARGEST);

  const layoutFor = (size: number): Layout | null => {
    const gap = size * SPACE;
    const pitch = size + gap;
    const reach = Math.hypot(
      Math.max(cx - bounds.left, bounds.right - cx),
      Math.max(cy - bounds.top, bounds.bottom - cy),
    );
    const rows: Layout["rows"] = [];
    let total = 0;
    for (let row = 0; total < count; row++) {
      const r = inner + gap + size / 2 + row * pitch;
      if (r - size / 2 > reach) return null;
      const arcs = arcsOn(cx, cy, r, size, bounds);
      const capacity = arcs.reduce(
        (n, a) => n + Math.floor((a.length * r) / pitch + 1e-9),
        0,
      );
      if (capacity === 0) continue;
      rows.push({ r, arcs, capacity });
      total += capacity;
    }
    return { size, rows };
  };

  // The biggest forms that seat everybody, then fewer rows where that costs
  // the forms little.
  let best: Layout | null = null;
  for (let size = largest; size >= SMALLEST && best === null; size--)
    best = layoutFor(size);
  if (best === null) return { ...ring, rows: 1 };
  for (
    let size = best.size - 1;
    size >= Math.max(SMALLEST, best.size * FEWER_ROWS);
    size--
  ) {
    const fewer = layoutFor(size);
    if (fewer !== null && fewer.rows.length < best.rows.length) best = fewer;
  }

  const seats = seat(best, count, cx, cy);
  if (seats === null) return { ...ring, rows: 1 };
  // Around the circle from the top, inner rows first.
  seats.sort((a, b) => a.row - b.row || turn(a.angle) - turn(b.angle));
  const { size } = best;
  const big = Math.min(size * KREIS_EMPHASIS, size * (1 + SPACE));
  return {
    centre,
    indicator,
    rows: best.rows.length,
    seats: seats.map((p, i): KreisSpot => {
      const s = emphasised.has(i) ? big : size;
      return { x: p.x - s / 2, y: p.y - s / 2, size: s };
    }),
  };
}

/** An angle as a turn clockwise from the top, 0 ≤ t < 2π. */
function turn(angle: number): number {
  const t = (angle + Math.PI / 2) % (2 * Math.PI);
  return t < 0 ? t + 2 * Math.PI : t;
}

/**
 * The stretches of the circle of radius `r` where a form of `size` lies
 * wholly on the stage: the whole circle, or arcs left and right of a stage
 * too low for it, found by walking round it in small steps.
 */
function arcsOn(
  cx: number,
  cy: number,
  r: number,
  size: number,
  b: { left: number; right: number; top: number; bottom: number },
): Arc[] {
  const steps = 720;
  const da = (2 * Math.PI) / steps;
  // Measured from the middle line, so a seat and its mirror image are
  // judged alike to the last bit.
  const half = Math.min(cx - b.left, b.right - cx);
  const on = (a: number): boolean => {
    const dx = Math.abs(r * Math.cos(a));
    const y = cy + r * Math.sin(a);
    return (
      dx + size / 2 <= half + 0.01 &&
      y - size / 2 >= b.top - 0.01 &&
      y + size / 2 <= b.bottom + 0.01
    );
  };
  const start = -Math.PI / 2;
  const flags = Array.from({ length: steps }, (_, k) => on(start + k * da));
  if (flags.every(Boolean)) return [{ from: start, length: 2 * Math.PI }];
  if (!flags.some(Boolean)) return [];
  // Begin the walk where the circle leaves the stage, so no arc is cut in two.
  const off = flags.findIndex((f) => !f);
  const arcs: Arc[] = [];
  let begin = -1;
  for (let k = 1; k <= steps; k++) {
    const i = (off + k) % steps;
    if (flags[i] && begin < 0) begin = off + k;
    if ((!flags[i] || k === steps) && begin >= 0) {
      const end = flags[i] ? off + k + 1 : off + k;
      arcs.push({ from: start + begin * da, length: (end - begin - 1) * da });
      begin = -1;
    }
  }
  return arcs.filter((a) => a.length >= 0);
}

/**
 * Hand out `count` seats: inner rows full, the last row's people spread
 * over its arcs in proportion to their length. Within an arc the seats
 * stand at equal distances, so every row reads as one even line. The arcs
 * of a row are mirror images of each other — left and right, and above
 * and below the middle — and mirror images always get the same number of
 * seats, so the room is as calm on the left as on the right and as full
 * above as below. Where the last row cannot take its share that way, a
 * seat or two move between it and the row before.
 */
function seat(
  layout: Layout,
  count: number,
  cx: number,
  cy: number,
): Seat[] | null {
  const { rows, size } = layout;
  const pitch = size * (1 + SPACE);
  const counts = rows.map((r) => r.capacity);
  const last = rows.length - 1;
  counts[last] -= counts.reduce((n, c) => n + c, 0) - count;
  const plans: (number[] | null)[] = rows.map((row, ri) =>
    spread(row.arcs, counts[ri], row.r, pitch),
  );
  // Move up to three seats from the rows before into the last one, or back.
  for (let shift = 1; plans[last] === null && shift <= 3; shift++)
    for (const sign of [1, -1]) {
      for (let before = last - 1; before >= 0; before--) {
        const mine = counts[last] + sign * shift;
        const theirs = counts[before] - sign * shift;
        if (mine < 0 || mine > rows[last].capacity) continue;
        if (theirs < 0 || theirs > rows[before].capacity) continue;
        const a = spread(rows[last].arcs, mine, rows[last].r, pitch);
        const b = spread(rows[before].arcs, theirs, rows[before].r, pitch);
        if (a !== null && b !== null) {
          counts[last] = mine;
          counts[before] = theirs;
          plans[last] = a;
          plans[before] = b;
          break;
        }
      }
      if (plans[last] !== null) break;
    }
  if (plans.some((p) => p === null)) return null;
  const seats: Seat[] = [];
  rows.forEach((row, ri) => {
    const each = plans[ri]!;
    row.arcs.forEach((arc, ai) => {
      const k = each[ai];
      for (let i = 0; i < k; i++) {
        const angle =
          arc.length >= 2 * Math.PI - 1e-6
            ? arc.from + (2 * Math.PI * i) / k
            : arc.from + (arc.length * (i + 0.5)) / k;
        seats.push({
          row: ri,
          angle,
          x: cx + row.r * Math.cos(angle),
          y: cy + row.r * Math.sin(angle),
        });
      }
    });
  });
  return seats.length === count ? seats : null;
}

/** Same angle up to a small tolerance, on the circle. */
function near(a: number, b: number): boolean {
  const d = Math.abs(turn(a) - turn(b));
  return Math.min(d, 2 * Math.PI - d) < 0.02;
}

/**
 * `n` seats over `arcs`, mirror images alike: the arcs fall into groups of
 * one (lying across both middle lines, or the whole circle), two or four
 * (each other's mirror images), and every arc of a group gets the same
 * number — in proportion to its length, never more than it holds. Null
 * where `n` cannot be split that way.
 */
function spread(
  arcs: readonly Arc[],
  n: number,
  r: number,
  pitch: number,
): number[] | null {
  if (n === 0) return arcs.map(() => 0);
  const holds = arcs.map((a) => Math.floor((a.length * r) / pitch + 1e-9));
  // Group the arcs by their mirror images across both middle lines.
  const group = arcs.map(() => -1);
  const groups: number[][] = [];
  arcs.forEach((a, i) => {
    if (group[i] >= 0) return;
    const images = [
      Math.PI - a.from - a.length, // left ↔ right
      -a.from - a.length, // above ↔ below
      Math.PI + a.from, // both
    ];
    const members = [i];
    arcs.forEach((b, j) => {
      if (j === i || group[j] >= 0) return;
      if (
        Math.abs(b.length - a.length) < 0.02 &&
        images.some((from) => near(b.from, from))
      )
        members.push(j);
    });
    members.forEach((j) => (group[j] = groups.length));
    groups.push(members);
  });
  const total = arcs.reduce((sum, a) => sum + a.length, 0);
  const each = arcs.map(() => 0);
  let left = n;
  // In proportion first, a whole group at a time.
  for (const members of groups) {
    const arc = arcs[members[0]];
    const k = Math.min(holds[members[0]], Math.floor((n * arc.length) / total));
    if (k * members.length > left) continue;
    members.forEach((j) => (each[j] = k));
    left -= k * members.length;
  }
  // Then one more per arc, a whole group at a time, longest arcs first.
  const order = groups
    .map((g, i) => i)
    .sort((i, j) => arcs[groups[j][0]].length - arcs[groups[i][0]].length);
  for (let guard = 0; left > 0 && guard < n + 8; guard++) {
    let moved = false;
    for (const gi of order) {
      const members = groups[gi];
      if (members.length > left) continue;
      if (each[members[0]] >= holds[members[0]]) continue;
      members.forEach((j) => each[j]++);
      left -= members.length;
      moved = true;
      if (left === 0) break;
    }
    if (!moved) break;
  }
  return left === 0 ? each : null;
}
