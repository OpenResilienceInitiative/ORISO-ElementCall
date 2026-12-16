/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { useEffect, useState } from "react";
import { type IWidgetApiRequest } from "matrix-widget-api";

import { OrisoWidgetActions, widget } from "../widget";
import { type KnockState, parseKnockState } from "./knockState";

const NO_LINK: KnockState = { waiting: 0, knock: null };
// The host only sends on change, and leaving to the lobby unmounts the call
// view: keep its last state for the next mount.
let lastFromHost: KnockState = NO_LINK;

/** Tests only: start without a state from the host. */
export const forgetKnockState = (): void => {
  lastFromHost = NO_LINK;
};

/**
 * Knocking in the call (#108). The link and its queue belong to the host:
 * the call shows how many people wait, as a badge on ⋮. "Anklopfen" is
 * switched in the host's share button only (#233).
 */
export const useOrisoKnock = (): {
  waiting: number;
} => {
  const [state, setState] = useState<KnockState>(lastFromHost);

  useEffect(() => {
    if (!widget) return;
    const onKnockState = (ev: CustomEvent<IWidgetApiRequest>): void => {
      ev.preventDefault();
      const next = parseKnockState(ev.detail.data);
      if (next) {
        lastFromHost = next;
        setState(next);
      }
      widget!.api.transport.reply(ev.detail, {});
    };
    widget.lazyActions.on(OrisoWidgetActions.KnockState, onKnockState);
    return (): void => {
      widget!.lazyActions.off(OrisoWidgetActions.KnockState, onKnockState);
    };
  }, []);

  return { waiting: state.waiting };
};
