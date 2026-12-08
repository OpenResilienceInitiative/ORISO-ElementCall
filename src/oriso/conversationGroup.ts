/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Rect } from "./layout";

/**
 * Who is in the conversation, and how much of it each of them has.
 *
 * The Felder used to know two sizes: the person with the floor got 2.6
 * times a listener's share, everybody else was a listener. The product
 * owner's verdict (B15, 8 Dec 2026): that is "I speak, you keep quiet", and
 * it zooms in and out hard. In a room of twelve, three or four do most of
 * the talking; the others should see those three or four as the main
 * picture, sized by how much they are saying, with the newest long
 * contribution growing and the one who spoke third shrinking a little — a
 * speaking wall that follows the discussion, not the microphone.
 *
 * So every person has a share of the conversation: milliseconds of speech,
 * fading with a half-life. Who has enough share is in the group; the group
 * gets a zone of the stage that grows with its size; inside it each member's
 * field follows their share. Listeners keep equal fields beside it, in the
 * order they had.
 *
 * Pure, like the rest of the engine: a step function over time, and a
 * geometry function over the result.
 */

export interface GroupParams {
  /** How fast a share fades: after this long it is half what it was. */
  halfLifeMs: number;
  /** Share needed to join the group, in ms of recent speech. */
  joinMs: number;
  /** Below this share a member leaves again (lower than `joinMs`). */
  leaveMs: number;
  /** The most people the group holds; the smallest share gives way. */
  maxMembers: number;
  /** The group's zone, as a share of the stage, for one member. */
  zoneOne: number;
  /** Added to the zone for every further member. */
  zoneStep: number;
  /** The zone's largest share of the stage. */
  zoneMax: number;
  /**
   * The smallest field a member gets inside the zone, as a share of an
   * even split. A member who has gone quiet still has a field there.
   */
  memberFloor: number;
  /**
   * How much a member's weight has to move, relative to the one drawn,
   * before the fields are re-arranged. Shares drift every second; the
   * stage should not.
   */
  minChange: number;
}

export const GROUP_DEFAULTS: GroupParams = {
  halfLifeMs: 20_000,
  joinMs: 1400,
  leaveMs: 500,
  maxMembers: 4,
  zoneOne: 0.45,
  zoneStep: 0.08,
  zoneMax: 0.72,
  memberFloor: 0.7,
  minChange: 0.3,
};

export interface GroupState {
  /** Each person's share of the conversation, in ms, as of `at`. */
  share: ReadonlyMap<string, number>;
  /** Whether each person was speaking at `at`. */
  speaking: ReadonlyMap<string, boolean>;
  /** The group, in the order its members joined. */
  members: readonly string[];
  at: number;
}

export const INITIAL_GROUP: GroupState = {
  share: new Map(),
  speaking: new Map(),
  members: [],
  at: 0,
};

/**
 * The conversation at `now`, given who speaks from now on.
 *
 * Speech since the last step counts for whoever was speaking then; every
 * share fades by the half-life. A person who has said enough joins at the
 * end of the group, so members keep their places; one whose share has faded
 * leaves; and a group over `maxMembers` lets go of its smallest share.
 */
export function stepGroup(
  state: GroupState,
  now: number,
  speaking: ReadonlyMap<string, boolean>,
  params: GroupParams = GROUP_DEFAULTS,
): GroupState {
  const dt = Math.max(0, now - state.at);
  const fade = Math.pow(0.5, dt / params.halfLifeMs);
  // Speech during dt, faded on average over it (exact for a constant run).
  const gained = dt === 0 ? 0 : ((1 - fade) * params.halfLifeMs) / Math.LN2;
  const share = new Map<string, number>();
  for (const id of speaking.keys()) {
    const before = state.share.get(id) ?? 0;
    share.set(id, before * fade + (state.speaking.get(id) ? gained : 0));
  }
  let members = state.members.filter(
    (id) => speaking.has(id) && (share.get(id) ?? 0) >= params.leaveMs,
  );
  for (const [id, s] of share)
    if (!members.includes(id) && s >= params.joinMs) members = [...members, id];
  while (members.length > params.maxMembers) {
    const smallest = members.reduce((a, b) =>
      (share.get(b) ?? 0) < (share.get(a) ?? 0) ? b : a,
    );
    members = members.filter((id) => id !== smallest);
  }
  return { share, speaking: new Map(speaking), members, at: now };
}

/** The zone the group takes, as a share of the stage. */
export function zoneShare(members: number, params: GroupParams): number {
  if (members === 0) return 0;
  return Math.min(
    params.zoneMax,
    params.zoneOne + params.zoneStep * (members - 1),
  );
}

/**
 * Each member's weight inside the zone: their share of the group's share,
 * never below `memberFloor` of an even split. Rounded to a tenth, so that a
 * share drifting by a few percent does not move anything.
 */
export function memberWeights(
  state: GroupState,
  params: GroupParams,
): Map<string, number> {
  const total = state.members.reduce(
    (t, id) => t + (state.share.get(id) ?? 0),
    0,
  );
  const n = state.members.length;
  return new Map(
    state.members.map((id) => {
      const even = 1 / n;
      const raw = total > 0 ? (state.share.get(id) ?? 0) / total : even;
      return [
        id,
        Math.round(Math.max(params.memberFloor * even, raw) * n * 10) / 10,
      ];
    }),
  );
}

/**
 * The weights to draw: the new ones when the group changed or somebody's
 * weight moved by `minChange` or more, otherwise the ones already drawn.
 */
export function settleWeights(
  drawn: ReadonlyMap<string, number> | undefined,
  next: ReadonlyMap<string, number>,
  params: GroupParams,
): ReadonlyMap<string, number> {
  if (
    drawn === undefined ||
    drawn.size !== next.size ||
    [...next.keys()].some((id, i) => [...drawn.keys()][i] !== id)
  )
    return next;
  for (const [id, w] of next)
    if (Math.abs(w / (drawn.get(id) ?? w) - 1) >= params.minChange) return next;
  return drawn;
}

/**
 * Fields in rows, in the order given.
 *
 * Every row count is tried and the one whose least square field is the
 * most square wins; each row is as tall as its weight, each field in it as
 * wide as its own, and rows differ by one field at most.
 * `splitCells` halves the list and alternates the axis, which cut a group
 * of three with unequal weights into a square and two strips too thin for
 * a face — fine for the old two sizes, wrong for shares.
 */
export function arrangeRows(
  ids: readonly string[],
  rect: Rect,
  weight: (id: string) => number,
): GroupCell[] {
  const n = ids.length;
  if (n === 0) return [];
  let best: GroupCell[] = [];
  let bestScore = Number.POSITIVE_INFINITY;
  for (let rows = 1; rows <= n; rows++) {
    const cells = inRows(ids, rect, weight, rows);
    // The worst field decides: how far from square, either way.
    const score = Math.max(
      ...cells.map((c) =>
        Math.abs(Math.log(Math.max(1, c.w) / Math.max(1, c.h))),
      ),
    );
    if (score < bestScore - 1e-9) {
      best = cells;
      bestScore = score;
    }
  }
  return best;
}

/** `ids` in `rows` rows, in order, the longer rows first. */
function inRows(
  ids: readonly string[],
  rect: Rect,
  weight: (id: string) => number,
  rows: number,
): GroupCell[] {
  const n = ids.length;
  const base = Math.floor(n / rows);
  const extra = n % rows;
  const lines: (readonly string[])[] = [];
  for (let r = 0, i = 0; r < rows; r++) {
    const k = base + (r < extra ? 1 : 0);
    lines.push(ids.slice(i, i + k));
    i += k;
  }
  const sum = (line: readonly string[]): number =>
    line.reduce((t, id) => t + weight(id), 0);
  const total = lines.reduce((t, line) => t + sum(line), 0);
  const cells: GroupCell[] = [];
  let y = rect.y;
  lines.forEach((line, r) => {
    const h =
      r === lines.length - 1
        ? rect.y + rect.h - y
        : Math.round((rect.h * sum(line)) / total);
    let x = rect.x;
    line.forEach((id, c) => {
      const w =
        c === line.length - 1
          ? rect.x + rect.w - x
          : Math.round((rect.w * weight(id)) / sum(line));
      cells.push({ id, x, y, w, h });
      x += w;
    });
    y += h;
  });
  return cells;
}

/** One field: whose, and where. */
export interface GroupCell extends Rect {
  id: string;
}

/**
 * Where everybody's field goes: the group's zone on the side of the stage's
 * longer axis that comes first (left on a wide stage, top on a tall one),
 * the listeners in the rest, in the order of `everybody`.
 */
export function groupFields(
  everybody: readonly string[],
  members: readonly string[],
  weights: ReadonlyMap<string, number>,
  rect: Rect,
  params: GroupParams,
): GroupCell[] {
  const listeners = everybody.filter((id) => !members.includes(id));
  const cellsFor = arrangeRows;
  if (members.length === 0 || listeners.length === 0)
    return cellsFor(
      members.length === 0 ? everybody : members,
      rect,
      (id) => weights.get(id) ?? 1,
    );
  const f = zoneShare(members.length, params);
  const wide = rect.w >= rect.h;
  const zone: Rect = wide
    ? { ...rect, w: Math.round(rect.w * f) }
    : { ...rect, h: Math.round(rect.h * f) };
  const rest: Rect = wide
    ? { ...rect, x: rect.x + zone.w, w: rect.w - zone.w }
    : { ...rect, y: rect.y + zone.h, h: rect.h - zone.h };
  return [
    ...cellsFor(members, zone, (id) => weights.get(id) ?? 1),
    ...cellsFor(listeners, rest, () => 1),
  ];
}
