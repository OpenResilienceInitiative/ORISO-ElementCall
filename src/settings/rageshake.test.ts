/*
Copyright 2026 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, it } from "vitest";

import { init as initRageshake } from "./rageshake";

it("Logger should not crash if JSON.stringify fails", async () => {
  // JSON.stringify can throw. We want to make sure that the logger can handle this gracefully.
  await initRageshake();

  const bigIntObj = { n: 1n };
  const notStringifiable = {
    bigIntObj,
  };
  // @ts-expect-error - we want to create an object that cannot be stringified
  notStringifiable.foo = notStringifiable; // circular reference

  // ensure this cannot be stringified
  expect(() => JSON.stringify(notStringifiable)).toThrow();

  expect(() =>
    global.mx_rage_logger.log(
      1,
      "test",
      "This is a test message",
      notStringifiable,
    ),
  ).not.toThrow();
});

it("Logger should record unhandled promise rejections", async () => {
  await initRageshake();

  window.dispatchEvent(
    Object.assign(new Event("unhandledrejection"), {
      reason: new Error("nobody caught me"),
    }),
  );

  expect(global.mx_rage_logger.peekLogs()).toContain(
    "Unhandled promise rejection: nobody caught me",
  );
});

it("Logger records a rejection whose reason cannot be put in a string, once", async () => {
  await initRageshake();
  await initRageshake();

  expect(() =>
    window.dispatchEvent(
      Object.assign(new Event("unhandledrejection"), {
        reason: Symbol("odd reason"),
      }),
    ),
  ).not.toThrow();
  expect(() =>
    window.dispatchEvent(
      Object.assign(new Event("unhandledrejection"), {
        reason: Object.create(null) as object,
      }),
    ),
  ).not.toThrow();

  const logs = global.mx_rage_logger.peekLogs();
  expect(logs.match(/Symbol\(odd reason\)/g)).toHaveLength(1);
  expect(logs.match(/Unhandled promise rejection:/g)).toHaveLength(2);
});
