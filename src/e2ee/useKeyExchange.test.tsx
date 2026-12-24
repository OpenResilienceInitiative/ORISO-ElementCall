/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { act, renderHook } from "@testing-library/react";
import { EventEmitter } from "events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CallMembership } from "matrix-js-sdk/lib/matrixrtc";
import {
  type MatrixRTCSession,
  MatrixRTCSessionEvent,
} from "matrix-js-sdk/lib/matrixrtc/MatrixRTCSession";

import { type KeyRotation } from "./keyRotation";
import { KEY_EXCHANGE_TIMEOUT_MS, useKeyExchange } from "./useKeyExchange";

const member = (id: string): CallMembership =>
  ({
    userId: `@${id}:x`,
    deviceId: id,
    createdTs: () => 1,
  }) as unknown as CallMembership;

const me = member("ME");
const b = member("B");
const c = member("C");

function setup(rotation: KeyRotation): {
  exchanging: () => boolean;
  members: (before: CallMembership[], after: CallMembership[]) => void;
  ownKey: (index: number) => void;
} {
  const session = Object.assign(new EventEmitter(), {
    reemitEncryptionKeys: (): void => {
      session.emit(MatrixRTCSessionEvent.EncryptionKeyChanged, null, 0, me);
    },
  });
  const { result } = renderHook(() =>
    useKeyExchange(
      session as unknown as MatrixRTCSession,
      "@ME:x",
      "ME",
      rotation,
    ),
  );
  return {
    exchanging: () => result.current,
    members: (before, after): void => {
      act(() => {
        session.emit(MatrixRTCSessionEvent.MembershipsChanged, before, after);
      });
    },
    ownKey: (index): void => {
      act(() => {
        session.emit(
          MatrixRTCSessionEvent.EncryptionKeyChanged,
          null,
          index,
          me,
        );
      });
    },
  };
}

describe("useKeyExchange", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["JOIN_AND_LEAVE", true, true],
    ["JOIN", true, false],
    ["LEAVE", false, true],
    ["NEVER", false, false],
  ] as const)("%s: join %s, leave %s", (rotation, onJoin, onLeave) => {
    const join = setup(rotation);
    join.members([me, b], [me, b, c]);
    expect(join.exchanging()).toBe(onJoin);

    const leave = setup(rotation);
    leave.members([me, b, c], [me, b]);
    expect(leave.exchanging()).toBe(onLeave);
  });

  it("counts a device that came back as a join, not as a leave", () => {
    const back = { ...b, createdTs: () => 2 } as unknown as CallMembership;

    const leaveOnly = setup("LEAVE");
    leaveOnly.members([me, b], [me, back]);
    expect(leaveOnly.exchanging()).toBe(false);

    const joinOnly = setup("JOIN");
    joinOnly.members([me, b], [me, back]);
    expect(joinOnly.exchanging()).toBe(true);
  });

  it("ends when our new key is in use", () => {
    const call = setup("JOIN_AND_LEAVE");
    call.members([me, b], [me, b, c]);
    call.ownKey(1);
    expect(call.exchanging()).toBe(false);
  });

  it("ends by itself when no new key is reported", () => {
    const call = setup("JOIN_AND_LEAVE");
    call.members([me, b], [me, b, c]);
    act(() => {
      vi.advanceTimersByTime(KEY_EXCHANGE_TIMEOUT_MS);
    });
    expect(call.exchanging()).toBe(false);
  });
});

describe("useKeyExchange in a large call", () => {
  it("stays quiet on a join at the group size limit, not on a leave", () => {
    const session = Object.assign(new EventEmitter(), {
      reemitEncryptionKeys: (): void => {
        session.emit(MatrixRTCSessionEvent.EncryptionKeyChanged, null, 0, me);
      },
    });
    const { result } = renderHook(() =>
      useKeyExchange(
        session as unknown as MatrixRTCSession,
        "@ME:x",
        "ME",
        "JOIN_AND_LEAVE",
        3,
      ),
    );
    act(() => {
      session.emit(
        MatrixRTCSessionEvent.MembershipsChanged,
        [me, b],
        [me, b, c],
      );
    });
    expect(result.current).toBe(false);
    act(() => {
      session.emit(
        MatrixRTCSessionEvent.MembershipsChanged,
        [me, b, c],
        [me, b],
      );
    });
    expect(result.current).toBe(true);
  });
});
