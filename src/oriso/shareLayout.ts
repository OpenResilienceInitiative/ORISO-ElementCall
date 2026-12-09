/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * A shared screen in a group view (B11): the screen first, the people in a
 * fixed raster of places around it.
 *
 * Frank, 8 and 9 Dec 2026, after drafts whose sizes were computed per count
 * and whose names ran into each other and onto the screen: sketch the split
 * first, then build it. Every person gets one place of a fixed size: the form
 * (or tile) and, beside it on the right, one line for the name. The hand and
 * the microphone sit on the form, so nothing ever reaches into a neighbour's
 * place or onto the screen.
 *
 * The places go in rows above the screen first; a column (right, then left)
 * only where rows alone would cost the screen more than 3 %; rows below come
 * last. Of all the ways to place everybody the
 * plan takes the biggest screen, and among the ways within 3 % of it, the
 * biggest forms (a few people get big forms, forty get small ones). The place
 * sizes are a fixed list (`SHARE_PLACES`), so the layouts are a small, known
 * set, pinned in `shareLayout.test.ts`.
 *
 * Each view keeps its own look in the same places:
 *   - Kreis: the rows split between above and below the screen, the columns
 *     between right and left, spread out over the screen's length, each form
 *     floating a little: around the screen, airy;
 *   - Hain: all rows on top, every other row half a place along and pulled
 *     up into the gaps (a honeycomb), packed together over the screen's
 *     middle: close, "muggelig";
 *   - Felder and Kacheln: packed rows of tiles.
 *
 * On a phone the shared screen matters more than the faces. Upright, the
 * screen takes the full width at the top and the people sit below it in two
 * columns. Turned sideways (full screen turns it), the screen takes the
 * height and the people sit beside it in one column. Who does not fit is
 * counted in a "+N" place; the caller orders the people (raised hand, then
 * speaking, then who spoke last), so the mark holds the quiet ones.
 *
 * Pure, so every client draws the same stage and the tests pin it.
 */
export type ShareView = "kreis" | "hain" | "felder" | "kacheln";

export interface ShareBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One person's place: the form's box, and the room to its right for the name. */
export interface ShareSeat extends ShareBox {
  /** px from the form's right edge (plus the name's gap) to the next obstacle. */
  nameRoom: number;
}

export interface SharePlan {
  /** The shared screen's box. */
  screen: ShareBox;
  /**
   * One per person, in the order given. A person who has no place (more
   * people than places) has the "+N" place's box and `shown` false.
   */
  seats: ShareSeat[];
  shown: boolean[];
  /** The people who have no place, and where their count is drawn. */
  more: { count: number; box: ShareBox } | null;
  /** Whether this is a phone's arrangement (the caller orders by recency). */
  tight: boolean;
  /** The form size of every place, px. */
  form: number;
  /** How many rows and columns of places, on which side. */
  bands: { top: number; bottom: number; start: number; end: number };
}

/** The screen's aspect ratio when the share has not told us its own. */
export const SHARE_DEFAULT_ASPECT = 16 / 9;

/**
 * The place sizes, biggest first: the form, and the room for the name beside
 * it (px at name size 1; about 20, 18, 16, 14 and 12 characters).
 */
export const SHARE_PLACES: readonly { form: number; name: number }[] = [
  { form: 64, name: 132 },
  { form: 56, name: 124 },
  { form: 48, name: 116 },
  { form: 40, name: 104 },
  { form: 36, name: 88 },
];

/** The biggest forms within this share of the biggest screen win. */
export const SHARE_SCREEN_TOLERANCE = 0.97;

/** Distance to the stage's edge, and between places, screen and bands, px. */
const MARGIN = 8;
const GAP = 8;
/** The most rows of places the plan will stack, and columns per stage. */
const MAX_ROWS = 6;
const MAX_COLUMNS = 2;
/** A row costs the screen its height; a column, its width. Ties go to rows. */
const ROW_COST = 10;
const COLUMN_COST = 22;
/** The Kreis spreads its places up to this many times a place apart. */
const KREIS_SPREAD = 1.6;
/** How far a Kreis form floats off its line, px. */
const KREIS_FLOAT = 4;
/**
 * A Hain row sits this far below the one above it: half a form plus the
 * height of a name at name size 1.5, so the half-step-along forms never
 * cover the names of the row above.
 */
const hainPitch = (form: number): number => Math.ceil(form / 2 + 22);
/** A phone's place: form and name, and the step between rows. */
const PHONE_FORM = 44;
const PHONE_PITCH = 56;
const PHONE_COLUMN = 176;

interface Style {
  /** Rows split above and below, columns right and left. */
  split: boolean;
  /** Spread over the screen's length (`even`), or packed in its middle. */
  spread: "even" | "packed";
  /** Every other row half a place along and pulled up (honeycomb). */
  stagger: boolean;
  /** How far forms float off their line, px. */
  float: number;
}

const STYLES: Record<ShareView, Style> = {
  kreis: { split: true, spread: "even", stagger: false, float: KREIS_FLOAT },
  hain: { split: false, spread: "packed", stagger: true, float: 0 },
  felder: { split: false, spread: "packed", stagger: false, float: 0 },
  kacheln: { split: false, spread: "packed", stagger: false, float: 0 },
};

/**
 * Whether the stage is a phone's: upright (taller than wide), or so low that
 * the people only fit beside the screen in one column.
 */
export function shareTight(stage: { width: number; height: number }): boolean {
  return stage.height > stage.width * 1.1 || stage.height < 480;
}

interface Candidate {
  place: { form: number; name: number };
  /** The width of one place: form, gap, name, gap. */
  step: number;
  pitch: number;
  top: number;
  bottom: number;
  start: number;
  end: number;
  topHeight: number;
  bottomHeight: number;
  perRow: number;
  perColumn: number;
  capacity: number;
  areaWidth: number;
  areaHeight: number;
  screenWidth: number;
  cost: number;
}

/** The height of `lines` rows of places. */
function bandHeight(form: number, pitch: number, lines: number): number {
  return lines === 0 ? 0 : form + GAP + (lines - 1) * pitch;
}

/** A row's places; in a honeycomb every other row holds one less. */
function rowCapacity(perRow: number, lines: number, stagger: boolean): number {
  let total = 0;
  for (let i = 0; i < lines; i++) total += perRow - (stagger && i % 2 ? 1 : 0);
  return total;
}

function candidates(
  width: number,
  height: number,
  style: Style,
  aspect: number,
): Candidate[] {
  const out: Candidate[] = [];
  for (const place of SHARE_PLACES) {
    const step = place.form + GAP + place.name + GAP;
    const pitch = style.stagger ? hainPitch(place.form) : place.form + GAP;
    for (let rows = 0; rows <= MAX_ROWS; rows++)
      for (let columns = 0; columns <= MAX_COLUMNS; columns++) {
        const top = style.split ? Math.ceil(rows / 2) : rows;
        const bottom = rows - top;
        const end = style.split ? Math.ceil(columns / 2) : columns;
        const start = columns - end;
        const topHeight = bandHeight(place.form, pitch, top);
        const bottomHeight = bandHeight(place.form, pitch, bottom);
        // Columns run the stage's full height beside the screen; rows run
        // over the screen only, between the columns, so the two never meet.
        const perColumn = Math.floor(
          (height - 2 * MARGIN + GAP) / (place.form + GAP),
        );
        const areaWidth =
          width -
          2 * MARGIN -
          columns * step -
          (start > 0 ? GAP : 0) -
          (end > 0 ? GAP : 0);
        const perRow = Math.floor((areaWidth + GAP) / step);
        const capacity =
          rowCapacity(perRow, top, style.stagger) +
          rowCapacity(perRow, bottom, style.stagger) +
          columns * perColumn;
        const areaHeight =
          height -
          2 * MARGIN -
          topHeight -
          bottomHeight -
          (top > 0 ? GAP : 0) -
          (bottom > 0 ? GAP : 0);
        if (areaWidth <= 0 || areaHeight <= 0) continue;
        out.push({
          place,
          step,
          pitch,
          top,
          bottom,
          start,
          end,
          topHeight,
          bottomHeight,
          perRow,
          perColumn,
          capacity,
          areaWidth,
          areaHeight,
          screenWidth: Math.min(areaWidth, areaHeight * aspect),
          cost: rows * ROW_COST + columns * COLUMN_COST,
        });
      }
  }
  return out;
}

/** The candidate for `count` people: biggest screen, then biggest forms. */
function choose(all: Candidate[], count: number): Candidate {
  const fitting = all.filter((c) => c.capacity >= count);
  if (fitting.length === 0)
    // More people than any raster holds: the most places, at the smallest.
    return all.reduce((a, b) =>
      b.capacity > a.capacity ||
      (b.capacity === a.capacity && b.screenWidth > a.screenWidth)
        ? b
        : a,
    );
  const best = Math.max(...fitting.map((c) => c.screenWidth));
  return fitting
    .filter((c) => c.screenWidth >= best * SHARE_SCREEN_TOLERANCE)
    .sort(
      (a, b) =>
        // Rows above first: a column only where rows would cost the
        // screen more than the tolerance (Frank, 9 Dec 2026).
        a.start + a.end - (b.start + b.end) ||
        b.place.form - a.place.form ||
        a.cost - b.cost ||
        b.screenWidth - a.screenWidth,
    )[0];
}

/** How many of `count` each band takes, in band order. */
function share(count: number, capacity: number[], even: boolean): number[] {
  const take = capacity.map(() => 0);
  let rest = count;
  capacity.forEach((cap, i) => {
    const k = even
      ? Math.min(cap, Math.ceil(rest / (capacity.length - i)))
      : Math.min(cap, rest);
    take[i] = k;
    rest -= k;
  });
  for (let i = 0; rest > 0 && i < capacity.length; i++) {
    const k = Math.min(capacity[i] - take[i], rest);
    take[i] += k;
    rest -= k;
  }
  return take;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(v, Math.max(lo, hi)));

/** A small, fixed drift per place, so the Kreis's forms float. */
const drift = (i: number, amount: number): number =>
  amount === 0 ? 0 : Math.round(Math.sin(i * 1.9) * amount);

function emptyPlan(stage: ShareBox): SharePlan {
  return {
    screen: stage,
    seats: [],
    shown: [],
    more: null,
    tight: false,
    form: 0,
    bands: { top: 0, bottom: 0, start: 0, end: 0 },
  };
}

/** The "+N" mark in the last place, and which people are shown. */
function withMore(
  places: ShareSeat[],
  count: number,
): Pick<SharePlan, "seats" | "shown" | "more"> {
  if (count <= places.length)
    return {
      seats: places.slice(0, count),
      shown: places.slice(0, count).map(() => true),
      more: null,
    };
  const shownCount = Math.max(0, places.length - 1);
  const mark = places[places.length - 1];
  const box: ShareBox = {
    x: mark.x,
    y: mark.y,
    width: mark.width + GAP + mark.nameRoom,
    height: mark.height,
  };
  return {
    seats: Array.from({ length: count }, (_, i) =>
      i < shownCount ? places[i] : { ...box, nameRoom: 0 },
    ),
    shown: Array.from({ length: count }, (_, i) => i < shownCount),
    more: { count: count - shownCount, box },
  };
}

/** A phone: screen at the top in two columns below, or beside in one. */
function phonePlan(
  count: number,
  stage: { width: number; height: number },
  oy: number,
  aspect: number,
): SharePlan {
  const { width, height } = stage;
  const places: ShareSeat[] = [];
  let screen: ShareBox;
  if (height > width) {
    const w = width - 2 * MARGIN;
    const h = Math.min(w / aspect, height / 2);
    screen = {
      x: (width - h * aspect) / 2,
      y: oy + MARGIN,
      width: h * aspect,
      height: h,
    };
    const columnWidth = (width - 2 * MARGIN) / 2;
    const first = screen.y + h + GAP * 2;
    const rows = Math.max(
      1,
      Math.floor((oy + height - MARGIN - first) / PHONE_PITCH),
    );
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < 2; c++)
        places.push({
          x: MARGIN + c * columnWidth,
          y: first + r * PHONE_PITCH,
          width: PHONE_FORM,
          height: PHONE_FORM,
          nameRoom: columnWidth - PHONE_FORM - 2 * GAP,
        });
  } else {
    const column = Math.min(PHONE_COLUMN, width / 3);
    const h = Math.min(
      height - 2 * MARGIN,
      (width - 2 * MARGIN - column) / aspect,
    );
    screen = {
      x: MARGIN,
      y: oy + (height - h) / 2,
      width: h * aspect,
      height: h,
    };
    const x = screen.x + screen.width + GAP;
    const rows = Math.max(1, Math.floor((height - 2 * MARGIN) / PHONE_PITCH));
    for (let r = 0; r < rows; r++)
      places.push({
        x,
        y: oy + MARGIN + r * PHONE_PITCH,
        width: PHONE_FORM,
        height: PHONE_FORM,
        nameRoom: width - MARGIN - x - PHONE_FORM - GAP,
      });
  }
  return {
    screen,
    ...withMore(places, count),
    tight: true,
    form: PHONE_FORM,
    bands:
      height > width
        ? { top: 0, bottom: places.length / 2, start: 0, end: 0 }
        : { top: 0, bottom: 0, start: 0, end: 1 },
  };
}

/**
 * Where the screen and each of `count` people go while a screen is shared,
 * in `view`'s style. The stage's `offsetY` (the header's height, where the
 * stage starts below it) is added to every y.
 */
export function sharePlan(
  count: number,
  stage: { width: number; height: number; offsetY?: number },
  view: ShareView,
  aspect = SHARE_DEFAULT_ASPECT,
): SharePlan {
  const oy = stage.offsetY ?? 0;
  const { width, height } = stage;
  if (width <= 0 || height <= 0 || count <= 0)
    return emptyPlan({
      x: 0,
      y: oy,
      width: Math.max(0, width),
      height: Math.max(0, height),
    });
  if (shareTight(stage)) return phonePlan(count, stage, oy, aspect);

  const style = STYLES[view];
  const c = choose(candidates(width, height, style, aspect), count);
  const { form } = c.place;
  const screenHeight = c.screenWidth / aspect;
  const screen: ShareBox = {
    x:
      MARGIN +
      c.start * c.step +
      (c.start > 0 ? GAP : 0) +
      (c.areaWidth - c.screenWidth) / 2,
    y:
      oy +
      MARGIN +
      c.topHeight +
      (c.top > 0 ? GAP : 0) +
      // The Kreis sits in the middle; packed views hug the rows above.
      (style.split || c.bottom > 0 ? (c.areaHeight - screenHeight) / 2 : 0),
    width: c.screenWidth,
    height: screenHeight,
  };

  interface Band {
    kind: "row" | "column";
    /** For a row its y, for a column its x. */
    at: number;
    line: number;
    capacity: number;
  }
  // The screen's area, between the columns; the columns stand at its edges.
  const areaLeft = MARGIN + c.start * c.step + (c.start > 0 ? GAP : 0);
  const bands: Band[] = [];
  const rowCap = (line: number): number =>
    c.perRow - (style.stagger && line % 2 ? 1 : 0);
  for (let i = 0; i < c.top; i++)
    bands.push({
      kind: "row",
      at: screen.y - GAP - c.topHeight + i * c.pitch,
      line: i,
      capacity: rowCap(i),
    });
  for (let i = 0; i < c.end; i++)
    bands.push({
      kind: "column",
      at: areaLeft + c.areaWidth + GAP + i * c.step,
      line: i,
      capacity: c.perColumn,
    });
  for (let i = 0; i < c.start; i++)
    bands.push({
      kind: "column",
      at: areaLeft - GAP - (i + 1) * c.step,
      line: i,
      capacity: c.perColumn,
    });
  for (let i = 0; i < c.bottom; i++)
    bands.push({
      kind: "row",
      at: screen.y + screen.height + GAP + i * c.pitch,
      line: i,
      capacity: rowCap(i),
    });

  const placeCount = Math.min(count, c.capacity);
  const take = share(
    placeCount,
    bands.map((b) => b.capacity),
    style.spread === "even",
  );
  // A packed row lines up under the first row of its band, so the
  // honeycomb's half step is measured from the same edge.
  const firstRowTake = take[0] ?? 0;
  const places: ShareSeat[] = [];
  const centreX = screen.x + screen.width / 2;
  // Rows stay over the screen's area, between the columns.
  const left = areaLeft;
  const right = left + c.areaWidth;
  bands.forEach((band, b) => {
    const k = take[b];
    if (k === 0) return;
    if (band.kind === "row") {
      if (style.spread === "even") {
        const span = Math.min(right - left, Math.max(screen.width, k * c.step));
        const step = Math.max(
          c.step,
          Math.min(c.step * KREIS_SPREAD, span / k),
        );
        const x0 = clamp(
          centreX - (step * k) / 2 + (step - c.step) / 2,
          left,
          right - (k - 1) * step - c.step,
        );
        for (let j = 0; j < k; j++) {
          const x = x0 + j * step;
          places.push({
            x,
            y: band.at + drift(places.length, style.float),
            width: form,
            height: form,
            nameRoom: Math.min(step, right - x) - form - 2 * GAP,
          });
        }
      } else {
        const full = Math.max(k, firstRowTake);
        const shift = style.stagger && band.line % 2 ? c.step / 2 : 0;
        const x0 =
          clamp(
            centreX - (full * c.step) / 2,
            left,
            right - full * c.step - (shift > 0 ? c.step / 2 : 0),
          ) + shift;
        for (let j = 0; j < k; j++)
          places.push({
            x: x0 + j * c.step,
            y: band.at,
            width: form,
            height: form,
            nameRoom: c.place.name,
          });
      }
    } else {
      const pitch = form + GAP;
      const step =
        style.spread === "even"
          ? Math.max(pitch, Math.min(pitch * KREIS_SPREAD, screen.height / k))
          : pitch;
      const top = oy + MARGIN;
      const bottom = oy + height - MARGIN;
      const y0 = clamp(
        screen.y + screen.height / 2 - (step * k) / 2 + (step - pitch) / 2,
        top,
        bottom - (k - 1) * step - form,
      );
      for (let j = 0; j < k; j++)
        places.push({
          x: band.at + drift(places.length, style.float),
          y: y0 + j * step,
          width: form,
          height: form,
          nameRoom: c.place.name,
        });
    }
  });

  return {
    screen,
    ...withMore(places, count),
    tight: false,
    form,
    bands: { top: c.top, bottom: c.bottom, start: c.start, end: c.end },
  };
}
