/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { act, renderHook } from "@testing-library/react";
import { BehaviorSubject } from "rxjs";
import { describe, expect, it, vi } from "vitest";
import { type Room as MatrixRoom } from "matrix-js-sdk";

import { MAX_POINTERS, pointerFull, useSharePointer } from "./useSharePointer";
import { type PointersByShare } from "./PointerChannel";
import { ScreenShareViewModel } from "../../state/MediaViewModel";
import { constant } from "../../state/Behavior";
import { type CallViewModel } from "../../state/CallViewModel/CallViewModel";

/* The channel the hook builds, with positions the test sends. */
const channel = vi.hoisted(() => ({
  pointers$: null as unknown as BehaviorSubject<PointersByShare>,
}));
vi.mock("./PointerChannel", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const { BehaviorSubject } = await import("rxjs");
  channel.pointers$ = new BehaviorSubject<PointersByShare>(new Map());
  return {
    ...actual,
    PointerChannel: class {
      public readonly available = true;
      public readonly pointers$ = channel.pointers$.asObservable();
      public setRooms(): void {}
      public destroy(): void {}
      public point(): void {}
    },
  };
});
vi.mock("./pointerPressure", () => ({
  usePointerPressure: (): boolean => false,
}));

const on = (share: string, n: number): [string, never[]] => [
  share,
  Array.from({ length: n }, (_, i) => ({
    identity: `@p${i}:oriso.org:D`,
    userId: `@p${i}:oriso.org`,
    x: 0.5,
    y: 0.5,
    at: 1,
  })) as never[],
];

describe("whether I have to wait to point (#234, #240 review)", () => {
  it("waits at exactly MAX_POINTERS on the shared screen, not before", () => {
    const share = "@cyrus:oriso.org:S";
    const below: PointersByShare = new Map([on(share, MAX_POINTERS - 1)]);
    const at: PointersByShare = new Map([on(share, MAX_POINTERS)]);
    expect(pointerFull(below, [share], MAX_POINTERS)).toBe(false);
    expect(pointerFull(at, [share], MAX_POINTERS)).toBe(true);
  });

  it("counts per screen: a second, free screen keeps the pointer free", () => {
    const a = "@cyrus:oriso.org:S";
    const b = "@dana:oriso.org:S";
    const m: PointersByShare = new Map([on(a, MAX_POINTERS), on(b, 1)]);
    expect(pointerFull(m, [a, b], MAX_POINTERS)).toBe(false);
    expect(
      pointerFull(new Map([on(a, 2), on(b, 2)]), [a, b], MAX_POINTERS),
    ).toBe(false);
    expect(
      pointerFull(
        new Map([on(a, MAX_POINTERS), on(b, MAX_POINTERS)]),
        [a, b],
        MAX_POINTERS,
      ),
    ).toBe(true);
  });

  it("is never full while nobody else shares", () => {
    expect(pointerFull(new Map(), [], MAX_POINTERS)).toBe(false);
  });
});

/** A screen somebody else shares, filed by the channel under `identity`. */
function remoteShare(identity: string): ScreenShareViewModel {
  const share = Object.create(
    ScreenShareViewModel.prototype,
  ) as ScreenShareViewModel;
  Object.defineProperty(share, "local", { value: false });
  Object.defineProperty(share, "video$", {
    value: constant({ participant: { identity } }),
  });
  return share;
}

describe("the hook's `full`, wired to the screens others share (#240 review)", () => {
  it("follows the screens somebody else shares, not every screen", () => {
    const a = "@cyrus:oriso.org:S";
    const b = "@dana:oriso.org:S";
    const spotlight$ = new BehaviorSubject<unknown[]>([remoteShare(a)]);
    const vm = {
      pointerRooms$: constant({ publish: null, listen: [] }),
      orisoSpeaker$: constant(null),
      spotlight$,
    } as unknown as CallViewModel;
    const room = {
      getMember: (): null => null,
      client: { getUserId: (): string => "@me:oriso.org" },
    } as unknown as MatrixRoom;
    channel.pointers$.next(new Map([on(a, MAX_POINTERS)]));
    const { result } = renderHook(() => useSharePointer(vm, true, room));
    // Three point at the only shared screen: I wait.
    expect(result.current.full).toBe(true);
    // A second screen with room comes in: I may point there.
    act(() => spotlight$.next([remoteShare(a), remoteShare(b)]));
    expect(result.current.full).toBe(false);
    // The full screen is the only one again.
    act(() => spotlight$.next([remoteShare(a)]));
    expect(result.current.full).toBe(true);
    // Pointers on a screen nobody shares any more do not count.
    act(() => spotlight$.next([remoteShare(b)]));
    expect(result.current.full).toBe(false);
  });
});
