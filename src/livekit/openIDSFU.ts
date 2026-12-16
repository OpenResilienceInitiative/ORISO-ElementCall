/*
Copyright 2023, 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type IOpenIDToken, type MatrixClient } from "matrix-js-sdk";
import { logger } from "matrix-js-sdk/lib/logger";

import {
  CallStartRequiresCounsellorError,
  FailToGetOpenIdToken,
  LiveKitAuthDeniedError,
  LiveKitJwtServiceUnavailableError,
} from "../utils/errors";
import { doNetworkOperationWithRetry } from "../utils/matrix";

export interface SFUConfig {
  url: string;
  jwt: string;
}

// The bits we need from MatrixClient
export type OpenIDClientParts = Pick<
  MatrixClient,
  "getOpenIdToken" | "getDeviceId"
>;
export interface SFUConfigOptions {
  /**
   * Called when the gateway refused the join because no counsellor is in the
   * call yet. Resolves when it is worth asking again, at the latest after
   * `maxWaitMs`. Defaults to simply waiting `maxWaitMs`.
   */
  waitForCounsellor?: (maxWaitMs: number) => Promise<void>;
}

/**
 * How long a token request may be shared. One join asks twice for the same
 * token: once to check the transport before the membership is sent
 * (`LocalTransport`), once to connect (`Connection`). The second caller now
 * shares the first one's request instead of making its own (ORISO-ElementCall
 * #188). Short, so a later rejoin always gets a freshly issued token.
 *
 * Upstream fixed the same double request differently (`24b6a632`, "Let the
 * publishing Connection authenticate itself", v0.28.1): it drops the check
 * and sends the membership before the gateway has said yes. ORISO's gateway
 * refuses advice seekers until a counsellor is in the call, so that port was
 * considered and rejected; do not re-port it at the next upstream sync.
 */
export const SFU_CONFIG_SHARE_MS = 10_000;

interface SharedRequest {
  settledAt: number | null;
  config: Promise<SFUConfig>;
}
const sharedRequests = new Map<string, SharedRequest>();

/** Tests only: forget shared token requests. */
export function forgetSharedSFUConfigs(): void {
  sharedRequests.clear();
}

/**
 * Gets a bearer token from the homeserver and then use it to authenticate
 * to the matrix RTC backend in order to get acces to the SFU.
 * It has built-in retry for calls to the homeserver with a backoff policy.
 *
 * Two callers for the same room, transport and device share one request:
 * the first one starts it, the second one takes it (once).
 * @param client
 * @param serviceUrl
 * @param matrixRoomId
 * @returns Object containing the token information
 * @throws FailToGetOpenIdToken
 */
export async function getSFUConfigWithOpenID(
  client: OpenIDClientParts,
  serviceUrl: string,
  matrixRoomId: string,
  options: SFUConfigOptions = {},
): Promise<SFUConfig> {
  const key = `${serviceUrl}\n${matrixRoomId}\n${client.getDeviceId()}`;
  const shared = sharedRequests.get(key);
  if (
    shared &&
    (shared.settledAt === null ||
      Date.now() - shared.settledAt < SFU_CONFIG_SHARE_MS)
  ) {
    sharedRequests.delete(key);
    logger.info("Sharing the join's token request for focus " + serviceUrl);
    // If the shared request fails, this caller still asks once on its own,
    // as it did before requests were shared.
    return shared.config.catch(async () =>
      requestSFUConfig(client, serviceUrl, matrixRoomId, options),
    );
  }
  const request: SharedRequest = {
    settledAt: null,
    config: requestSFUConfig(client, serviceUrl, matrixRoomId, options),
  };
  sharedRequests.set(key, request);
  request.config.then(
    () => (request.settledAt = Date.now()),
    () => {
      // A refused or failed request is never handed to anybody else.
      if (sharedRequests.get(key) === request) sharedRequests.delete(key);
    },
  );
  return request.config;
}

async function requestSFUConfig(
  client: OpenIDClientParts,
  serviceUrl: string,
  matrixRoomId: string,
  options: SFUConfigOptions,
): Promise<SFUConfig> {
  let openIdToken: IOpenIDToken;
  try {
    openIdToken = await doNetworkOperationWithRetry(async () =>
      client.getOpenIdToken(),
    );
  } catch (error) {
    throw new FailToGetOpenIdToken(
      error instanceof Error ? error : new Error("Unknown error"),
    );
  }

  logger.info(`Trying to get JWT for focus ${serviceUrl}...`);
  const sfuConfig = await getLiveKitJWT(
    client,
    serviceUrl,
    matrixRoomId,
    openIdToken,
    options.waitForCounsellor ?? sleep,
  );
  logger.info(`Got JWT from call's active focus URL.`);

  return sfuConfig;
}

const sleep = async (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** The gateway's reason when nobody who may start the call is in it yet. */
const CALL_START_REQUIRES_COUNSELLOR = "call_start_requires_counsellor";

/**
 * ORISO (Frank, 17 Nov 2026): how long to wait before asking once more when
 * the gateway refused a join because no counsellor is in the call yet. The
 * counsellor's own membership may reach the server a moment after the
 * advice seeker pressed "Annehmen".
 */
export const CALL_START_RETRY_DELAY_MS = 2_000;

async function startRefusalReason(res: Response): Promise<string | null> {
  try {
    const body: unknown = await res.json();
    return typeof body === "object" &&
      body !== null &&
      (body as { reason?: unknown }).reason === CALL_START_REQUIRES_COUNSELLOR
      ? CALL_START_REQUIRES_COUNSELLOR
      : null;
  } catch {
    return null;
  }
}

async function getLiveKitJWT(
  client: OpenIDClientParts,
  livekitServiceURL: string,
  roomName: string,
  openIDToken: IOpenIDToken,
  waitForCounsellor: (maxWaitMs: number) => Promise<void>,
): Promise<SFUConfig> {
  // ORISO (Frank, 17 Nov 2026): a join refused for want of a counsellor is
  // asked again within CALL_START_RETRY_DELAY_MS, then refused for good. The
  // first new ask goes out as soon as the counsellor may be in (their
  // membership appeared), not after a fixed wait; if that is still too
  // early, one last ask goes out when the time is up. The time starts at the
  // first refusal, so a slow gateway never turns that refusal into a final
  // one without asking again.
  let deadline: number | undefined;
  for (let attempt = 0; ; attempt++) {
    const res = await postSfuGet(
      client,
      livekitServiceURL,
      roomName,
      openIDToken,
    );
    if (res.ok) return await res.json();
    // 401/403 → gateway explicitly refused the OpenID token (or the caller
    // isn't a member of the room it authorises against).
    if (
      res.status === 403 &&
      (await startRefusalReason(res)) === CALL_START_REQUIRES_COUNSELLOR
    ) {
      deadline ??= Date.now() + CALL_START_RETRY_DELAY_MS;
      const remaining = deadline - Date.now();
      if (attempt >= 2 || remaining <= 0) {
        throw new CallStartRequiresCounsellorError(
          new Error("JWT gateway refused: no counsellor in the call"),
        );
      }
      await (attempt === 0 ? waitForCounsellor(remaining) : sleep(remaining));
      continue;
    }
    if (res.status === 401 || res.status === 403) {
      throw new LiveKitAuthDeniedError(
        res.status,
        new Error("JWT gateway refused token"),
      );
    }
    // 5xx → gateway itself is degraded/down. Not a widget bug.
    if (res.status >= 500 && res.status < 600) {
      throw new LiveKitJwtServiceUnavailableError(
        res.status,
        new Error("JWT gateway returned " + res.status),
      );
    }
    // Any other non-OK status stays a generic error; the error boundary will
    // now surface it via UnknownCallError with cause name+message included.
    throw new Error("SFU Config fetch failed with status code " + res.status);
  }
}

async function postSfuGet(
  client: OpenIDClientParts,
  livekitServiceURL: string,
  roomName: string,
  openIDToken: IOpenIDToken,
): Promise<Response> {
  try {
    return await fetch(livekitServiceURL + "/sfu/get", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        room: roomName,
        openid_token: openIDToken,
        device_id: client.getDeviceId(),
      }),
    });
  } catch (e) {
    // Network layer failure — gateway is unreachable, DNS/TLS/ingress issue.
    // Treat like a 5xx: the JWT service is effectively unavailable.
    throw new LiveKitJwtServiceUnavailableError(
      undefined,
      e instanceof Error ? e : new Error(`${e}`),
    );
  }
}
