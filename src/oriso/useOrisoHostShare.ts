/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { useEffect, useState } from "react";
import { type IWidgetApiRequest } from "matrix-widget-api";
import { logger } from "matrix-js-sdk/lib/logger";

import { OrisoWidgetActions, widget } from "../widget";

/** Where the host draws its share button over the call. */
export type HostSharePlace = "header" | "corner";

// The host only sends on change, and leaving to the lobby unmounts the call
// view: keep its last answer for the next mount. null: it has not spoken.
let lastShown: boolean | null = null;

/** Tests only: start without a word from the host. */
export const forgetHostShare = (): void => {
  lastShown = null;
};

/**
 * Whether the host draws its share button over the call
 * (`org.oriso.call.host_share`). Null while the host has not said: an older
 * host that draws it top left whenever the call offers its link.
 */
export const useOrisoHostShare = (): boolean | null => {
  const [shown, setShown] = useState(lastShown);

  useEffect(() => {
    if (!widget) return;
    const onHostShare = (ev: CustomEvent<IWidgetApiRequest>): void => {
      ev.preventDefault();
      const data = ev.detail.data as { shown?: unknown } | undefined;
      if (typeof data?.shown === "boolean") {
        lastShown = data.shown;
        setShown(data.shown);
      }
      widget!.api.transport.reply(ev.detail, {});
    };
    widget.lazyActions.on(OrisoWidgetActions.HostShare, onHostShare);
    return (): void => {
      widget!.lazyActions.off(OrisoWidgetActions.HostShare, onHostShare);
    };
  }, []);

  return shown;
};

/**
 * Tells the host where its share button goes
 * (`org.oriso.call.host_share_place`), once it said it draws one: right of
 * the ⋮ in a compact header, else the top left corner. The host measures
 * nothing itself, so its button and the header's free place always agree.
 */
export const useOrisoHostSharePlace = (
  enabled: boolean,
  place: HostSharePlace,
): void => {
  useEffect(() => {
    if (!enabled || !widget) return;
    widget.api.transport
      .send(OrisoWidgetActions.HostSharePlace, { place })
      .catch((e: unknown) =>
        logger.debug("[oriso] host_share_place not taken by the host", e),
      );
  }, [enabled, place]);
};
