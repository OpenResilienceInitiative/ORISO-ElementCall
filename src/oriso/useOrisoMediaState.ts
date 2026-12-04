/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { useEffect } from "react";
import { logger } from "matrix-js-sdk/lib/logger";

import { OrisoWidgetActions, widget } from "../widget";

/**
 * Tells the host whether anybody shows a picture (ORISO-Frontend#2793). The
 * host keeps an audio call's floating panel a compact strip and grows it once
 * a camera or a shared screen is on. Sent when the call view is up and on
 * every change; a host that does not know the action answers with an error,
 * which changes nothing here.
 */
export const useOrisoMediaState = (
  enabled: boolean,
  pictureShown: boolean,
): void => {
  useEffect(() => {
    if (!enabled || !widget) return;
    widget.api.transport
      .send(OrisoWidgetActions.MediaState, { video: pictureShown })
      .catch((e: unknown) =>
        logger.debug("[oriso] media_state not taken by the host", e),
      );
  }, [enabled, pictureShown]);
};
