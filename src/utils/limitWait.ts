/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Wait for a promise, but no longer than `ms`; after that, resolve with
 * undefined. A failure is passed on. For things that must not hold up what
 * comes after them, such as the sound played on leaving a call.
 */
export async function limitWait<T>(
  promise: Promise<T> | undefined,
  ms: number,
): Promise<T | undefined> {
  if (promise === undefined) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), ms);
  });
  try {
    return await Promise.race([promise, limit]);
  } finally {
    clearTimeout(timer);
  }
}
