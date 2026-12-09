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
 * breath (review on #252). Only somebody active (speaking or with a raised
 * hand) who has no place comes in, taking the place of whoever among those
 * shown was quiet longest. Pure, so the order is the same on every render
 * and the tests pin it.
 */
export interface ShareOrder {
  /** Everybody, by media id: the first `shown` have a place. */
  order: readonly string[];
  /** When each person was last active, in steps of `tick`. */
  last: Readonly<Record<string, number>>;
  /** Counts the changes of who is active. */
  tick: number;
  /** Who was active at the last step, to tell a change from a re-render. */
  active: string;
}

export const EMPTY_SHARE_ORDER: ShareOrder = {
  order: [],
  last: {},
  tick: 0,
  active: "",
};

/**
 * The next order for `people` (in their own order, `active` when speaking or
 * with a raised hand) when the first `shown` of them have a place.
 */
export function nextShareOrder(
  previous: ShareOrder,
  people: readonly { id: string; active: boolean }[],
  shown: number,
): ShareOrder {
  const present = new Set(people.map((p) => p.id));
  const known = new Set(previous.order);
  const order = [
    ...previous.order.filter((id) => present.has(id)),
    ...people.filter((p) => !known.has(p.id)).map((p) => p.id),
  ];
  const activeIds = people.filter((p) => p.active).map((p) => p.id);
  const active = activeIds.join(",");
  const sameIds =
    order.length === previous.order.length &&
    order.every((id, i) => id === previous.order[i]);
  if (sameIds && active === previous.active) return previous;

  const tick = active === previous.active ? previous.tick : previous.tick + 1;
  const last: Record<string, number> = {};
  for (const [id, at] of Object.entries(previous.last))
    if (present.has(id)) last[id] = at;
  for (const id of activeIds) last[id] = tick;

  const isActive = new Set(activeIds);
  for (const id of activeIds) {
    const at = order.indexOf(id);
    if (at < shown) continue;
    // The quiet place that has been quiet longest (never active first).
    let victim = -1;
    for (let i = 0; i < Math.min(shown, order.length); i++) {
      if (isActive.has(order[i])) continue;
      if (victim === -1 || (last[order[i]] ?? -1) < (last[order[victim]] ?? -1))
        victim = i;
    }
    if (victim === -1) break;
    [order[victim], order[at]] = [order[at], order[victim]];
  }
  return { order, last, tick, active };
}
