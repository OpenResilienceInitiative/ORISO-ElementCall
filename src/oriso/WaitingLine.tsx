/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { MicOffSolidIcon } from "@vector-im/compound-design-tokens/assets/web/icons";

import { SEAM_BARS } from "./einzelgespraech";
import { formatCallDuration } from "./useCallDuration";
import "./glass.css";
import styles from "./WaitingLine.module.css";

interface Props {
  /** The person waiting is speaking: the bars move. */
  speaking: boolean;
  /**
   * Their microphone is off. Then the bars give way to a crossed-out
   * microphone: still bars look exactly like silence, and a counsellor
   * would only find out when the conversation starts (#210 review).
   */
  muted: boolean;
  /** Since when they are waiting, ms since the epoch; null: not said. */
  since: number | null;
  /**
   * Where the line stands: under the 1:1's circle, or over the bottom of
   * my own picture on the video stage.
   */
  placement: "under" | "over";
}

/** How long somebody has been waiting, ticking once a second. */
function useWaitingFor(since: number | null): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return (): void => clearInterval(timer);
  }, [since]);
  return since === null ? null : formatCallDuration(now - since);
}

/**
 * The line of the person waiting alone (#210): the seam's microphone with
 * what they are waiting for and how long. The call's link is not offered
 * here: it has one place, the host's share button over the call (#233).
 */
export const WaitingLine: FC<Props> = ({
  speaking,
  muted,
  since,
  placement,
}) => {
  const { t } = useTranslation();
  const waitingFor = useWaitingFor(since);

  return (
    <div
      className={styles.waiting}
      data-placement={placement}
      data-active={speaking && !muted}
      data-muted={muted || undefined}
      data-testid="oriso-waiting"
    >
      <div className={styles.line}>
        {muted ? (
          <span className={styles.muted} data-testid="oriso-waiting-muted">
            <MicOffSolidIcon aria-hidden width={20} height={20} />
            <span className={styles.visuallyHidden}>
              {t("oriso.waiting_muted")}
            </span>
          </span>
        ) : (
          <span className={styles.bars} aria-hidden="true">
            {SEAM_BARS.map((bar, i) => (
              <span
                key={i}
                className={styles.bar}
                data-bar
                style={{
                  blockSize: Math.round(bar.width / 2),
                  animationDuration: `${bar.duration}s`,
                  animationDelay: `${bar.delay}s`,
                }}
              />
            ))}
          </span>
        )}
        <span className={styles.text}>
          {/* Only the sentence is a status: the seconds ticking beside it
              would be read out once a second. */}
          <span role="status">{t("oriso.waiting_alone")}</span>
          {waitingFor !== null && (
            <span
              className={styles.since}
              data-testid="oriso-waiting-since"
              role="timer"
              aria-label={t("oriso.waiting_since", { duration: waitingFor })}
            >
              <span aria-hidden="true">
                {t("oriso.waiting_since", { duration: waitingFor })}
              </span>
            </span>
          )}
        </span>
      </div>
    </div>
  );
};
