/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EventEmitter } from "events";
import { forgetKnockState, useOrisoKnock } from "./useOrisoKnock";

const host = vi.hoisted(() => ({
  lazyActions: null as unknown as EventEmitter,
  send: vi.fn(),
  reply: vi.fn(),
}));

vi.mock("../widget", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const { EventEmitter } = await import("events");
  host.lazyActions = new EventEmitter();
  return {
    ...actual,
    widget: {
      lazyActions: host.lazyActions,
      api: { transport: { send: host.send, reply: host.reply } },
    },
  };
});

const fromHost = (data: unknown): void => {
  act(() => {
    host.lazyActions.emit(
      "org.oriso.call.knock_state",
      new CustomEvent("x", { detail: { data } }),
    );
  });
};

describe("knocking between call and host (#108)", () => {
  beforeEach(() => {
    host.send.mockReset();
    host.reply.mockReset();
    forgetKnockState();
  });

  it("counts nobody until the host sends its link's state", () => {
    const { result } = renderHook(() => useOrisoKnock());
    expect(result.current).toEqual({ waiting: 0 });
  });

  it("shows how many wait, as the host sends it, and answers it", () => {
    const { result } = renderHook(() => useOrisoKnock());
    fromHost({ waiting: 2, knock: true });
    expect(result.current.waiting).toBe(2);
    expect(host.reply).toHaveBeenCalledOnce();
  });

  it("ignores a state it cannot read", () => {
    const { result } = renderHook(() => useOrisoKnock());
    fromHost({ waiting: 1, knock: false });
    fromHost({ waiting: "lots" });
    expect(result.current.waiting).toBe(1);
  });

  it("never asks the host to flip Anklopfen: that is the host's button (#233)", () => {
    renderHook(() => useOrisoKnock());
    fromHost({ waiting: 0, knock: true });
    expect(host.send).not.toHaveBeenCalled();
  });

  it("keeps the host's last state when the call view remounts", () => {
    // Leaving to the lobby unmounts the call; the host only sends on change.
    const first = renderHook(() => useOrisoKnock());
    fromHost({ waiting: 2, knock: true });
    first.unmount();

    const { result } = renderHook(() => useOrisoKnock());
    expect(result.current.waiting).toBe(2);
  });
});
