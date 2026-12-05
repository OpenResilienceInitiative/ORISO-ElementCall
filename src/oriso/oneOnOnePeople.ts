/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The two people of a 1:1, counted as PEOPLE (#2233, D7).
 *
 * Two people are a 1:1 whatever the conversation type, and they stay one
 * while one of them shares a screen: a shared screen is a picture, not a
 * third person. Upstream's one-on-one test counts media tiles instead —
 * exactly two, one local and one remote — so the moment somebody shared,
 * the share made a third tile and both sides got the group's view rail,
 * the atmosphere and the Felder or the Fokus (live test, 16 Nov).
 *
 * Takes the people only (user media, never screen shares). Returns the pair
 * when there are exactly two of them, one of them me; otherwise null.
 */
/** A person's media: mine or not, and whose account it is. */
interface Person {
  local: boolean;
  userId?: string;
}

/**
 * The people, not the devices: my own account on a second device (phone and
 * laptop) is still me, not the other person. Without my account known,
 * every device counts.
 */
function withoutMyOtherDevices<T extends Person>(people: readonly T[]): T[] {
  const me = people.find((p) => p.local);
  if (me?.userId === undefined) return [...people];
  return people.filter((p) => p.local || p.userId !== me.userId);
}

export function oneOnOnePeople<T extends Person>(
  all: readonly T[],
): { local: T; remote: T } | null {
  const people = withoutMyOtherDevices(all);
  if (people.length !== 2) return null;
  const local = people.find((p) => p.local);
  const remote = people.find((p) => !p.local);
  return local === undefined || remote === undefined ? null : { local, remote };
}

/**
 * How many PEOPLE are in the call, counted exactly as the 1:1 counts them:
 * my own second device is still me. The view plan (`stagePlan`) and the
 * stage must agree on this number — when the plan counted devices and the
 * stage counted people, me on laptop and phone with one other person gave
 * the group's view rail over a 1:1 stage, and no view on the rail changed
 * anything (live circle, 4 Dec 2026).
 */
export function peopleCount<T extends Person>(all: readonly T[]): number {
  return withoutMyOtherDevices(all).length;
}

/**
 * Whether I am the only person in the call, waiting for the other one (#210).
 *
 * People again, not tiles: my own shared screen does not keep me company.
 * Nobody at all (before my own media is there) is not "waiting alone" yet,
 * and my own second device is not the other person either.
 */
export function waitingAlone<T extends Person>(all: readonly T[]): boolean {
  const people = withoutMyOtherDevices(all);
  return people.length === 1 && people[0].local;
}
