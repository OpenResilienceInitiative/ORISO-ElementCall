/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { createContext, use } from "react";

import { type InviteLinkReply } from "./inviteLink";

/**
 * What the stage of the person waiting alone (#210) needs from the call
 * view, which the layout layer cannot know by itself.
 */
export interface OrisoWaiting {
  /**
   * My own camera is on in a video call: the classic video stage, my picture
   * over the whole stage, rather than the 1:1's circle. With the camera off
   * the circle comes back, with my animal large.
   */
  video: boolean;
  /** Since when I am waiting, in ms since the epoch. Null: not waiting. */
  since: number | null;
  /** "Link teilen" for whoever may hand out the call's link; else null. */
  inviteRequest: (() => Promise<InviteLinkReply>) | null;
}

export const OrisoWaitingContext = createContext<OrisoWaiting>({
  video: false,
  since: null,
  inviteRequest: null,
});

export function useOrisoWaiting(): OrisoWaiting {
  return use(OrisoWaitingContext);
}

/**
 * When the conversation began: the moment the SECOND person joined, so the
 * header counts the conversation, not the wait before it (#210). People,
 * not devices: one person's second device does not start it.
 *
 * Read from the memberships, so both people see the same duration. Null
 * while fewer than two people are in the call.
 */
export function conversationStartOf(
  memberships: readonly { userId?: string; createdTs(): number }[] | undefined,
): number | null {
  const firstByPerson = new Map<string, number>();
  for (const [i, membership] of (memberships ?? []).entries()) {
    let ts: number;
    try {
      ts = membership.createdTs();
    } catch {
      continue;
    }
    if (!Number.isFinite(ts) || ts <= 0) continue;
    const who = membership.userId ?? `#${i}`;
    const known = firstByPerson.get(who);
    if (known === undefined || ts < known) firstByPerson.set(who, ts);
  }
  if (firstByPerson.size < 2) return null;
  return [...firstByPerson.values()].sort((a, b) => a - b)[1];
}
