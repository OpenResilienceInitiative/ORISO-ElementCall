/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Guards the ORISO patch to matrix-js-sdk's MembershipManager
 * (.yarn/patches/matrix-js-sdk-npm-43.0.0-*.patch).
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

interface Internals {
  state: {
    expireUpdateIterations: number;
    startTime: number;
    hasMemberStateEvent: boolean;
  };
  scheduler: { actions: { type: string; ts: number }[] };
  computeNextExpiryActionTs: (iteration: number) => number;
}
const internals = (manager: MembershipManager): Internals =>
  manager as unknown as Internals;

const intentsSent = (
  client: Record<string, ReturnType<typeof vi.fn>>,
): unknown[] =>
  client.sendStateEvent.mock.calls.map(
    ([, , content]) => (content as Record<string, unknown>)["m.call.intent"],
  );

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
    {
      delayedLeaveEventRestartMs: 4_000,
      delayedLeaveEventDelayMs: 18_000,
      // Short expiry, so a regular expiry update happens within the test.
      membershipEventExpiryMs: 60_000,
    },
    { roomId: "!room:x", getVersion: (): string => "10" },
    client as never,
    { application: "m.call", id: "ROOM" },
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
    expect(intentsSent(client)).toContain("video");
    expect(internals(manager).scheduler.actions.map((a) => a.type)).toContain(
      MembershipActionType.UpdateExpiry,
    );
  });

  it("lets a re-join that crosses the intent update send its own join event", async () => {
    const { manager, client, heldStateEvent, heldDelayedEvent } = setup();
    await joined(manager);

    // The intent update is held in flight when the re-join arrives.
    const intentEvent = heldStateEvent();
    await manager.updateCallIntent("video");
    await vi.advanceTimersByTimeAsync(10);
    const newDelayed = heldDelayedEvent();
    await manager.onRTCSessionMemberUpdate([]);
    intentEvent.resolve({ event_id: "$intent" });
    await vi.advanceTimersByTimeAsync(10);
    const sentBefore = client.sendStateEvent.mock.calls.length;
    newDelayed.resolve({ delay_id: "unused" });
    await vi.advanceTimersByTimeAsync(50);

    // Sent outside the scheduler, the intent update marked the membership as
    // present again, so the re-join skipped its join event.
    expect(client.sendStateEvent.mock.calls.length).toBeGreaterThan(sentBefore);
    expect(intentsSent(client).at(-1)).toBe("video");
    await manager.onRTCSessionMemberUpdate([me]);
    expect(manager.status).toBe(Status.Connected);
  });

  it("keeps an expiry update queued when the delayed leave is re-created for an existing membership", async () => {
    const { manager, heldDelayedEvent } = setup();
    await joined(manager);

    // Our own membership briefly looks missing: the manager re-joins and
    // first re-creates the delayed leave event ...
    const newDelayed = heldDelayedEvent();
    await manager.onRTCSessionMemberUpdate([]);
    await vi.advanceTimersByTimeAsync(10);
    // ... while a membership event of ours lands.
    internals(manager).state.hasMemberStateEvent = true;
    newDelayed.resolve({ delay_id: "unused" });
    await vi.advanceTimersByTimeAsync(10);

    const types = internals(manager).scheduler.actions.map((a) => a.type);
    expect(types).toContain(MembershipActionType.RestartDelayedEvent);
    expect(types).toContain(MembershipActionType.UpdateExpiry);
    await manager.onRTCSessionMemberUpdate([me]);
    expect(manager.status).toBe(Status.Connected);
  });

  it("sends an intent that changed while the join event was in flight", async () => {
    const { manager, client, heldStateEvent } = setup();
    await joined(manager);

    // The membership looks missing, so the manager sends a new join event.
    const joinEvent = heldStateEvent();
    await manager.onRTCSessionMemberUpdate([]);
    await vi.advanceTimersByTimeAsync(10);
    expect(client.sendStateEvent).toHaveBeenCalledTimes(2);
    // The intent changes while that join event is in flight.
    await manager.onRTCSessionMemberUpdate([me]);
    await manager.updateCallIntent("video");
    joinEvent.resolve({ event_id: "$join" });
    await vi.advanceTimersByTimeAsync(100);

    expect(intentsSent(client).at(-1)).toBe("video");
    expect(manager.status).toBe(Status.Connected);
  });

  it("sends the new intent without counting an expiry iteration", async () => {
    const { manager, client } = setup();
    await joined(manager);
    // A regular expiry update first (iteration 2).
    await vi.advanceTimersByTimeAsync(60_000);
    const { expireUpdateIterations } = internals(manager).state;
    expect(expireUpdateIterations).toBe(2);
    const sent = client.sendStateEvent.mock.calls.length;

    await manager.updateCallIntent("video");
    await vi.advanceTimersByTimeAsync(100);

    expect(intentsSent(client).slice(sent)).toEqual(["video"]);
    expect(manager.status).toBe(Status.Connected);
    // Toggling the camera must not push the next refresh out.
    expect(internals(manager).state.expireUpdateIterations).toBe(2);
    const next = internals(manager).scheduler.actions.filter(
      (a) => a.type === MembershipActionType.UpdateExpiry,
    );
    expect(next.map((a) => a.ts)).toEqual([
      internals(manager).computeNextExpiryActionTs(2),
    ]);
  });
});
