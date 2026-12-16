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
  PAIR_SPARE_PX,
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
  /**
   * How far a listening form may grow while it speaks (B15, #231): at most
   * the emphasis asked for, and only as far as it touches no neighbour that
   * is still `AFTERGLOW` of its own growth larger, and stays on the stage.
   * 1 where no gap is left.
   */
  grow: number;
}

/** How the speaker is shown (B15, #231). */
export interface KreisEmphasis {
  /** How much bigger a speaking or pinned form gets; `KREIS_EMPHASIS` if not given. */
  emphasis?: number;
  /**
   * Every seat at its listening size, whoever speaks: the plan does not
   * change with the speaker, who grows by a CSS scale up to `grow`.
   */
  reserve?: boolean;
}

/** The share of its growth a form keeps a moment after it spoke (B15, #231). */
const AFTERGLOW = 0.3;

type Stage = { width: number; height: number; offsetY?: number };

/**
 * The largest factor every one of `seats` may grow by, from where it
 * stands: clear of each other seat grown by `AFTERGLOW` of that, and on the
 * stage. Forms are round, so the test is between their middles.
 */
function growLimit(seats: readonly KreisSpot[], stage: Stage): number {
  const top = stage.offsetY ?? 0;
  let limit = Infinity;
  for (const a of seats) {
    const ax = a.x + a.size / 2;
    const ay = a.y + a.size / 2;
    const edge = Math.min(
      ax,
      stage.width - ax,
      ay - top,
      top + stage.height - ay,
    );
    limit = Math.min(limit, (2 * edge) / a.size);
    for (const b of seats) {
      if (b === a) continue;
      const d = Math.hypot(b.x + b.size / 2 - ax, b.y + b.size / 2 - ay);
      // a.size·g/2 + b.size·(1 + AFTERGLOW·(g − 1))/2 ≤ d, solved for g.
      limit = Math.min(
        limit,
        (d - (b.size * (1 - AFTERGLOW)) / 2) /
          (a.size / 2 + (b.size * AFTERGLOW) / 2),
      );
      // Both grown at once — two talking over each other, or a pinned form
      // beside the speaker (#231 review) — with B15's spare between them.
      limit = Math.min(limit, (d - PAIR_SPARE_PX) / ((a.size + b.size) / 2));
    }
  }
  return limit;
}

/** `limit` as the plan's `grow`: within 1 and the emphasis, a little under. */
function growFrom(limit: number, emphasis: number): number {
  return Math.max(1, Math.floor(Math.min(limit, emphasis) * 1000) / 1000);
}

/**
 * The single ring as a `KreisRows`, with how far its forms may grow. With
 * the room reserved it is B15's reserved ring (#231), its `grow` included.
 */
function ringOf(
  count: number,
  stage: Stage,
  grown: ReadonlySet<number>,
  emphasis: number,
  reserve = false,
): KreisRows {
  if (reserve)
    return {
      ...kreisPlan(count, stage, new Set(), { emphasis, reserve: true }),
      rows: 1,
    };
  const ring = kreisPlan(count, stage, grown);
  const listening = grown.size === 0 ? ring : kreisPlan(count, stage);
  return {
    ...ring,
    rows: 1,
    grow: growFrom(growLimit(listening.seats, stage), emphasis),
  };
}

interface Layout {
  size: number;
  rows: { r: number; arcs: Arc[]; capacity: number }[];
}

export function kreisRows(
  count: number,
  stage: Stage,
  emphasised: ReadonlySet<number> = new Set(),
  { emphasis = KREIS_EMPHASIS, reserve = false }: KreisEmphasis = {},
): KreisRows {
  const grown = reserve ? new Set<number>() : emphasised;
  // Three or fewer are no rows; the ring's own small-group rules hold.
  if (count <= 3) return ringOf(count, stage, grown, emphasis, reserve);
  /*
   * Where everybody sits depends on how many there are and on the stage,
   * not on who speaks: worked out once and kept (it takes a few
   * milliseconds for 40), while somebody speaking only changes sizes.
   */
  const key = `${count}:${stage.width}x${stage.height}+${stage.offsetY ?? 0}`;
  if (cache?.key !== key) cache = { key, plan: arrange(count, stage) };
  const { centre, indicator, rows, places, size, limit } = cache.plan;
  if (places === null) return ringOf(count, stage, grown, emphasis, reserve);
  const big = Math.min(size * emphasis, size * (1 + SPACE));
  return {
    centre,
    indicator,
    rows,
    grow: growFrom(limit, emphasis),
    seats: places.map((p, i): KreisSpot => {
      const s = grown.has(i) ? big : size;
      return { x: p.x - s / 2, y: p.y - s / 2, size: s };
    }),
  };
}

interface Arrangement {
  centre: KreisSpot;
  indicator: boolean;
  rows: number;
  size: number;
  /** The seats' middles in seat order; null where rows do not work. */
  places: Seat[] | null;
  /** How far the listening forms may grow (`growLimit`). */
  limit: number;
}

let cache: { key: string; plan: Arrangement } | null = null;

function arrange(count: number, stage: Stage): Arrangement {
  const ring = kreisPlan(count, stage);
  const { centre, indicator } = ring;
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
  const none: Arrangement = {
    centre,
    indicator,
    rows: 1,
    size: 0,
    places: null,
    limit: 1,
  };
  if (largest < SMALLEST) return none;
  // The biggest forms that seat everybody: halved down to the pixel, then
  // a few pixels above checked, since room does not shrink quite evenly.
  let lo = SMALLEST - 1;
  let hi = largest;
  if (layoutFor(SMALLEST) === null) return none;
  lo = SMALLEST;
  while (hi - lo > 1) {
    const midSize = Math.floor((lo + hi) / 2);
    if (layoutFor(midSize) !== null) lo = midSize;
    else hi = midSize;
  }
  if (layoutFor(hi) !== null) lo = hi;
  let best = layoutFor(lo)!;
  for (let size = lo + 1; size <= Math.min(largest, lo + 4); size++) {
    const bigger = layoutFor(size);
    if (bigger !== null) best = bigger;
  }
  // Fewer rows where that costs the forms little.
  for (
    let size = best.size - 1;
    size >= Math.max(SMALLEST, best.size * FEWER_ROWS);
    size--
  ) {
    const fewer = layoutFor(size);
    if (fewer !== null && fewer.rows.length < best.rows.length) best = fewer;
  }
  // Seated, or a size smaller where the mirror cannot be kept.
  let seats: Seat[] | null = null;
  for (let tries = 0; seats === null && tries < 8; tries++) {
    seats = seat(best, count, cx, cy);
    if (seats !== null) break;
    const smaller = layoutFor(best.size - 1);
    if (smaller === null) return none;
    best = smaller;
  }
  if (seats === null) return none;
  // Around the circle from the top, inner rows first.
  seats.sort((a, b) => a.row - b.row || turn(a.angle) - turn(b.angle));
  return {
    centre,
    indicator,
    rows: best.rows.length,
    size: best.size,
    places: seats,
    limit: growLimit(
      seats.map((p) => ({
        x: p.x - best.size / 2,
        y: p.y - best.size / 2,
        size: best.size,
      })),
      stage,
    ),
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
  const steps = 360;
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

/** How much bigger rows must make the forms before they replace the ring. */
const ROWS_WORTH = 1.15;

/**
 * The Kreis as it is drawn: the single ring (`kreisPlan`, `rows: 1`) while
 * it gives the forms nearly as much room, rows (`kreisRows`) where they
 * make the forms clearly bigger.
 */
export function kreisSeats(
  count: number,
  stage: Stage,
  emphasised: ReadonlySet<number> = new Set(),
  how: KreisEmphasis = {},
): KreisRows {
  const emphasis = how.emphasis ?? KREIS_EMPHASIS;
  const ring = ringOf(
    count,
    stage,
    how.reserve ? new Set() : emphasised,
    emphasis,
    how.reserve,
  );
  if (count <= 3) return ring;
  const rows = kreisRows(count, stage, emphasised, how);
  const base = (plan: KreisPlan): number =>
    Math.min(...plan.seats.map((s) => s.size));
  return rows.rows > 1 && base(rows) >= base(ring) * ROWS_WORTH ? rows : ring;
}
