/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Guards the ORISO patch to matrix-js-sdk's RTCEncryptionManager
 * (.yarn/patches/matrix-js-sdk-npm-39.4.0-*.patch).
 *
 * A media key sent to a device that has only just joined can be lost without
 * an error: the sender skips a device whose keys it has not downloaded yet,
 * and the receiver drops a key from a device it does not know yet. Without a
 * resend that pair of people stays black and silent until somebody else joins
 * or leaves. The patch sends the current key to new devices again.
 *
 * It also shares the current key with the second person of a call instead of
 * rotating it. In a call of two the current key has carried only the
 * remaining person's media since the last leave (a leave always rotates), so
 * the joiner learns nothing new, and nobody waits for a new key.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RTCEncryptionManager } from "matrix-js-sdk/lib/matrixrtc/RTCEncryptionManager";
import { type CallMembership } from "matrix-js-sdk/lib/matrixrtc";

interface Target {
  userId: string;
  deviceId: string;
}

function membership(userId: string, deviceId: string, ts = 1): CallMembership {
  return {
    sender: userId,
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

function setup(keyRotationGracePeriodMs = 60_000): {
  manager: RTCEncryptionManager;
  sendKey: ReturnType<typeof vi.fn>;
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
  const statistics = {
    counters: {
      roomEventEncryptionKeysSent: 0,
      roomEventEncryptionKeysReceived: 0,
    },
    totals: { roomEventEncryptionKeysReceivedTotalAge: 0 },
  };
  const manager = new RTCEncryptionManager(
    "@me:x",
    "ME",
    () => members,
    transport as never,
    statistics as never,
    vi.fn(),
  );
  manager.join({ useKeyDelay: 0, keyRotationGracePeriodMs });
  return {
    manager,
    sendKey,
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
    // The first rollout's own re-share (to ME and A) fires at 3 s as well.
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
    // A leaves a second later: our key rotates to index 1. That rollout has
    // no joiners of its own, so only B's pending re-share can repair B.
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

describe("RTCEncryptionManager share-on-join in a call of two (ORISO patch)", () => {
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

  it("gives the second person the current key, however old it is", async () => {
    const { manager, sendKey, setMembers } = setup(10_000);
    setMembers([membership("@me:x", "ME")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000); // waiting alone; key is old

    setMembers([membership("@me:x", "ME"), membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastSend(sendKey)).toEqual({ index: 0, targets: ["B"] });
  });

  it("still rotates for everybody when a third person joins", async () => {
    const { manager, sendKey, setMembers } = setup(10_000);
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
    expect(lastSend(sendKey)).toEqual({ index: 1, targets: ["ME", "B", "C"] });
  });

  it("does not treat two others as a call of two while our own membership is missing", async () => {
    const { manager, sendKey, setMembers } = setup(10_000);
    setMembers([membership("@me:x", "ME"), membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000);

    // Our own membership is briefly gone (the delayed leave fired during a
    // network blip). That rotates, and the new key then carries B's and our
    // media until we are back.
    setMembers([membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lastSend(sendKey).index).toBe(1);

    // C joins before our membership is back: [B, C] is not a call of two, so
    // C must not get the key that carried B's and our media.
    setMembers([membership("@b:x", "B"), membership("@c:x", "C")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastSend(sendKey)).toEqual({ index: 2, targets: ["B", "C"] });
  });

  it("still rotates when the other person leaves", async () => {
    const { manager, sendKey, setMembers } = setup(10_000);
    setMembers([membership("@me:x", "ME"), membership("@b:x", "B")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(60_000);

    setMembers([membership("@me:x", "ME")]);
    manager.onMembershipsUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(lastSend(sendKey)).toEqual({ index: 1, targets: ["ME"] });
  });
});
