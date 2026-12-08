/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC } from "react";
import { useTranslation } from "react-i18next";
import { type MatrixRTCSession } from "matrix-js-sdk/lib/matrixrtc";

import { useCallDuration } from "./useCallDuration";

/**
 * The header's "12:04" (design 2b), ticking by itself.
 *
 * The timer used to live in the call view, so once a second the WHOLE call
 * re-rendered — header, bar, stage, every tile — to change four digits. On a
 * phone that was a steady cost for the whole conversation (#208).
 */
export const CallDuration: FC<{
  rtcSession: Pick<MatrixRTCSession, "memberships">;
  /** From the second person on (#210); shown only once they came. */
  conversation?: boolean;
  /** When the conversation began, kept by the call view (#210). */
  since?: number | null;
}> = ({ rtcSession, conversation = false, since = null }) => {
  const { t } = useTranslation();
  const duration = useCallDuration(rtcSession, true, conversation, since);
  return (
    <span
      role="timer"
      aria-label={t("oriso.call_duration", { duration })}
      data-testid="oriso-call-duration"
    >
      {duration}
    </span>
  );
};
