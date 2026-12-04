/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EventEmitter } from "events";
import {
  forgetHostShare,
  useOrisoHostShare,
  useOrisoHostSharePlace,
} from "./useOrisoHostShare";

const host = vi.hoisted(() => ({
  lazyActions: null as unknown as EventEmitter,
  reply: vi.fn(),
  send: vi.fn(),
}));

vi.mock("../widget", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const { EventEmitter } = await import("events");
  host.lazyActions = new EventEmitter();
  return {
    ...actual,
    widget: {
      lazyActions: host.lazyActions,
      api: { transport: { reply: host.reply, send: host.send } },
    },
  };
});

const fromHost = (data: unknown): void => {
  act(() => {
    host.lazyActions.emit(
      "org.oriso.call.host_share",
      new CustomEvent("x", { detail: { data } }),
    );
  });
};

describe("the host's share button (#211 review)", () => {
  beforeEach(() => {
    host.reply.mockReset();
    host.send.mockReset().mockResolvedValue({});
    forgetHostShare();
  });

  it("is unknown until the host says, then follows it, and answers", () => {
    const { result } = renderHook(() => useOrisoHostShare());
    expect(result.current).toBeNull();
    fromHost({ shown: true });
    expect(result.current).toBe(true);
    fromHost({ shown: false });
    expect(result.current).toBe(false);
    fromHost({ shown: "yes" });
    expect(result.current).toBe(false);
    expect(host.reply).toHaveBeenCalledTimes(3);
  });

  it("keeps the host's last word for the next mount", () => {
    const first = renderHook(() => useOrisoHostShare());
    fromHost({ shown: true });
    first.unmount();
    expect(renderHook(() => useOrisoHostShare()).result.current).toBe(true);
  });

  it("tells the host where the button goes, again on a change", () => {
    const { rerender } = renderHook(
      ({ place }: { place: "header" | "corner" }) =>
        useOrisoHostSharePlace(true, place),
      { initialProps: { place: "header" } },
    );
    rerender({ place: "corner" });
    expect(host.send.mock.calls).toEqual([
      ["org.oriso.call.host_share_place", { place: "header" }],
      ["org.oriso.call.host_share_place", { place: "corner" }],
    ]);
  });

  it("says nothing while the host draws no button", () => {
    renderHook(() => useOrisoHostSharePlace(false, "header"));
    expect(host.send).not.toHaveBeenCalled();
  });
});
