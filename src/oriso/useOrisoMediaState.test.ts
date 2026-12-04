/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

import { useOrisoMediaState } from "./useOrisoMediaState";

const host = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock("../widget", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    widget: { api: { transport: { send: host.send } } },
  };
});

describe("media_state to the host (ORISO-Frontend#2793)", () => {
  beforeEach(() => {
    host.send.mockReset();
    host.send.mockResolvedValue({});
  });

  it("says once whether a picture is shown, and again on every change", () => {
    const { rerender } = renderHook(
      ({ shown }) => useOrisoMediaState(true, shown),
      { initialProps: { shown: false } },
    );
    expect(host.send).toHaveBeenCalledWith("org.oriso.call.media_state", {
      video: false,
    });
    rerender({ shown: false });
    expect(host.send).toHaveBeenCalledTimes(1);
    rerender({ shown: true });
    expect(host.send).toHaveBeenLastCalledWith("org.oriso.call.media_state", {
      video: true,
    });
  });

  it("stays quiet outside the ORISO design", () => {
    renderHook(() => useOrisoMediaState(false, true));
    expect(host.send).not.toHaveBeenCalled();
  });

  it("takes a host that does not know the action calmly", async () => {
    host.send.mockRejectedValue(new Error("unknown action"));
    expect(() =>
      renderHook(() => useOrisoMediaState(true, true)),
    ).not.toThrow();
    await Promise.resolve();
  });
});
