/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * A shared screen in a group view (B11): one logic for every group view.
 *
 * Frank, 9 Dec 2026, after four views with four layouts: "simplify, find one
 * overlying logic for the group views, or we program ourselves to death".
 *
 *   1. The screen first, as big as the stage allows.
 *   2. The people in one strip at its right (on a tablet-shaped stage also
 *      below it): one column, two if needed.
 *   3. As big as possible: the plan takes the biggest people whose screen is
 *      within 10 % of the biggest screen; for many people a list of small
 *      pictures with the name beside each.
 *   4. The screen never drops below 60 % of its widest; who does not fit
 *      then is counted in "+N".
 *
 * The view only decides the people's shape: round forms with the name on
 * their lower edge (Kreis, Hain), or rectangles with the name inside
 * (Felder, Kacheln). The sizes are a fixed list, so the layouts are a small
 * known set, pinned in `shareLayout.test.ts`.
 *
 * On a phone the shared screen matters more than the faces. Upright, the
 * screen takes the full width at the top and the people sit below it in two
 * columns with their names. Turned sideways (full screen turns it), the screen
 * takes the height and the people sit beside it in one column. The caller
 * decides who gets the places (`nextShareOrder`): everybody keeps theirs,
 * and somebody speaking or with a raised hand comes in from "+N".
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
  look: "forms" | "rectangles" | "list";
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

/** The round forms' sizes (Kreis, Hain), biggest first, px. */
export const SHARE_FORMS = [120, 104, 96, 88, 80, 72, 64, 56, 48, 44, 40];
/** The rectangles' widths (Felder, Kacheln; 4:3), biggest first, px. */
export const SHARE_RECTANGLES = [320, 280, 240, 208, 176, 152, 128];
/** A list row: its picture (4:3) and its width with the name, px. */
export const SHARE_LIST_ROW = { height: 32, picture: 44, width: 176 };

/** Distance to the stage's edge, and between screen and people, px. */
const MARGIN = 8;
const GAP = 8;
/** Below this stage aspect (a tablet) the people may also go below the screen. */
const TABLET_ASPECT = 1.6;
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

/** One kind of person in the strip: its box, and where its name goes. */
interface Kind {
  w: number;
  h: number;
  list: boolean;
  name: ShareName;
  look: SharePlan["look"];
}

/** Round forms (Kreis, Hain), the name on the form's lower edge. */
const ROUND: Kind[] = SHARE_FORMS.map((s) => ({
  w: s,
  h: s,
  list: false,
  name: "bottom",
  look: "forms",
}));
/** Rectangles (Felder, Kacheln, 4:3), the name inside. */
const SQUARE: Kind[] = SHARE_RECTANGLES.map((w) => ({
  w,
  h: Math.round((w * 3) / 4),
  list: false,
  name: "inside",
  look: "rectangles",
}));
/** For many: a list of small pictures, the name beside each. */
const LIST: Kind = {
  w: SHARE_LIST_ROW.width,
  h: SHARE_LIST_ROW.height,
  list: true,
  name: "beside",
  look: "list",
};

/** A person of `kind` at `x`, `y`. */
function placeOf(kind: Kind, x: number, y: number): ShareSeat {
  return kind.list
    ? {
        x,
        y,
        width: SHARE_LIST_ROW.picture,
        height: kind.h,
        name: "beside",
        nameRoom: kind.w - SHARE_LIST_ROW.picture - GAP,
      }
    : { x, y, width: kind.w, height: kind.h, name: kind.name, nameRoom: 0 };
}

/**
 * The one logic for every group view: the people in one or two columns at
 * the screen's right, as big as the tolerance allows, a list for many.
 */
function stripLayouts(
  count: number,
  width: number,
  height: number,
  oy: number,
  aspect: number,
  kinds: readonly Kind[],
): Layout[] {
  const out: Layout[] = [];
  for (const k of kinds)
    for (let columns = 1; columns <= 2; columns++) {
      const step = k.h + GAP;
      const perColumn = Math.floor((height - 2 * MARGIN + GAP) / step);
      const bandW = columns * (k.w + GAP);
      const sw = fit(width - 2 * MARGIN - bandW, height - 2 * MARGIN, aspect);
      if (sw <= 0) continue;
      const sh = sw / aspect;
      const capacity = columns * perColumn;
      const screen: ShareBox = {
        x: (width - (sw + bandW)) / 2,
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
        for (let j = 0; j < n; j++) places.push(placeOf(k, x, y0 + j * step));
      });
      out.push({
        screen,
        places,
        capacity,
        // A list row is never preferred over a form or rectangle that fits.
        size: k.list ? 0 : k.h,
        look: k.look,
        bands: { top: 0, bottom: 0, start: 0, end: columns },
        rank: columns,
      });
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
  kinds: readonly Kind[],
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
        for (let j = 0; j < n; j++) places.push(placeOf(k, x0 + j * step, y));
      });
      out.push({
        screen,
        places,
        capacity,
        size: k.list ? 0 : k.h,
        look: k.look,
        bands: { top: 0, bottom: rows, start: 0, end: 0 },
        rank: 10 + rows,
      });
    }
  return out;
}

/** Every group view the same way; only the people's shape differs. */
function layoutsFor(
  view: ShareView,
  count: number,
  width: number,
  height: number,
  oy: number,
  aspect: number,
): Layout[] {
  const kinds = [
    ...(view === "kreis" || view === "hain" ? ROUND : SQUARE),
    LIST,
  ];
  return [
    ...stripLayouts(count, width, height, oy, aspect, kinds),
    ...belowLayouts(count, width, height, oy, aspect, kinds),
  ];
}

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
    layoutsFor(view, count, width, height, oy, aspect),
    count,
    most,
  );
  // No layout keeps the screen big enough (no such stage is known today):
  // the phone's plan, which always places somebody and counts the rest.
  if (chosen === null) return phonePlan(count, stage, oy, aspect);
  return {
    screen: chosen.screen,
    ...withMore(chosen.places, count),
    tight: false,
    look: chosen.look,
    size: chosen.size,
    bands: chosen.bands,
  };
}
