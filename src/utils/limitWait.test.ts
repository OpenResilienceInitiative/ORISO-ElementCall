/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { limitWait } from "./limitWait";

describe("waiting for something, but not for ever", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("gives the result when it comes in time", async () => {
    await expect(limitWait(Promise.resolve("done"), 1000)).resolves.toBe(
      "done",
    );
  });

  it("stops waiting after the limit when nothing comes", async () => {
    const waited = limitWait(new Promise<void>(() => {}), 1500);
    let settled = false;
    void waited.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(1499);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    await expect(waited).resolves.toBeUndefined();
  });

  it("passes a failure on", async () => {
    await expect(
      limitWait(Promise.reject(new Error("no sound")), 1000),
    ).rejects.toThrow("no sound");
  });

  it("does not wait when there is nothing to wait for", async () => {
    await expect(limitWait(undefined, 1000)).resolves.toBeUndefined();
  });
});
