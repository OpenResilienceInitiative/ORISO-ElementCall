/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, expect, it, vi } from "vitest";

import { init as initRageshake } from "./rageshake";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, "indexedDB");
});

it("keeps flushing logs after one IndexedDB write failed", async () => {
  vi.useFakeTimers();
  const add = vi.fn();
  let writes = 0;
  const txn = {
    oncomplete: undefined as (() => void) | undefined,
    onerror: undefined as ((event: unknown) => void) | undefined,
    error: { message: "QuotaExceededError" },
    objectStore: (name: string): unknown =>
      name === "logs"
        ? {
            add: (entry: unknown): void => {
              add(entry);
              writes += 1;
              // The first write fails (for example a full quota), later
              // writes succeed.
              if (writes === 1) queueMicrotask(() => txn.onerror?.({}));
              else queueMicrotask(() => txn.oncomplete?.());
            },
          }
        : { put: vi.fn() },
  };
  const open = (): unknown => {
    const req = {
      result: { transaction: (): typeof txn => txn },
      onsuccess: undefined as (() => void) | undefined,
    };
    queueMicrotask(() => req.onsuccess?.());
    return req;
  };
  const fakeIndexedDB = { open };
  vi.stubGlobal("indexedDB", fakeIndexedDB);
  // The ORISO test setup registers global-jsdom, so `window` is not
  // `globalThis` here and rageshake reads `window.indexedDB`.
  Object.defineProperty(window, "indexedDB", {
    value: fakeIndexedDB,
    configurable: true,
  });

  await initRageshake();
  global.mx_rage_logger.log(1, "test", "first line, write fails");
  await vi.advanceTimersByTimeAsync(2000);
  expect(add).toHaveBeenCalledTimes(1);

  global.mx_rage_logger.log(1, "test", "second line, write works");
  await vi.advanceTimersByTimeAsync(4000);
  expect(add.mock.calls.length).toBeGreaterThanOrEqual(2);
  const written = add.mock.calls
    .slice(1)
    .map(([entry]) => (entry as { lines: string }).lines)
    .join("\n");
  expect(written).toContain("second line, write works");
  // The lines of the failed write are written with the next one, not lost
  expect(written).toContain("first line, write fails");
});
