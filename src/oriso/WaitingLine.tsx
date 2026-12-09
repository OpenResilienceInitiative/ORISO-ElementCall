/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type FC, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CheckIcon,
  LinkIcon,
  MicOffSolidIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import classNames from "classnames";

import { SEAM_BARS } from "./einzelgespraech";
import { formatCallDuration } from "./useCallDuration";
import { type InviteLinkReply } from "./inviteLink";
import { InviteLinkBody, useInviteLink } from "./InviteLinkBody";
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
  /** "Link teilen", for whoever may hand out the call's link. */
  inviteRequest: (() => Promise<InviteLinkReply>) | null;
  /**
   * Where the line stands: under the 1:1's circle, or over the bottom of
   * my own picture on the video stage.
   */
  placement: "under" | "over";
}

const noRequest = async (): Promise<InviteLinkReply> =>
  Promise.resolve({ error: "unavailable" });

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
 * what they are waiting for, how long, and — for whoever may hand out the
 * call's link — a way to bring the other person in.
 */
export const WaitingLine: FC<Props> = ({
  speaking,
  muted,
  since,
  inviteRequest,
  placement,
}) => {
  const { t } = useTranslation();
  const waitingFor = useWaitingFor(since);
  const invite = useInviteLink(inviteRequest ?? noRequest);
  const copied = invite.state.kind === "link" && invite.state.copied;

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
        {inviteRequest !== null && (
          <button
            type="button"
            className={styles.invite}
            // A second tap closes the card again.
            onClick={
              invite.state.kind === "closed" || copied
                ? invite.start
                : invite.close
            }
            aria-expanded={invite.state.kind !== "closed" && !copied}
            data-testid="oriso-waiting-invite"
          >
            {copied ? (
              <CheckIcon aria-hidden width={18} height={18} />
            ) : (
              <LinkIcon aria-hidden width={18} height={18} />
            )}
            <span role={copied ? "status" : undefined}>
              {copied ? t("oriso.invite_copied") : t("oriso.invite_button")}
            </span>
          </button>
        )}
      </div>
      {/* Copied: the button says so, and that is all. Otherwise — still
          loading, an error, or the browser would not copy — the card, above
          the line: under it the bar and the guest button would cover it. */}
      {invite.state.kind !== "closed" && !copied && (
        <div className={classNames(styles.inviteBody, "cpd-theme-light")}>
          <InviteLinkBody state={invite.state} onCopy={invite.copyAgain} />
        </div>
      )}
    </div>
  );
};
