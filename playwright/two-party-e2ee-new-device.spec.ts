/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * A per-participant media key sent to a device that has only just joined can
 * be lost without an error. The sender skips a device whose keys its
 * homeserver has not returned yet, and the receiver drops a key from a device
 * it does not know yet. Nothing resent it, so in a call of two the pair
 * stayed black and silent until one of them rejoined.
 *
 * This holds the host's device-key query for eight seconds, as an overloaded
 * homeserver does, while a guest on a brand-new device joins. Both directions
 * must still play.
 *
 * Per-participant keys only travel in an encrypted room without a call
 * password, which is how ORISO's host provisions call rooms; a room made on
 * the standalone home page uses a shared password key instead.
 */
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import {
  installReceiverObserver,
  observeMedia,
  observePlaybackCounts,
} from "./fixtures/rtc-observer";

const app = "https://localhost:3000";
const matrix = "https://synapse.m.localhost";
const playing = { audio: true, video: true };
const SLOW_KEYS_QUERY_MS = 8_000;
const password = `e2ee-${Date.now()}`;

interface Account {
  user_id: string;
  device_id: string;
  access_token: string;
}

async function cs<T>(
  path: string,
  body: unknown,
  token?: string,
  method = "POST",
): Promise<T> {
  const response = await fetch(`${matrix}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${path}: ${text}`);
  return JSON.parse(text) as T;
}

async function register(name: string): Promise<Account> {
  return cs<Account>("/_matrix/client/v3/register", {
    username: `${name}${Date.now().toString(36)}`,
    password,
    auth: { type: "m.login.dummy" },
  });
}

async function signIn(
  context: BrowserContext,
  account: Account,
): Promise<void> {
  await context.addInitScript(
    ([key, value]) => window.localStorage.setItem(key, value),
    [
      "matrix-auth-store",
      JSON.stringify({ ...account, passwordlessUser: false }),
    ] as const,
  );
  await context.addInitScript(installReceiverObserver, app);
}

test("encrypted media survives a slow host key query and a third caller leaving and rejoining", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  // The setup requests go to the local stack's self-signed certificate.
  // Allowed only while this test creates its accounts and room, then restored.
  const tlsSetting = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  let host: Account;
  let guest: Account;
  let third: Account;
  let fourth: Account;
  let roomId: string;
  try {
    [host, guest] = [await register("host"), await register("guest")];
    third = await register("third");
    fourth = await register("fourth");
    ({ room_id: roomId } = await cs<{ room_id: string }>(
      "/_matrix/client/v3/createRoom",
      {
        preset: "private_chat",
        invite: [guest.user_id, third.user_id, fourth.user_id],
        power_level_content_override: {
          events: { "org.matrix.msc3401.call.member": 0 },
        },
        initial_state: [
          {
            type: "m.room.encryption",
            state_key: "",
            content: { algorithm: "m.megolm.v1.aes-sha2" },
          },
        ],
      },
      host.access_token,
    ));
    for (const account of [guest, third, fourth])
      await cs(
        `/_matrix/client/v3/join/${encodeURIComponent(roomId)}`,
        {},
        account.access_token,
      );
  } finally {
    if (tlsSetting === undefined)
      delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    else process.env.NODE_TLS_REJECT_UNAUTHORIZED = tlsSetting;
  }
  const callUrl = `${app}/room/#?roomId=${encodeURIComponent(roomId)}&skipLobby=true`;

  // Reproduce the third seat in the actual circle layout. The generic
  // Element Call grid never executes the Kreis placement code.
  const circleUrl =
    callUrl + "&orisoDesign=true&orisoCallType=circle&callIntent=video";
  const contexts = await Promise.all([
    browser.newContext({ reducedMotion: "reduce" }),
    browser.newContext({ reducedMotion: "reduce" }),
    browser.newContext({ reducedMotion: "reduce" }),
    browser.newContext({ reducedMotion: "reduce" }),
  ]);
  try {
    const [hostContext, guestContext, thirdContext, fourthContext] = contexts;
    await signIn(hostContext, host);
    await signIn(guestContext, guest);
    await signIn(thirdContext, third);
    await signIn(fourthContext, fourth);
    let slow = false;
    await hostContext.route("**/keys/query", async (route) => {
      if (slow)
        await new Promise((resolve) => setTimeout(resolve, SLOW_KEYS_QUERY_MS));
      await route.continue().catch(() => {});
    });
    const [hostPage, guestPage, thirdPage, fourthPage] = await Promise.all(
      contexts.map(async (context) => context.newPage()),
    );

    await test.step("The host waits in an encrypted call", async () => {
      await hostPage.goto(callUrl);
      await expect(hostPage.getByTestId("videoTile").first()).toBeVisible({
        timeout: 60_000,
      });
    });

    await test.step("The guest joins while the host's key query hangs", async () => {
      slow = true;
      await guestPage.goto(callUrl);
      await Promise.all(
        [hostPage, guestPage].map(async (page) =>
          expect(page.getByTestId("roomHeader_participants_count")).toHaveText(
            "2",
            { timeout: 60_000 },
          ),
        ),
      );
      // Long enough for the host's key rollout to give up on the new device.
      await hostPage.waitForTimeout(SLOW_KEYS_QUERY_MS + 2_000);
      slow = false;
    });

    // Video is the reliable signal: the observer counts audio as played once
    // the element's clock runs, even if no audio frame was decrypted.
    await test.step("Both directions play without anybody rejoining", async () => {
      await expect
        .poll(
          async () =>
            Promise.all([observeMedia(hostPage), observeMedia(guestPage)]),
          { timeout: 40_000, intervals: [1_000] },
        )
        .toEqual([
          { received: playing, played: playing },
          { received: playing, played: playing },
        ]);
    });

    const expectPlayback = async (pages: Page[]): Promise<void> => {
      const remote = pages.length - 1;
      await Promise.all(
        pages.map(async (page) => {
          if (page === thirdPage || page === fourthPage) {
            await expect(page.getByTestId("oriso-grove")).toHaveAttribute(
              "data-view",
              "kreis",
              { timeout: 30_000 },
            );
          } else {
            await expect(
              page.getByTestId("roomHeader_participants_count"),
            ).toHaveText(String(pages.length), { timeout: 30_000 });
          }
          await expect
            .poll(async () => observePlaybackCounts(page), {
              timeout: 30_000,
              intervals: [1000],
            })
            .toEqual({ audio: remote, video: remote });
        }),
      );
    };
    await test.step("Each participant plays both remote cameras and microphones", async () => {
      await thirdPage.goto(circleUrl);
      await expectPlayback([hostPage, guestPage, thirdPage]);
    });
    await test.step("The remaining pair still plays after the third participant leaves", async () => {
      await thirdPage.getByTestId("incall_leave").click();
      await expectPlayback([hostPage, guestPage]);
    });
    await test.step("All six directions play after the same device rejoins", async () => {
      await thirdPage.goto("about:blank");
      await thirdPage.goto(circleUrl);
      await expectPlayback([hostPage, guestPage, thirdPage]);
    });
    await test.step("The host and three guests each play all three remote feeds", async () => {
      await fourthPage.goto(circleUrl);
      await expectPlayback([hostPage, guestPage, thirdPage, fourthPage]);
    });
  } finally {
    await Promise.allSettled(contexts.map(async (context) => context.close()));
  }
});
