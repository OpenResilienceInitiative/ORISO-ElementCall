/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/lib/logger";
import { createRoomWidgetClient } from "matrix-js-sdk";
import {
  MatrixCapabilities,
  type WidgetApi,
  WidgetApiToWidgetAction,
} from "matrix-widget-api";

import type { MatrixClient } from "matrix-js-sdk";
import type { IWidgetApiRequest } from "matrix-widget-api";
import { LazyEventEmitter } from "./LazyEventEmitter";
import { OrisoWidgetApi } from "./OrisoWidgetApi";
import { getUrlParams } from "./UrlParams";
import { Config } from "./config/Config";
import { clearStandaloneMatrixSession } from "./matrixSessionStorage";
import { buildOrisoWidgetCapabilities } from "./orisoWidgetCapabilities";

// Subset of the actions in element-web
export enum ElementWidgetActions {
  JoinCall = "io.element.join",
  HangupCall = "im.vector.hangup",
  Close = "io.element.close",
  TileLayout = "io.element.tile_layout",
  SpotlightLayout = "io.element.spotlight_layout",
  // This can be sent as from or to widget
  // fromWidget: updates the client about the current device mute state
  // toWidget: the client requests a specific device mute configuration
  //   The reply will always be the resulting configuration
  //   It is possible to sent an empty configuration to retrieve the current values or
  //   just one of the fields to update that particular value
  //   An undefined field means that EC will keep the mute state as is.
  //   -> this will allow the client to only get the current state
  //
  // The data of the widget action request and the response are:
  // {
  //   audio_enabled?: boolean,
  //   video_enabled?: boolean
  // }
  DeviceMute = "io.element.device_mute",
}

/** ORISO's own actions between the call and the host app around it. */
export enum OrisoWidgetActions {
  // toWidget: who knocks on this call's link, and its "Anklopfen" setting
  //   { waiting: number, knock: boolean | null } — null: no link to switch.
  //   The host sends it whenever either changes (#108). The call shows the
  //   count on ⋮; "Anklopfen" is switched in the host's share button only
  //   (#233), so `org.oriso.call.set_knock` is no longer sent.
  KnockState = "org.oriso.call.knock_state",
  // fromWidget: a window button in the call's header (`orisoHostChrome`).
  //   The window belongs to the host, so the call only asks:
  //   { command: "minimise" | "toggle_fullscreen" }, response {}.
  Window = "org.oriso.call.window",
  // toWidget: whether the host shows the call full screen, so the header's
  //   button can say which way it goes: { fullscreen: boolean }.
  WindowState = "org.oriso.call.window_state",
  // toWidget: whether this call may offer its link at all, when the host
  //   learns it during the call: { available: boolean }, response {}.
  //   `orisoInvite` is the start. The link itself is handed out by the
  //   host's share button only (#233; `org.oriso.call.invite_link` is no
  //   longer sent); the call only keeps that button's place free (#1662).
  InviteAvailable = "org.oriso.call.invite_available",
  // toWidget: who in this call is a counsellor, from the host's own records
  //   rather than the self-published identity: { userIds: string[] },
  //   response {}. Sent once the call is ready and again on every change.
  //   The only source of a "Beratung" label; see `shownRole`.
  Counsellors = "org.oriso.call.counsellors",
  // fromWidget: whether anybody in the call shows a picture, an unmuted
  //   camera (one's own included) or a shared screen: { video: boolean },
  //   response {}. Sent once the call view is up and again on every change;
  //   the host keeps an audio call's floating panel compact until it is
  //   true (ORISO-Frontend#2793).
  MediaState = "org.oriso.call.media_state",
  // toWidget: whether the host draws its share button over the call right
  //   now: { shown: boolean }, response {}. Sent once the call is ready and
  //   on every change. A host that never sends it draws the button top left
  //   as before, and the header keeps that corner free.
  HostShare = "org.oriso.call.host_share",
  // fromWidget: where the host's share button goes: { place: "header" |
  //   "corner" }, response {}. "header": right of the ⋮ in the compact
  //   header (12px from the top, see `.hostShareSlot`); "corner": the top
  //   left corner. Sent once the host said it draws one, and on every change.
  HostSharePlace = "org.oriso.call.host_share_place",
  // fromWidget: the call ended on an error page: { code, category }, the
  //   `ErrorCode` and `ErrorCategory` only, never the error's text (it can
  //   hold server names or raw LiveKit messages), response {}. Sent once per
  //   error shown. The host reports it to its error intake so operators see
  //   failed calls (ORISO-Frontend#2926). A host that does not know the
  //   action answers with an error, which changes nothing here.
  CallError = "org.oriso.call.error",
}

export interface JoinCallData {
  audioInput: string | null;
  videoInput: string | null;
}

export interface WidgetHelpers {
  api: WidgetApi;
  lazyActions: LazyEventEmitter;
  client: Promise<MatrixClient>;
}

/**
 * A point of access to the widget API, if the app is running as a widget. This
 * is declared and initialized on the top level because the widget messaging
 * needs to be set up ASAP on load to ensure it doesn't miss any requests.
 */
export const widget = ((): WidgetHelpers | null => {
  try {
    const { widgetId, parentUrl } = getUrlParams();

    if (widgetId && parentUrl) {
      // A widget never owns a Matrix login. Remove sessions left by older SPA
      // builds before any component or auth hook can observe them.
      clearStandaloneMatrixSession();
      const parentOrigin = new URL(parentUrl).origin;
      logger.info("Widget API is available");
      const api = new OrisoWidgetApi(widgetId, parentOrigin);

      // A widget owns no access token, so it cannot call the authenticated
      // media endpoints itself. MSC4039 lets us ask the *host* to fetch media
      // on our behalf and hand back the bytes over postMessage. This is the
      // only route to participant avatars once the homeserver enforces
      // authenticated media. Request it here, before `createRoomWidgetClient`
      // calls `api.start()` — after that the capability set is already
      // negotiated.
      api.requestCapability(MatrixCapabilities.MSC4039DownloadFile);

      // Set up the lazy action emitter, but only for select actions that we
      // intend for the app to handle
      const lazyActions = new LazyEventEmitter();
      [
        WidgetApiToWidgetAction.ThemeChange,
        ElementWidgetActions.JoinCall,
        ElementWidgetActions.HangupCall,
        ElementWidgetActions.TileLayout,
        ElementWidgetActions.SpotlightLayout,
        ElementWidgetActions.DeviceMute,
        OrisoWidgetActions.KnockState,
        OrisoWidgetActions.WindowState,
        OrisoWidgetActions.Counsellors,
        OrisoWidgetActions.InviteAvailable,
        OrisoWidgetActions.HostShare,
      ].forEach((action) => {
        api.on(`action:${action}`, (ev: CustomEvent<IWidgetApiRequest>) => {
          ev.preventDefault();
          lazyActions.emit(action, ev);
        });
      });

      // Now, initialize the matryoshka MatrixClient (so named because it routes
      // all requests through the host client via the widget API)
      // We need to do this now rather than later because it has capabilities to
      // request, and is responsible for starting the transport (should it be?)

      const {
        roomId,
        userId,
        deviceId,
        baseUrl,
        e2eEnabled,
        allowIceFallback,
        orisoDesign,
      } = getUrlParams();
      if (!roomId) throw new Error("Room ID must be supplied");
      if (!userId) throw new Error("User ID must be supplied");
      if (!deviceId) throw new Error("Device ID must be supplied");
      if (!baseUrl) throw new Error("Base URL must be supplied");

      const client = createRoomWidgetClient(
        api,
        buildOrisoWidgetCapabilities(userId, deviceId, orisoDesign),
        roomId,
        {
          baseUrl,
          userId,
          deviceId,
          timelineSupport: true,
          useE2eForGroupCall: e2eEnabled,
          fallbackICEServerAllowed: allowIceFallback,
        },
        // ContentLoaded event will be sent as soon as the theme is set (see useTheme.ts)
        false,
      );

      const clientPromise = async (): Promise<MatrixClient> => {
        // Wait for the config file to be ready (we load very early on so it might not
        // be otherwise)
        await Config.init();
        await client.startClient({ clientWellKnownPollPeriod: 60 * 10 });
        return client;
      };

      return { api, lazyActions, client: clientPromise() };
    } else {
      if (import.meta.env.MODE !== "test")
        logger.info("No widget API available");
      return null;
    }
  } catch (e) {
    logger.warn("Continuing without the widget API", e);
    return null;
  }
})();
