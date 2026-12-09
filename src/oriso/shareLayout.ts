/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * A shared screen in a group view (B11): the screen first, the people beside
 * it, each view in its own look.
 *
 * Frank, 9 Dec 2026, after a draft that gave every view the same row of small
 * forms with a name beside each: use what makes each view what it is.
 *
 *   - Kreis: the people's round forms, as big as the room allows, around the
 *     screen: a column at the right, then one at the left, then a row below
 *     and one above. A name sits on the form's lower edge, short when the
 *     form is small; whoever speaks shows the full name and grows a little
 *     (the caller does that, in place, so nobody jumps).
 *   - Hain: the forms close together in a honeycomb at the screen's right,
 *     touching like the Hain's own cluster.
 *   - Felder: the moving rectangles in a column at the screen's right, big
 *     for a few people, smaller for more, and for many a list (a small
 *     picture and the name beside it), so a lot of people fit on one side.
 *   - Kacheln: tiles of one size in a block at the screen's right.
 *
 * For each view the sizes are a fixed list, so the layouts are a small known
 * set, pinned in `shareLayout.test.ts`. Of all the ways to place everybody
 * the plan takes the biggest screen, and among the ways within 10 % of it,
 * the biggest people.
 *
 * On a phone the shared screen matters more than the faces. Upright, the
 * screen takes the full width at the top and the people sit below it in two
 * columns with their names. Turned sideways (full screen turns it), the screen
 * takes the height and the people sit beside it in one column. Who does not
 * fit is counted in a "+N" place; the caller orders the people (raised hand,
 * then speaking, then who spoke last), so the mark holds the quiet ones.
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

/**
 * Where a person's name goes: on the form's lower edge (`bottom`), inside a
 * rectangle (`inside`), or beside a small picture in a list (`beside`).
 */
export type ShareName = "bottom" | "inside" | "beside";

/** One person's place: the form's or rectangle's box, and its name. */
export interface ShareSeat extends ShareBox {
  name: ShareName;
  /** For `beside`: px from the picture's right edge to the next obstacle. */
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
  /** How the people are drawn: round forms, rectangles, a list, tiles. */
  look: "forms" | "rectangles" | "list" | "tiles";
  /** The size of a form, or a rectangle's height, px. */
  size: number;
  /** How many rows and columns of people, on which side. */
  bands: { top: number; bottom: number; start: number; end: number };
}

/** The screen's aspect ratio when the share has not told us its own. */
export const SHARE_DEFAULT_ASPECT = 16 / 9;

/**
 * The biggest people within this share of the biggest screen win: people may
 * take up to a tenth of the screen's width to be seen properly (Frank, 9 Dec:
 * "show the circles of the users bigger").
 */
export const SHARE_SCREEN_TOLERANCE = 0.9;

/**
 * The screen never gets narrower than this share of the widest it could be:
 * on a small stage with many people the quietest ones are counted in "+N"
 * rather than squeezing the screen.
 */
export const SHARE_SCREEN_MIN = 0.6;

/** The Kreis's and the Hain's form sizes, biggest first, px. */
export const SHARE_FORMS = [120, 104, 96, 88, 80, 72, 64, 56, 48, 44, 40];
/** The Felder's rectangle widths (4:3), biggest first, px. */
export const SHARE_RECTANGLES = [320, 280, 240, 208, 176, 152, 128];
/** A list row: its picture (4:3) and its width with the name, px. */
export const SHARE_LIST_ROW = { height: 32, picture: 44, width: 176 };
/** The Kacheln's tile widths (4:3), biggest first, px. */
export const SHARE_TILES = [200, 176, 152, 128, 112, 96, 80];

/** Distance to the stage's edge, and between screen and people, px. */
const MARGIN = 8;
const GAP = 8;
/**
 * The Kreis's forms sit this far apart (of a form), so whoever speaks can
 * grow into the gap without covering a neighbour.
 */
const KREIS_SPACING = 1.22;
/** The Hain's forms touch, a little closer than their own size. */
const HAIN_SPACING = 0.98;
/** Below this stage aspect the Felder and Kacheln may go below the screen. */
const TABLET_ASPECT = 1.6;
/** The most columns on a side, and rows above or below. */
const MAX_COLUMNS = 3;
const MAX_ROWS = 2;
/** A phone's place: picture and name, and the step between rows. */
const PHONE_FORM = 44;
const PHONE_PITCH = 56;
const PHONE_COLUMN = 176;

/**
 * Whether the stage is a phone's: upright (taller than wide), or so low that
 * the people only fit beside the screen in one column.
 */
export function shareTight(stage: { width: number; height: number }): boolean {
  return stage.height > stage.width * 1.1 || stage.height < 480;
}

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(v, Math.max(lo, hi)));

/** The screen at the biggest size `aspect` allows in `w` × `h`. */
function fit(w: number, h: number, aspect: number): number {
  return Math.max(0, Math.min(w, h * aspect));
}

interface Layout {
  screen: ShareBox;
  places: ShareSeat[];
  capacity: number;
  size: number;
  look: SharePlan["look"];
  bands: SharePlan["bands"];
  /** A tie breaker among layouts within the tolerance: lower first. */
  rank: number;
}

/** Of the layouts that hold `count`, the biggest screen, then the biggest. */
function choose(
  candidates: Layout[],
  count: number,
  most: number,
): Layout | null {
  // The screen first: never below this share of its biggest width, even
  // if then not everybody gets a place (the rest go into "+N").
  const all = candidates.filter(
    (l) => l.screen.width >= most * SHARE_SCREEN_MIN,
  );
  if (all.length === 0) return null;
  const fitting = all.filter((l) => l.capacity >= count);
  if (fitting.length === 0)
    return all.reduce((a, b) =>
      b.capacity > a.capacity ||
      (b.capacity === a.capacity && b.screen.width > a.screen.width)
        ? b
        : a,
    );
  const best = Math.max(...fitting.map((l) => l.screen.width));
  return fitting
    .filter((l) => l.screen.width >= best * SHARE_SCREEN_TOLERANCE)
    .sort((a, b) => b.size - a.size || a.rank - b.rank)[0];
}

/** `count` spread evenly over `n` slots of a line `length` long. */
function spread(
  count: number,
  from: number,
  length: number,
  pitch: number,
  even: boolean,
): number[] {
  if (count === 0) return [];
  const step = even
    ? Math.max(pitch, Math.min(length / count, pitch * 1.6))
    : pitch;
  const start = from + (length - step * count) / 2;
  return Array.from({ length: count }, (_, i) => start + i * step);
}

/** How many of `count` each band takes, in band order, evenly or in turn. */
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

/**
 * The Kreis: round forms around the screen. Columns right, then left, then
 * rows below and above, spread out along the screen's edges.
 */
function kreisLayouts(
  count: number,
  width: number,
  height: number,
  oy: number,
  aspect: number,
): Layout[] {
  const out: Layout[] = [];
  for (const size of SHARE_FORMS) {
    const pitch = Math.round(size * KREIS_SPACING);
    // Room to the screen for a speaker who grows into the gap.
    const edge = Math.max(GAP, pitch - size);
    const perColumn = Math.floor((height - 2 * MARGIN) / pitch);
    for (let columns = 0; columns <= 2 * MAX_COLUMNS; columns++)
      for (let rows = 0; rows <= 2 * MAX_ROWS; rows++) {
        const end = Math.ceil(columns / 2);
        const start = columns - end;
        const bottom = Math.ceil(rows / 2);
        const top = rows - bottom;
        const sideW = (n: number): number => (n === 0 ? 0 : n * pitch + edge);
        const bandH = (n: number): number => (n === 0 ? 0 : n * pitch + edge);
        const areaW = width - 2 * MARGIN - sideW(start) - sideW(end);
        const areaH = height - 2 * MARGIN - bandH(top) - bandH(bottom);
        const sw = fit(areaW, areaH, aspect);
        if (sw <= 0) continue;
        const sh = sw / aspect;
        const perRow = Math.floor(sw / pitch);
        const capacity = columns * perColumn + rows * perRow;
        if (capacity < Math.min(count, 1)) continue;
        // The screen with its columns, centred together.
        const block = sideW(start) + sw + sideW(end);
        const left = (width - block) / 2;
        const screen: ShareBox = {
          x: left + sideW(start),
          y: oy + MARGIN + bandH(top) + (areaH - sh) / 2,
          width: sw,
          height: sh,
        };
        const lines: { kind: "row" | "column"; at: number; cap: number }[] = [];
        for (let i = 0; i < end; i++)
          lines.push({
            kind: "column",
            at: screen.x + sw + edge + i * pitch + (pitch - size) / 2,
            cap: perColumn,
          });
        for (let i = 0; i < start; i++)
          lines.push({
            kind: "column",
            at: screen.x - edge - (i + 1) * pitch + (pitch - size) / 2,
            cap: perColumn,
          });
        for (let i = 0; i < bottom; i++)
          lines.push({
            kind: "row",
            at: screen.y + sh + edge + i * pitch + (pitch - size) / 2,
            cap: perRow,
          });
        for (let i = 0; i < top; i++)
          lines.push({
            kind: "row",
            at: screen.y - edge - (i + 1) * pitch + (pitch - size) / 2,
            cap: perRow,
          });
        const take = share(
          Math.min(count, capacity),
          lines.map((l) => l.cap),
          true,
        );
        const places: ShareSeat[] = [];
        lines.forEach((line, i) => {
          const along =
            line.kind === "column"
              ? spread(take[i], oy + MARGIN, height - 2 * MARGIN, pitch, true)
              : spread(take[i], screen.x, sw, pitch, true);
          for (const a of along)
            places.push({
              x: line.kind === "column" ? line.at : a + (pitch - size) / 2,
              y: line.kind === "column" ? a + (pitch - size) / 2 : line.at,
              width: size,
              height: size,
              name: "bottom",
              nameRoom: 0,
            });
        });
        out.push({
          screen,
          places,
          capacity,
          size,
          look: "forms",
          bands: { top, bottom, start, end },
          // Around: columns before rows, an even split before a lopsided one.
          rank: rows * 10 + Math.abs(start - end),
        });
      }
  }
  return out;
}

/**
 * The Hain: the forms touching in a honeycomb at the screen's right, every
 * other column half a form lower, packed around the screen's middle.
 */
function hainLayouts(
  count: number,
  width: number,
  height: number,
  oy: number,
  aspect: number,
): Layout[] {
  const out: Layout[] = [];
  for (const size of SHARE_FORMS) {
    const pitch = Math.round(size * HAIN_SPACING);
    const across = Math.round(pitch * 0.87);
    const perColumn = Math.floor((height - 2 * MARGIN - pitch / 2) / pitch);
    for (let columns = 1; columns <= 2 * MAX_COLUMNS; columns++) {
      const bandW = (columns - 1) * across + pitch + GAP;
      const sw = fit(width - 2 * MARGIN - bandW, height - 2 * MARGIN, aspect);
      if (sw <= 0) continue;
      const sh = sw / aspect;
      const capacity = columns * perColumn;
      const left = (width - (sw + bandW)) / 2;
      const screen: ShareBox = {
        x: left,
        y: oy + (height - sh) / 2,
        width: sw,
        height: sh,
      };
      // Fill column by column, each centred on the screen's middle.
      const take = share(
        Math.min(count, capacity),
        Array.from({ length: columns }, () => perColumn),
        false,
      );
      const used = take.filter((k) => k > 0).length;
      const places: ShareSeat[] = [];
      const tallest = Math.max(...take);
      take.forEach((k, c) => {
        const x = screen.x + sw + GAP + c * across;
        const shift = c % 2 ? pitch / 2 : 0;
        const y0 =
          oy +
          clamp(
            height / 2 - (tallest * pitch) / 2,
            MARGIN,
            height - MARGIN - tallest * pitch - pitch / 2,
          ) +
          shift +
          ((tallest - k) * pitch) / 2;
        for (let j = 0; j < k; j++)
          places.push({
            x,
            y: y0 + j * pitch,
            width: size,
            height: size,
            name: "bottom",
            nameRoom: 0,
          });
      });
      // The screen and the cluster, centred together.
      const clusterW = (used - 1) * across + pitch;
      const shiftX = (width - (sw + GAP + clusterW)) / 2 - screen.x;
      screen.x += shiftX;
      for (const p of places) p.x += shiftX;
      out.push({
        screen,
        places,
        capacity,
        size,
        look: "forms",
        bands: { top: 0, bottom: 0, start: 0, end: columns },
        rank: columns,
      });
    }
  }
  return out;
}

/**
 * The Felder: rectangles in columns at the screen's right, big for a few, and
 * for many a list of small pictures with the names beside them.
 */
function felderLayouts(
  count: number,
  width: number,
  height: number,
  oy: number,
  aspect: number,
): Layout[] {
  const out: Layout[] = [];
  const kinds = [
    ...SHARE_RECTANGLES.map((w) => ({
      w,
      h: Math.round((w * 3) / 4),
      list: false,
    })),
    { w: SHARE_LIST_ROW.width, h: SHARE_LIST_ROW.height, list: true },
  ];
  for (const k of kinds)
    for (let columns = 1; columns <= 2; columns++) {
      const step = k.h + GAP;
      const perColumn = Math.floor((height - 2 * MARGIN + GAP) / step);
      const bandW = columns * (k.w + GAP);
      const sw = fit(width - 2 * MARGIN - bandW, height - 2 * MARGIN, aspect);
      if (sw <= 0) continue;
      const sh = sw / aspect;
      const capacity = columns * perColumn;
      const left = (width - (sw + bandW)) / 2;
      const screen: ShareBox = {
        x: left,
        y: oy + (height - sh) / 2,
        width: sw,
        height: sh,
      };
      const take = share(
        Math.min(count, capacity),
        Array.from({ length: columns }, () => perColumn),
        true,
      );
      const places: ShareSeat[] = [];
      take.forEach((n, c) => {
        const x = screen.x + sw + GAP + c * (k.w + GAP);
        const y0 =
          oy + clamp(height / 2 - (n * step - GAP) / 2, MARGIN, height);
        for (let j = 0; j < n; j++)
          places.push(
            k.list
              ? {
                  x,
                  y: y0 + j * step,
                  width: SHARE_LIST_ROW.picture,
                  height: k.h,
                  name: "beside",
                  nameRoom: k.w - SHARE_LIST_ROW.picture - GAP,
                }
              : {
                  x,
                  y: y0 + j * step,
                  width: k.w,
                  height: k.h,
                  name: "inside",
                  nameRoom: 0,
                },
          );
      });
      out.push({
        screen,
        places,
        capacity,
        // A list row is never preferred over a rectangle that fits.
        size: k.list ? 0 : k.h,
        look: k.list ? "list" : "rectangles",
        bands: { top: 0, bottom: 0, start: 0, end: columns },
        rank: columns,
      });
    }
  return out;
}

/** The Kacheln: tiles of one size in a block at the screen's right. */
function kachelnLayouts(
  count: number,
  width: number,
  height: number,
  oy: number,
  aspect: number,
): Layout[] {
  const out: Layout[] = [];
  for (const w of SHARE_TILES) {
    const h = Math.round((w * 3) / 4);
    const perColumn = Math.floor((height - 2 * MARGIN + GAP) / (h + GAP));
    for (let columns = 1; columns <= 5; columns++) {
      const bandW = columns * (w + GAP);
      const sw = fit(width - 2 * MARGIN - bandW, height - 2 * MARGIN, aspect);
      if (sw <= 0) continue;
      const sh = sw / aspect;
      const capacity = columns * perColumn;
      const rows = Math.min(
        perColumn,
        Math.ceil(Math.min(count, capacity) / columns),
      );
      const left = (width - (sw + bandW)) / 2;
      const screen: ShareBox = {
        x: left,
        y: oy + (height - sh) / 2,
        width: sw,
        height: sh,
      };
      const y0 =
        oy + clamp(height / 2 - (rows * (h + GAP) - GAP) / 2, MARGIN, height);
      const places: ShareSeat[] = [];
      for (let i = 0; i < Math.min(count, capacity); i++)
        places.push({
          x: screen.x + sw + GAP + (i % columns) * (w + GAP),
          y: y0 + Math.floor(i / columns) * (h + GAP),
          width: w,
          height: h,
          name: "inside",
          nameRoom: 0,
        });
      out.push({
        screen,
        places,
        capacity,
        size: h,
        look: "tiles",
        bands: { top: 0, bottom: 0, start: 0, end: columns },
        rank: columns,
      });
    }
  }
  return out;
}

/**
 * Rectangles or tiles in rows below the screen: on a stage less wide than
 * the screen (a tablet) that is where the room is.
 */
function belowLayouts(
  count: number,
  width: number,
  height: number,
  oy: number,
  aspect: number,
  kinds: readonly { w: number; h: number; list: boolean }[],
  look: (list: boolean) => SharePlan["look"],
): Layout[] {
  const out: Layout[] = [];
  // Only where the stage is clearly narrower than the screen (a tablet):
  // on a laptop the people stay on their one side at the right.
  if (width / height >= TABLET_ASPECT) return out;
  for (const k of kinds)
    for (let rows = 1; rows <= 3; rows++) {
      const step = k.w + GAP;
      const perRow = Math.floor((width - 2 * MARGIN + GAP) / step);
      const bandH = rows * (k.h + GAP);
      const sw = fit(width - 2 * MARGIN, height - 2 * MARGIN - bandH, aspect);
      if (sw <= 0 || perRow === 0) continue;
      const sh = sw / aspect;
      const capacity = rows * perRow;
      const top = oy + (height - (sh + bandH)) / 2;
      const screen: ShareBox = {
        x: (width - sw) / 2,
        y: top,
        width: sw,
        height: sh,
      };
      const take = share(
        Math.min(count, capacity),
        Array.from({ length: rows }, () => perRow),
        true,
      );
      const places: ShareSeat[] = [];
      take.forEach((n, r) => {
        const x0 = (width - (n * step - GAP)) / 2;
        const y = screen.y + sh + GAP + r * (k.h + GAP);
        for (let j = 0; j < n; j++)
          places.push(
            k.list
              ? {
                  x: x0 + j * step,
                  y,
                  width: SHARE_LIST_ROW.picture,
                  height: k.h,
                  name: "beside",
                  nameRoom: k.w - SHARE_LIST_ROW.picture - GAP,
                }
              : {
                  x: x0 + j * step,
                  y,
                  width: k.w,
                  height: k.h,
                  name: "inside",
                  nameRoom: 0,
                },
          );
      });
      out.push({
        screen,
        places,
        capacity,
        size: k.list ? 0 : k.h,
        look: look(k.list),
        bands: { top: 0, bottom: rows, start: 0, end: 0 },
        rank: 10 + rows,
      });
    }
  return out;
}

const FELDER_KINDS = [
  ...SHARE_RECTANGLES.map((w) => ({
    w,
    h: Math.round((w * 3) / 4),
    list: false,
  })),
  { w: SHARE_LIST_ROW.width, h: SHARE_LIST_ROW.height, list: true },
];
const KACHEL_KINDS = SHARE_TILES.map((w) => ({
  w,
  h: Math.round((w * 3) / 4),
  list: false,
}));

const LAYOUTS: Record<
  ShareView,
  (
    count: number,
    width: number,
    height: number,
    oy: number,
    aspect: number,
  ) => Layout[]
> = {
  kreis: kreisLayouts,
  hain: hainLayouts,
  felder: (count, width, height, oy, aspect) => [
    ...felderLayouts(count, width, height, oy, aspect),
    ...belowLayouts(count, width, height, oy, aspect, FELDER_KINDS, (list) =>
      list ? "list" : "rectangles",
    ),
  ],
  kacheln: (count, width, height, oy, aspect) => [
    ...kachelnLayouts(count, width, height, oy, aspect),
    ...belowLayouts(
      count,
      width,
      height,
      oy,
      aspect,
      KACHEL_KINDS,
      () => "tiles",
    ),
  ],
};

function emptyPlan(stage: ShareBox): SharePlan {
  return {
    screen: stage,
    seats: [],
    shown: [],
    more: null,
    tight: false,
    look: "forms",
    size: 0,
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
    width:
      mark.name === "beside" ? mark.width + GAP + mark.nameRoom : mark.width,
    height: mark.height,
  };
  return {
    seats: Array.from({ length: count }, (_, i) =>
      i < shownCount ? places[i] : { ...box, name: mark.name, nameRoom: 0 },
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
  const upright = height > width;
  if (upright) {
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
          name: "beside",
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
        name: "beside",
        nameRoom: width - MARGIN - x - PHONE_FORM - GAP,
      });
  }
  return {
    screen,
    ...withMore(places, count),
    tight: true,
    look: "list",
    size: PHONE_FORM,
    bands: upright
      ? { top: 0, bottom: places.length / 2, start: 0, end: 0 }
      : { top: 0, bottom: 0, start: 0, end: 1 },
  };
}

/**
 * Where the screen and each of `count` people go while a screen is shared,
 * in `view`'s look. The stage's `offsetY` (the header's height, where the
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
  const most = fit(width - 2 * MARGIN, height - 2 * MARGIN, aspect);
  const chosen = choose(
    LAYOUTS[view](count, width, height, oy, aspect),
    count,
    most,
  );
  if (chosen === null) return emptyPlan({ x: 0, y: oy, width, height });
  return {
    screen: chosen.screen,
    ...withMore(chosen.places, count),
    tight: false,
    look: chosen.look,
    size: chosen.size,
    bands: chosen.bands,
  };
}
