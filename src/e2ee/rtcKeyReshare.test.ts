/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Guards the ORISO patch to matrix-js-sdk's RTCEncryptionManager
 * (.yarn/patches/matrix-js-sdk-npm-43.0.0-*.patch).
 *
 * A media key sent to a device that has only just joined can be lost without
 * an error: the sender skips a device whose keys it has not downloaded yet,
 * and the receiver drops a key from a device it does not know yet. Without a
 * resend that pair of people stays black and silent until somebody leaves.
 * The patch sends the current key again to every device a key was just sent
 * to: newcomers, and after a rotation everybody who stays.
 *
 * A join never changes the key (ADR 0002). The app sets that with the SDK's
 * keyRotationGracePeriodMs join option. Every leave still rotates for everyone
 * remaining.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RTCEncryptionManager } from "matrix-js-sdk/lib/matrixrtc/RTCEncryptionManager";
import { type CallMembership } from "matrix-js-sdk/lib/matrixrtc";

import {
  type KeyRotation,
  type KeyRotationJoinOptions,
  keyRotationJoinOptions,
} from "./keyRotation";

interface Target {
  userId: string;
  deviceId: string;
}

function membership(userId: string, deviceId: string, ts = 1): CallMembership {
  return {
    sender: userId,
    userId,
    memberId: `${userId}:${deviceId}`,
    rtcBackendIdentity: `${userId}:${deviceId}`,
    deviceId,
    createdTs: () => ts,
  } as unknown as CallMembership;
}

/** The sends that went to exactly one device, `deviceId`, from call `from` on. */
function sendsOnlyTo(
  sendKey: ReturnType<typeof vi.fn>,
  deviceId: string,
  from = 0,
): unknown[][] {
  return sendKey.mock.calls
    .slice(from)
    .filter(
      ([, , t]) =>
        (t as Target[]).length === 1 &&
        (t as Target[])[0].deviceId === deviceId,
    );
}

function setup(
  useKeyDelay = 0,
  rotation: KeyRotationJoinOptions = keyRotationJoinOptions("LEAVE"),
): {
  manager: RTCEncryptionManager;
  sendKey: ReturnType<typeof vi.fn>;
  keysChanged: ReturnType<typeof vi.fn>;
  setMembers: (m: CallMembership[]) => void;
  sentTo: (call: number) => string[];
} {
  let members: CallMembership[] = [];
  const sendKey = vi.fn().mockResolvedValue(undefined);
  const transport = {
    sendKey,
    on: vi.fn(),
    off: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  };
  const keysChanged = vi.fn();
  const manager = new RTCEncryptionManager(
    membership("@me:x", "ME"),
    () => members,
    transport as never,
    keysChanged,
  );
  // The same rotation options as enterRTCSession passes.
  manager.join({ useKeyDelay, ...rotation });
  return {
    manager,
    sendKey,
    keysChanged,
    setMembers: (m): void => {
      members = m;
    },
    sentTo: (call): string[] =>
      (sendKey.mock.calls[call][2] as Target[]).map(
        (t) => `${t.userId}/${t.deviceId}`,
      ),
  };
}

describe("RTCEncryptionManager key re-share (ORISO patch)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends the current key to a new device again after 3, 10 and 30 seconds", async () => {
    const { manager, sendKey, setMembers, sentTo } = setup();
    setMembers([membership("@me:x", "ME"), membership("@a:x", "A")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(sendKey).toHaveBeenCalledTimes(1);
    expect(sentTo(0)).toEqual(["@me:x/ME", "@a:x/A"]);

    // B joins while the key is fresh: B gets it once now ...
    setMembers([
      membership("@me:x", "ME"),
      membership("@a:x", "A"),
      membership("@b:x", "B"),
    ]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(sendKey).toHaveBeenCalledTimes(2);
    expect(sentTo(1)).toEqual(["@b:x/B"]);

    // ... and again later, only B, with the same key and index.
    await vi.advanceTimersByTimeAsync(3_000);
    // The first rollout's own re-share (to A) fires at 3 s as well.
    const [toB] = sendsOnlyTo(sendKey, "B", 2);
    expect(toB[0]).toBe(sendKey.mock.calls[1][0]);
    expect(toB[1]).toBe(sendKey.mock.calls[1][1]);

    const countToB = (): number => sendsOnlyTo(sendKey, "B").length;
    expect(countToB()).toBe(2);
    await vi.advanceTimersByTimeAsync(7_000);
    expect(countToB()).toBe(3);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(countToB()).toBe(4);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(countToB()).toBe(4); // bounded
  });

  it("re-shares the newer key when somebody leaves before the re-share", async () => {
    const { manager, sendKey, setMembers } = setup();
    const a = membership("@a:x", "A");
    setMembers([membership("@me:x", "ME"), a]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);

    // B joins; the send to B may have skipped B's still-unknown device.
    setMembers([membership("@me:x", "ME"), a, membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    // A leaves a second later. B's pending retry must use the newer index.
    await vi.advanceTimersByTimeAsync(1_000);
    setMembers([membership("@me:x", "ME"), membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    const before = sendKey.mock.calls.length;

    await vi.advanceTimersByTimeAsync(2_000); // B's 3 s re-share
    const toB = sendsOnlyTo(sendKey, "B", before);
    expect(toB).toHaveLength(1);
    expect(toB[0][1]).toBe(1);
  });

  it("does not re-share to somebody who has left again", async () => {
    const { manager, sendKey, setMembers } = setup();
    setMembers([membership("@me:x", "ME"), membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    const before = sendKey.mock.calls.length;

    setMembers([membership("@me:x", "ME")]);
    await vi.advanceTimersByTimeAsync(31_000);
    const toB = sendKey.mock.calls
      .slice(before)
      .filter(([, , t]) => (t as Target[]).some((d) => d.deviceId === "B"));
    expect(toB).toHaveLength(0);
  });

  it("does not retry a send for a previous membership on the same device", async () => {
    const { manager, sendKey, setMembers } = setup();
    const me = membership("@me:x", "ME");
    setMembers([me, membership("@b:x", "B", 1)]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    setMembers([me, membership("@b:x", "B", 2)]);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(sendKey).toHaveBeenCalledTimes(1);
  });

  it("does not revive a retry when a send resolves after local leave", async () => {
    const { manager, sendKey, setMembers } = setup();
    const sent = Promise.withResolvers<void>();
    sendKey.mockReturnValueOnce(sent.promise);
    setMembers([membership("@me:x", "ME"), membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(sendKey).toHaveBeenCalledTimes(1);
    manager.leave();
    sent.resolve();
    await vi.advanceTimersByTimeAsync(31_000);
    expect(sendKey).toHaveBeenCalledTimes(1);
  });

  it("stops re-sharing once we leave the call", async () => {
    const { manager, sendKey, setMembers } = setup();
    setMembers([membership("@me:x", "ME"), membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    const before = sendKey.mock.calls.length;
    manager.leave();
    await vi.advanceTimersByTimeAsync(31_000);
    expect(sendKey.mock.calls.length).toBe(before);
  });
});

describe("RTCEncryptionManager share-on-join (ORISO patch, ADR 0002)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const lastSend = (
    sendKey: ReturnType<typeof vi.fn>,
  ): { index: number; targets: string[] } => {
    const [, index, targets] = sendKey.mock.calls.at(-1)!;
    return {
      index: index as number,
      targets: (targets as Target[]).map((t) => t.deviceId),
    };
  };
  const indicesSent = (sendKey: ReturnType<typeof vi.fn>): number[] =>
    sendKey.mock.calls.map(([, index]) => index as number);

  it("gives the second person the current key, however old it is", async () => {
    const { manager, sendKey, setMembers } = setup();
    setMembers([membership("@me:x", "ME")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000); // waiting alone; key is old

    setMembers([membership("@me:x", "ME"), membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastSend(sendKey)).toEqual({ index: 0, targets: ["B"] });
  });

  it("gives a third person the current key too, without rotating", async () => {
    const { manager, sendKey, setMembers } = setup();
    setMembers([membership("@me:x", "ME"), membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000);

    setMembers([
      membership("@me:x", "ME"),
      membership("@b:x", "B"),
      membership("@c:x", "C"),
    ]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastSend(sendKey)).toEqual({ index: 0, targets: ["C"] });
    await vi.advanceTimersByTimeAsync(60_000); // re-shares included
    expect(new Set(indicesSent(sendKey))).toEqual(new Set([0]));
  });

  it("never gives a newcomer a key older than the last leave", async () => {
    const { manager, sendKey, setMembers } = setup();
    const me = membership("@me:x", "ME");
    const b = membership("@b:x", "B");
    setMembers([me, b, membership("@c:x", "C")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000);

    // C leaves: every leave rotates, for everybody who stays.
    setMembers([me, b]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastSend(sendKey)).toEqual({ index: 1, targets: ["ME", "B"] });
    await vi.advanceTimersByTimeAsync(60_000);

    // D joins later and gets the key from after C's leave, not C's key.
    setMembers([me, b, membership("@d:x", "D")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastSend(sendKey)).toEqual({ index: 1, targets: ["D"] });
  });

  it("rotates when our own membership goes missing, and a newcomer gets the new key", async () => {
    const { manager, sendKey, setMembers } = setup();
    setMembers([membership("@me:x", "ME"), membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000);

    // Our own membership is briefly gone (the delayed leave fired during a
    // network blip): that counts as a leave and rotates.
    setMembers([membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastSend(sendKey)).toEqual({ index: 1, targets: ["B"] });
    await vi.advanceTimersByTimeAsync(60_000);

    setMembers([membership("@b:x", "B"), membership("@c:x", "C")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastSend(sendKey)).toEqual({ index: 1, targets: ["C"] });
  });

  it("re-shares a rotated key to the members who stay", async () => {
    // A join no longer rotates, so it can no longer repair a rotated key that
    // was lost on its way to somebody who stays.
    const { manager, sendKey, setMembers } = setup();
    const me = membership("@me:x", "ME");
    const b = membership("@b:x", "B");
    setMembers([me, b, membership("@c:x", "C")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000);

    setMembers([me, b]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    const before = sendKey.mock.calls.length;
    await vi.advanceTimersByTimeAsync(3_000);
    const again = sendsOnlyTo(sendKey, "B", before);
    expect(again).toHaveLength(1);
    expect(again[0][1]).toBe(1);
  });

  it("rotates again on the next update when a rotation could not be sent", async () => {
    const { manager, sendKey, keysChanged, setMembers } = setup();
    const me = membership("@me:x", "ME");
    const b = membership("@b:x", "B");
    setMembers([me, b, membership("@c:x", "C")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000);

    // C leaves, and sending the new key fails: it is never used for our media.
    sendKey.mockRejectedValueOnce(new Error("send failed"));
    setMembers([me, b]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000);
    const appliedIndices = (): number[] =>
      keysChanged.mock.calls
        .filter(([, , , participant]) => participant === "@me:x:ME")
        .map(([, index]) => index as number);
    expect(appliedIndices()).toEqual([0]);

    // D joins: D must not get the unused key. The leave is retried instead,
    // with a key everybody gets and we then use.
    setMembers([me, b, membership("@d:x", "D")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastSend(sendKey)).toEqual({ index: 1, targets: ["ME", "B", "D"] });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(appliedIndices()).toEqual([0, 1]);
  });

  it("does not apply a delayed rotation after leaving locally", async () => {
    const { manager, keysChanged, sendKey, setMembers } = setup(3_000);
    const me = membership("@me:x", "ME");
    setMembers([me, membership("@b:x", "B"), membership("@c:x", "C")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(1_000);
    setMembers([me, membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(1);
    expect(lastSend(sendKey).index).toBe(1);
    manager.leave();
    await vi.advanceTimersByTimeAsync(31_000);
    expect(keysChanged).toHaveBeenCalledTimes(1);
    expect(sendKey).toHaveBeenCalledTimes(2);
  });

  it("still rotates when the other person leaves", async () => {
    const { manager, sendKey, setMembers } = setup();
    setMembers([membership("@me:x", "ME"), membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000);

    setMembers([membership("@me:x", "ME")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastSend(sendKey)).toEqual({ index: 1, targets: ["ME"] });
  });
});

describe("RTCEncryptionManager under each platform choice (ADR 0003)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const me = membership("@me:x", "ME");
  const b = membership("@b:x", "B");
  const c = membership("@c:x", "C");

  /** The key index last sent: after C joined, after C left, after C rejoined. */
  async function joinLeaveJoin(rotation: KeyRotation): Promise<number[]> {
    const { manager, sendKey, setMembers } = setup(
      0,
      keyRotationJoinOptions(rotation),
    );
    const seen: number[] = [];
    const step = async (members: CallMembership[]): Promise<void> => {
      setMembers(members);
      manager.onMembershipsUpdate();
      await vi.advanceTimersByTimeAsync(60_000);
      seen.push(sendKey.mock.calls.at(-1)![1] as number);
    };
    await step([me, b]);
    await step([me, b, c]);
    await step([me, b]);
    await step([me, b, membership("@c:x", "C", 2)]);
    manager.leave();
    return seen.slice(1);
  }

  it.each([
    ["JOIN_AND_LEAVE", [1, 2, 3]],
    ["JOIN", [1, 1, 2]],
    ["LEAVE", [0, 1, 1]],
    ["NEVER", [0, 0, 0]],
  ] as const)("%s", async (rotation, indices) => {
    await expect(joinLeaveJoin(rotation)).resolves.toEqual(indices);
  });

  it("keeps the key on a join once the call is large, not on a leave", async () => {
    const { manager, sendKey, setMembers } = setup(
      0,
      keyRotationJoinOptions("JOIN_AND_LEAVE", 3),
    );
    const step = async (members: CallMembership[]): Promise<number> => {
      setMembers(members);
      manager.onMembershipsUpdate();
      await vi.advanceTimersByTimeAsync(60_000);
      return sendKey.mock.calls.at(-1)![1] as number;
    };
    await step([me]);
    expect(await step([me, b])).toBe(1); // two devices: still below
    expect(await step([me, b, c])).toBe(1); // three: the limit
    expect(await step([me, b])).toBe(2); // a leave still changes it
    manager.leave();
  });
});
