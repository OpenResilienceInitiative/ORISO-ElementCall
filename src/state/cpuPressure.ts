/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { BehaviorSubject } from "rxjs";

import { type Behavior } from "./Behavior";

const constrained$ = new BehaviorSubject<boolean>(false);

/**
 * Whether this device has told the current call it is overloaded, so the
 * backdrop holds still (level 0 of `<oriso-scene>`).
 *
 * livekit-client raises `ParticipantEvent.LocalTrackCpuConstrained` once the
 * camera's encoder reports "cpu" as its quality limitation. There is no
 * matching "relaxed" event, so the stillness is kept until the call's
 * publisher ends: a backdrop that starts moving again would push the device
 * straight back into the overload. The next call starts unconstrained.
 */
export const cpuConstrained$: Behavior<boolean> = constrained$;

export function markCpuConstrained(): void {
  if (!constrained$.value) constrained$.next(true);
}

export function clearCpuConstrained(): void {
  if (constrained$.value) constrained$.next(false);
}
