/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { useEffect, useState } from "react";
import { type CallMembership } from "matrix-js-sdk/lib/matrixrtc";
import {
  type MatrixRTCSession,
  MatrixRTCSessionEvent,
} from "matrix-js-sdk/lib/matrixrtc/MatrixRTCSession";

import { type KeyRotation, rotatesOnJoin, rotatesOnLeave } from "./keyRotation";

/** Longest the notice stays when no new key of ours is reported. */
export const KEY_EXCHANGE_TIMEOUT_MS = 10_000;

/**
 * True while our own new media key is on its way to the others: from the
 * membership change that calls for one until the key is in use.
 */
export function useKeyExchange(
  rtcSession: MatrixRTCSession,
  userId: string | null,
  deviceId: string | null,
  rotation: KeyRotation,
  joinLimit: number | null = null,
): boolean {
  const [exchanging, setExchanging] = useState(false);

  useEffect(() => {
    let keyIndex: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (): void => {
      clearTimeout(timer);
      setExchanging(false);
    };
    const isOwn = (m: { userId?: string; deviceId?: string }): boolean =>
      m.userId === userId && m.deviceId === deviceId;
    const others = (memberships: CallMembership[]): Set<string> =>
      new Set(
        memberships
          .filter((m) => !isOwn(m))
          .map((m) => `${m.userId}|${m.deviceId}|${m.createdTs()}`),
      );

    const onKey = (
      _key: Uint8Array<ArrayBuffer>,
      index: number,
      membership: { userId: string; deviceId: string },
    ): void => {
      if (!isOwn(membership) || index === keyIndex) return;
      keyIndex = index;
      done();
    };
    const onMemberships = (
      before: CallMembership[],
      after: CallMembership[],
    ): void => {
      // No key of ours yet: we are just joining, or the call is unencrypted.
      if (keyIndex === undefined) return;
      const old = others(before);
      const current = others(after);
      // Alone, there is nobody to send a key to.
      if (current.size === 0) return done();
      const joined = [...current].some((m) => !old.has(m));
      const left = [...old].some((m) => !current.has(m));
      if (
        (joined &&
          rotatesOnJoin(rotation) &&
          current.size + 1 < (joinLimit ?? Infinity)) ||
        (left && rotatesOnLeave(rotation))
      ) {
        clearTimeout(timer);
        setExchanging(true);
        timer = setTimeout(done, KEY_EXCHANGE_TIMEOUT_MS);
      }
    };

    rtcSession.on(MatrixRTCSessionEvent.EncryptionKeyChanged, onKey);
    rtcSession.on(MatrixRTCSessionEvent.MembershipsChanged, onMemberships);
    // Learn the key that is already in use.
    rtcSession.reemitEncryptionKeys();
    return (): void => {
      rtcSession.off(MatrixRTCSessionEvent.EncryptionKeyChanged, onKey);
      rtcSession.off(MatrixRTCSessionEvent.MembershipsChanged, onMemberships);
      done();
    };
  }, [rtcSession, userId, deviceId, rotation, joinLimit]);

  return exchanging;
}
