/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Room as MatrixRoom } from "matrix-js-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import { combineLatest, map, of } from "rxjs";

import { useBehavior } from "../../useBehavior";
import { type CallViewModel } from "../../state/CallViewModel/CallViewModel";
import { ScreenShareViewModel } from "../../state/MediaViewModel";
import { PointerChannel, type PointersByShare } from "./PointerChannel";
import { type PointerContextValue } from "./SharePointerLayer";
import { usePointerPressure } from "./pointerPressure";

/**
 * At most this many pointers at once, so a shared screen stays readable
 * (Frank, 8 Dec 2026, #234). Who comes next sees the switch greyed out
 * until somebody stops.
 */
export const MAX_POINTERS = 3;

/**
 * Whether I cannot start pointing: the cap is per screen (`MAX_POINTERS` on
 * each), so only when EVERY screen somebody else shares already carries
 * `max` pointers. With two sharers and three people on one of them, the
 * other screen is still free (#240 review: the count was summed over all).
 */
export function pointerFull(
  pointers: PointersByShare,
  shares: readonly string[],
  max: number,
): boolean {
  return (
    shares.length > 0 &&
    shares.every((s) => (pointers.get(s)?.length ?? 0) >= max)
  );
}

export interface SharePointer {
  /** For `PointerContext`; null until the channel exists. */
  context: PointerContextValue | null;
  /** For the switch in "Interagieren im Call"; null hides it. */
  pointing: boolean | null;
  /**
   * Every screen somebody else shares already has `MAX_POINTERS` pointers on
   * it: I cannot start until one stops (`pointerFull`).
   */
  full: boolean;
  onPointingChange: ((pointing: boolean) => void) | null;
}

/**
 * The laser pointer for one call: its channel, the rooms it uses, and the
 * switch in "Interagieren im Call" (the hand's menu, #234), which is only
 * offered while somebody ELSE shares a screen — the person sharing does not
 * point (Frank, 8 Dec 2026) — and only in an end-to-end encrypted call. The switch turns itself off when the
 * share ends, so the next share does not start with my mouse on air.
 */
export function useSharePointer(
  vm: CallViewModel,
  encrypted: boolean,
  matrixRoom: MatrixRoom,
): SharePointer {
  const [channel, setChannel] = useState<PointerChannel | null>(null);
  useEffect(() => {
    const ch = new PointerChannel({ encrypted });
    setChannel(ch);
    return (): void => {
      ch.destroy();
      setChannel(null);
    };
  }, [encrypted]);

  const rooms = useBehavior(vm.pointerRooms$);
  // Calm pointers (#234): only who has the floor carries a name and a ring.
  const speakerUserId = useBehavior(vm.orisoSpeaker$)?.userId ?? null;
  const constrained = usePointerPressure();
  useEffect(() => {
    channel?.setRooms(rooms.publish, rooms.listen);
  }, [channel, rooms]);

  const spotlight = useBehavior(vm.spotlight$);
  const remoteShares = useMemo(
    () =>
      spotlight.filter(
        (m): m is ScreenShareViewModel =>
          m instanceof ScreenShareViewModel && !m.local,
      ),
    [spotlight],
  );
  const othersShare = remoteShares.length > 0;
  // The LiveKit identity of each screen somebody else shares: the key the
  // channel files pointers under (`SharePointerLayer`'s `share`).
  const [shareIds, setShareIds] = useState<readonly string[]>([]);
  useEffect(() => {
    const ids$ =
      remoteShares.length === 0
        ? of<string[]>([])
        : combineLatest(remoteShares.map((s) => s.video$)).pipe(
            map((videos) =>
              videos.flatMap((v) => (v ? [v.participant.identity] : [])),
            ),
          );
    const sub = ids$.subscribe(setShareIds);
    return (): void => sub.unsubscribe();
  }, [remoteShares]);
  // Whether every such screen is full: a render only when that flips.
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (channel === null) return;
    const sub = channel.pointers$.subscribe((m) =>
      setFull(pointerFull(m, shareIds, MAX_POINTERS)),
    );
    return (): void => sub.unsubscribe();
  }, [channel, shareIds]);
  const [pointing, setPointing] = useState(false);
  useEffect(() => {
    if (!othersShare) setPointing(false);
  }, [othersShare]);

  const displayNameOf = useCallback(
    (userId: string): string =>
      matrixRoom.getMember(userId)?.rawDisplayName ?? userId,
    [matrixRoom],
  );
  const ownUserId = matrixRoom.client.getUserId();
  const context = useMemo(
    () =>
      channel === null
        ? null
        : {
            channel,
            pointing: pointing && othersShare,
            displayNameOf,
            ownUserId,
            speakerUserId,
            maxPointers: MAX_POINTERS,
            constrained,
          },
    [
      channel,
      pointing,
      othersShare,
      displayNameOf,
      ownUserId,
      speakerUserId,
      constrained,
    ],
  );

  const offered = channel?.available === true && othersShare;
  return {
    context,
    pointing: offered ? pointing : null,
    full: !pointing && full,
    onPointingChange: offered ? setPointing : null,
  };
}
