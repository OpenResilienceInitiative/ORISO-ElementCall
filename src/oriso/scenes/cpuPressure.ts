/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { BehaviorSubject } from "rxjs";

/**
 * Whether this device has told the call it is overloaded, so the backdrop
 * holds still (level 0 of `<oriso-scene>`).
 *
 * livekit-client raises `ParticipantEvent.LocalTrackCpuConstrained` once the
 * camera's encoder reports "cpu" as its quality limitation. There is no
 * matching "relaxed" event, so the stillness is kept for the rest of the
 * page's life: a backdrop that starts moving again would push the device
 * straight back into the overload.
 */
export const cpuConstrained$ = new BehaviorSubject<boolean>(false);

export function markCpuConstrained(): void {
  if (!cpuConstrained$.value) cpuConstrained$.next(true);
}
