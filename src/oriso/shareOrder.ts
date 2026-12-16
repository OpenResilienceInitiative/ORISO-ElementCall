/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Who gets the places beside a shared screen, and who goes into "+N" (B11).
 *
 * Everybody keeps the place they have: re-sorting on every voice made the
 * people beside the screen swap places and move in and out of "+N" with each
 * breath (review on #252). The rules, in order:
 *
 *   1. Somebody who leaves frees their place; the best hidden person takes
 *      exactly that place (a raised hand, then a speaker, then whoever is
 *      next), so nobody else moves.
 *   2. Newcomers join at the end.
 *   3. A hidden raised hand, then a hidden speaker, takes the place of the
 *      shown person who matters least: quiet before speaking, speaking before
 *      a raised hand, and among equals whoever was active longest ago.
 *
 * The rules run again whenever the number of places changes (a phone turned
 * sideways), not only when somebody's activity does. Pure, so the order is
 * the same on every render and the tests pin it.
 */
export interface SharePerson {
  id: string;
  speaking: boolean;
  hand: boolean;
}

export interface ShareOrder {
  /** Everybody, by media id: the first `shown` have a place. */
  order: readonly string[];
  /** When each person was last active, in steps of `tick`. */
  last: Readonly<Record<string, number>>;
  /** Counts the changes of who is active. */
  tick: number;
  /** Who was active at the last step, to tell a change from a re-render. */
  active: string;
  /** How many places there were at the last step. */
  shown: number;
}

export const EMPTY_SHARE_ORDER: ShareOrder = {
  order: [],
  last: {},
  tick: 0,
  active: "",
  shown: 0,
};

/** How much a person needs a place: a raised hand, speaking, or neither. */
const rankOf = (p: SharePerson | undefined): number =>
  p === undefined ? 0 : p.hand ? 2 : p.speaking ? 1 : 0;

/**
 * The next order for `people` (in their own order) when the first `shown` of
 * them have a place.
 */
export function nextShareOrder(
  previous: ShareOrder,
  people: readonly SharePerson[],
  shown: number,
): ShareOrder {
  const rank = new Map(people.map((p) => [p.id, rankOf(p)]));
  const rankAt = (id: string | null | undefined): number =>
    id == null ? 0 : (rank.get(id) ?? 0);
  // Who is active and how, in a fixed order: the same people in another
  // order are no change.
  const active = people
    .filter((p) => rankOf(p) > 0)
    .map((p) => `${p.id}:${rankOf(p)}`)
    .sort()
    .join(",");
  const sameIds =
    people.length === previous.order.length &&
    previous.order.every((id) => rank.has(id));
  if (sameIds && active === previous.active && shown === previous.shown)
    return previous;

  const tick = active === previous.active ? previous.tick : previous.tick + 1;
  const last: Record<string, number> = {};
  for (const [id, at] of Object.entries(previous.last))
    if (rank.has(id)) last[id] = at;
  for (const p of people) if (rankOf(p) > 0) last[p.id] = tick;

  // 1 and 2: leavers leave a hole, newcomers join at the end.
  const known = new Set(previous.order);
  const slots: (string | null)[] = [
    ...previous.order.map((id) => (rank.has(id) ? id : null)),
    ...people.filter((p) => !known.has(p.id)).map((p) => p.id),
  ];
  const places = Math.min(shown, people.length);
  /** The best hidden person: highest rank, then first in the order. */
  const bestHidden = (): number => {
    let best = -1;
    for (let i = places; i < slots.length; i++) {
      const id = slots[i];
      if (id === null) continue;
      if (best === -1 || rankAt(id) > rankAt(slots[best])) best = i;
    }
    return best;
  };
  for (let i = 0; i < places && i < slots.length; i++) {
    if (slots[i] !== null) continue;
    const from = bestHidden();
    if (from === -1) break;
    slots[i] = slots[from];
    slots[from] = null;
  }
  const order = slots.filter((id): id is string => id !== null);

  // 3: hidden hands, then hidden speakers, take the least needed places.
  const hidden = order
    .slice(places)
    .filter((id) => rankAt(id) > 0)
    .sort((a, b) => rankAt(b) - rankAt(a));
  for (const id of hidden) {
    const need = rankAt(id);
    let victim = -1;
    for (let i = 0; i < places; i++) {
      const r = rankAt(order[i]);
      if (r >= need) continue;
      const v = victim === -1 ? Infinity : rankAt(order[victim]);
      // On a tie the later place goes: the top-left places stay put.
      if (
        victim === -1 ||
        r < v ||
        (r === v && (last[order[i]] ?? -1) <= (last[order[victim]] ?? -1))
      )
        victim = i;
    }
    if (victim === -1) continue;
    const at = order.indexOf(id);
    [order[victim], order[at]] = [order[at], order[victim]];
  }

  const unchanged =
    order.length === previous.order.length &&
    order.every((id, i) => id === previous.order[i]);
  return {
    order: unchanged ? previous.order : order,
    last,
    tick,
    active,
    shown,
  };
}
