/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * When the participants of a call create new media keys (ADR 0003). The
 * platform admin chooses it; ORISO-Frontend passes it as `orisoKeyRotation`.
 */
export const KEY_ROTATIONS = [
  "JOIN_AND_LEAVE",
  "JOIN",
  "LEAVE",
  "NEVER",
] as const;

export type KeyRotation = (typeof KEY_ROTATIONS)[number];

/** Without a choice by the platform: ADR 0002, only a leave changes the key. */
export const DEFAULT_KEY_ROTATION: KeyRotation = "LEAVE";

export function rotatesOnJoin(rotation: KeyRotation): boolean {
  return rotation === "JOIN_AND_LEAVE" || rotation === "JOIN";
}

export function rotatesOnLeave(rotation: KeyRotation): boolean {
  return rotation === "JOIN_AND_LEAVE" || rotation === "LEAVE";
}

export interface KeyRotationJoinOptions {
  keyRotationGracePeriodMs: number;
  keyRotationParticipantLimit?: number;
  rotateKeyOnLeave?: boolean;
  keyRotationJoinParticipantLimit?: number;
}

/** The matrix-js-sdk join options that make its key manager do `rotation`. */
export function keyRotationJoinOptions(
  rotation: KeyRotation,
  joinLimit: number | null = null,
): KeyRotationJoinOptions {
  // The SDK keeps a key on a join while it is younger than this: 0 changes it
  // on every join, infinity on none.
  const keyRotationGracePeriodMs = rotatesOnJoin(rotation)
    ? 0
    : Number.POSITIVE_INFINITY;
  // ORISO patch to matrix-js-sdk: large calls keep the key on a join.
  const limit =
    rotatesOnJoin(rotation) && joinLimit !== null
      ? { keyRotationJoinParticipantLimit: joinLimit }
      : {};
  if (rotatesOnLeave(rotation)) return { keyRotationGracePeriodMs, ...limit };
  if (rotation === "NEVER") {
    // At or above this many participants the SDK never makes a new key.
    return { keyRotationGracePeriodMs, keyRotationParticipantLimit: 1 };
  }
  // ORISO patch to matrix-js-sdk.
  return { keyRotationGracePeriodMs, rotateKeyOnLeave: false, ...limit };
}
