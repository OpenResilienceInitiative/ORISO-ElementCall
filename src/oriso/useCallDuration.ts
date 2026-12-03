/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { useEffect, useRef, useState } from "react";
import { type MatrixRTCSession } from "matrix-js-sdk/lib/matrixrtc";

import { conversationStartOf } from "./waitingAlone";

/** `m:ss` under an hour, `h:mm:ss` from then on, as in the design's "12:04". */
export function formatCallDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

/**
 * When the call began: the oldest membership in it, so both people see the
 * same duration — not the moment this window happened to join. `fallback`
 * when the session cannot say.
 */
export function callStartOf(
  memberships: readonly { createdTs(): number }[] | undefined,
  fallback: number,
): number {
  let start = fallback;
  for (const membership of memberships ?? []) {
    try {
      const ts = membership.createdTs();
      if (Number.isFinite(ts) && ts > 0 && ts < start) start = ts;
    } catch {
      // A membership without a timestamp says nothing about the start.
    }
  }
  return start;
}

/**
 * How long the call has been running, for the header (design 2b:
 * "verschlüsselt · 12:04"). Null while switched off, and then no timer runs.
 */
export function useCallDuration(
  rtcSession: Pick<MatrixRTCSession, "memberships"> | undefined,
  enabled: boolean,
  /**
   * Count the conversation, not the call (#210): from the moment the second
   * person joined. The caller shows it only once that happened; once begun
   * it keeps counting, also while one of the two is away for a moment.
   */
  conversation = false,
  /**
   * When the conversation began, as the call view kept it. The timer is
   * mounted only while it is shown: once the other person left, the
   * memberships no longer say when they came, and this does.
   */
  since: number | null = null,
): string | null {
  const [mountedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const began = useRef<number | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return (): void => clearInterval(timer);
  }, [enabled]);

  if (!enabled) return null;
  if (!conversation)
    return formatCallDuration(
      now - callStartOf(rtcSession?.memberships, mountedAt),
    );
  // Shown once the conversation began, so when the memberships cannot say
  // when that was, the moment this started counting stands in for it.
  const known = [since, conversationStartOf(rtcSession?.memberships)].filter(
    (ts): ts is number => ts !== null,
  );
  const start = known.length > 0 ? Math.min(...known) : mountedAt;
  if (began.current === null || start < began.current) began.current = start;
  return formatCallDuration(now - began.current);
}
