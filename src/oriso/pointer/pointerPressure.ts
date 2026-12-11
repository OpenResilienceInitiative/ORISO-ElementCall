/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { useEffect, useState } from "react";

import { useBehavior } from "../../useBehavior";
import { cpuConstrained$ } from "../../state/cpuPressure";

/** The Compute Pressure API (Chromium 125+), as far as it is used here. */
interface PressureRecordLike {
  state: "nominal" | "fair" | "serious" | "critical";
}
interface PressureObserverLike {
  observe(source: "cpu", options?: { sampleInterval?: number }): Promise<void>;
  disconnect(): void;
}
type PressureObserverClass = new (
  callback: (records: PressureRecordLike[]) => void,
) => PressureObserverLike;

/** How often the browser may report the CPU's state. */
const SAMPLE_MS = 2000;

/**
 * Whether this device is short of CPU, so the laser pointers draw less: only
 * the speaker's pointer, without easing (#234).
 *
 * Two signals, either is enough. The camera encoder starving
 * (`cpuConstrained$`, shared with the backdrop) and, where the browser has
 * it, the Compute Pressure API saying "serious" or "critical" — that one also
 * sees a device that only decodes, which is what watching a shared screen is.
 * Without either, nothing changes.
 *
 * Known limit (#240 review): livekit-client reports the encoder starving but
 * never that it recovered, so once the encoder signal is on, the pointers
 * stay calm for the rest of the call. Only the Compute Pressure path
 * recovers when the pressure ends. A timer guessing the recovery would
 * switch the pointers back on into the same overload; and the signal is
 * shared line for line with #229, so it is not changed here.
 */
export function usePointerPressure(): boolean {
  const encoder = useBehavior(cpuConstrained$);
  const [pressure, setPressure] = useState(false);
  useEffect(() => {
    const Observer = (
      globalThis as { PressureObserver?: PressureObserverClass }
    ).PressureObserver;
    if (Observer === undefined) return;
    const observer = new Observer((records) => {
      const last = records.at(-1);
      if (last !== undefined)
        setPressure(last.state === "serious" || last.state === "critical");
    });
    // Refused (permissions policy, no CPU source): then there is no signal.
    observer.observe("cpu", { sampleInterval: SAMPLE_MS }).catch(() => {});
    return (): void => observer.disconnect();
  }, []);
  return encoder || pressure;
}
