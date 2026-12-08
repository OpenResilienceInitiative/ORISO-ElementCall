/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Guards the ORISO patch to matrix-js-sdk's MembershipManager
 * (.yarn/patches/matrix-js-sdk-npm-39.4.0-*.patch).
 *
 * In a call of three, one of the people already talking could vanish for
 * everyone, camera off and microphone silent, without touching anything.
 * Element Call updates the call intent right after joining. The SDK sent that
 * membership update outside its scheduler. When the same moment also looked
 * like a missing own membership, the re-join path and the update crossed.
 * The manager then kept only "restart the delayed leave" in its queue, which
 * its status getter cannot name. It reported "Unknown" for the rest of the
 * call, so Element Call's fail-closed media gate kept the camera and
 * microphone paused.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MembershipManager,
  MembershipActionType,
} from "matrix-js-sdk/lib/matrixrtc/MembershipManager";
import { Status, type CallMembership } from "matrix-js-sdk/lib/matrixrtc";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const me = {
  sender: "@me:x",
  deviceId: "ME",
  createdTs: () => 1,
} as unknown as CallMembership;

function setup(): {
  manager: MembershipManager;
  heldStateEvent: () => Deferred<object>;
  heldDelayedEvent: () => Deferred<{ delay_id: string }>;
  client: Record<string, ReturnType<typeof vi.fn>>;
} {
  let holdNextState: Deferred<object> | null = null;
  let holdNextDelayed: Deferred<{ delay_id: string }> | null = null;
  let delayCount = 0;
  const client = {
    getUserId: vi.fn(() => "@me:x"),
    getDeviceId: vi.fn(() => "ME"),
    sendStateEvent: vi.fn(async () => {
      if (holdNextState) {
        const held = holdNextState;
        holdNextState = null;
        return held.promise;
      }
      return { event_id: "$e" };
    }),
    _unstable_sendDelayedStateEvent: vi.fn(async () => {
      const value = { delay_id: `d${++delayCount}` };
      if (holdNextDelayed) {
        const held = holdNextDelayed;
        holdNextDelayed = null;
        return held.promise.then(() => value);
      }
      return value;
    }),
    _unstable_restartScheduledDelayedEvent: vi.fn().mockResolvedValue({}),
    _unstable_cancelScheduledDelayedEvent: vi.fn().mockResolvedValue({}),
    _unstable_sendScheduledDelayedEvent: vi.fn().mockResolvedValue({}),
    _unstable_updateDelayedEvent: vi.fn().mockResolvedValue({}),
  };
  const manager = new MembershipManager(
    { delayedLeaveEventRestartMs: 4_000, delayedLeaveEventDelayMs: 18_000 },
    { roomId: "!room:x", getVersion: (): string => "10" },
    client as never,
    { application: "m.call", id: "" },
  );
  return {
    manager,
    client,
    heldStateEvent: (): Deferred<object> => (holdNextState = deferred()),
    heldDelayedEvent: (): Deferred<{ delay_id: string }> =>
      (holdNextDelayed = deferred()),
  };
}

describe("MembershipManager call intent update (ORISO patch)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function joined(manager: MembershipManager): Promise<void> {
    manager.join([
      {
        type: "livekit",
        livekit_service_url: "https://sfu",
        livekit_alias: "!room:x",
      },
    ]);
    await vi.advanceTimersByTimeAsync(100);
    await manager.onRTCSessionMemberUpdate([me]);
    expect(manager.status).toBe(Status.Connected);
  }

  it("stays connected when the intent update crosses a re-join", async () => {
    const { manager, client, heldStateEvent, heldDelayedEvent } = setup();
    await joined(manager);

    // The intent update is on the wire ...
    const intentEvent = heldStateEvent();
    const update = manager.updateCallIntent("video");
    // ... while a membership update briefly lacks our own membership.
    const newDelayed = heldDelayedEvent();
    await manager.onRTCSessionMemberUpdate([]);
    await vi.advanceTimersByTimeAsync(50); // cancel the old delayed leave
    // The intent update lands first, then the new delayed leave.
    intentEvent.resolve({ event_id: "$intent" });
    await update;
    newDelayed.resolve({ delay_id: "unused" });
    await vi.advanceTimersByTimeAsync(50);
    await manager.onRTCSessionMemberUpdate([me]);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(manager.status).toBe(Status.Connected);
    // ... and the new intent still reached the room.
    expect(
      client.sendStateEvent.mock.calls.map(
        ([, , content]) =>
          (content as Record<string, unknown>)["m.call.intent"],
      ),
    ).toContain("video");
    expect(
      (
        manager as unknown as { scheduler: { actions: { type: string }[] } }
      ).scheduler.actions.map((a) => a.type),
    ).toContain(MembershipActionType.UpdateExpiry);
  });

  it("sends the new intent in a membership event", async () => {
    const { manager, client } = setup();
    await joined(manager);
    const sent = client.sendStateEvent.mock.calls.length;

    await manager.updateCallIntent("video");
    await vi.advanceTimersByTimeAsync(100);

    const intents = client.sendStateEvent.mock.calls
      .slice(sent)
      .map(
        ([, , content]) =>
          (content as Record<string, unknown>)["m.call.intent"],
      );
    expect(intents).toContain("video");
    expect(manager.status).toBe(Status.Connected);
  });
});
