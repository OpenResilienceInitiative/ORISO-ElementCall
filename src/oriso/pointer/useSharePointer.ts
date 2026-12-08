/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type Room as MatrixRoom } from "matrix-js-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useBehavior } from "../../useBehavior";
import { type CallViewModel } from "../../state/CallViewModel/CallViewModel";
import { ScreenShareViewModel } from "../../state/MediaViewModel";
import { PointerChannel } from "./PointerChannel";
import { type PointerContextValue } from "./SharePointerLayer";
import { usePointerPressure } from "./pointerPressure";

/**
 * At most this many pointers at once, so a shared screen stays readable
 * (Frank, 8 Dec 2026, #234). Who comes next sees the switch greyed out
 * until somebody stops.
 */
export const MAX_POINTERS = 3;

export interface SharePointer {
  /** For `PointerContext`; null until the channel exists. */
  context: PointerContextValue | null;
  /** For the switch in "Interagieren im Call"; null hides it. */
  pointing: boolean | null;
  /** `MAX_POINTERS` others point already: I cannot start until one stops. */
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
  // How many others point: a render only when the count changes.
  const [othersPointing, setOthersPointing] = useState(0);
  useEffect(() => {
    if (channel === null) return;
    const sub = channel.pointers$.subscribe((m) => {
      let n = 0;
      for (const list of m.values()) n += list.length;
      setOthersPointing(n);
    });
    return (): void => sub.unsubscribe();
  }, [channel]);
  useEffect(() => {
    channel?.setRooms(rooms.publish, rooms.listen);
  }, [channel, rooms]);

  const spotlight = useBehavior(vm.spotlight$);
  const othersShare = spotlight.some(
    (m) => m instanceof ScreenShareViewModel && !m.local,
  );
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
    full: !pointing && othersPointing >= MAX_POINTERS,
    onPointingChange: offered ? setPointing : null,
  };
}
