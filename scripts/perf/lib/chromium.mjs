/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * A Chromium pinned to a CPU set, with its pid, so /proc can account for
 * exactly its process tree. The wrapper script `exec`s taskset, which `exec`s
 * Chromium: the pid it writes is the browser's own, and every child inherits
 * the CPU set. `work` is a fresh temp directory for the wrapper, the pid file
 * and failure screenshots; the caller removes it when the run went well.
 */
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium } from "@playwright/test";

// The Chromium Playwright expects, else the one this cloud image ships.
export const chromePath =
  process.env.ORISO_PERF_CHROME ??
  [chromium.executablePath(), "/opt/pw-browsers/chromium"].find((p) =>
    existsSync(p),
  );

export async function launchPinned(name, cpuSet, args = []) {
  if (!chromePath || !existsSync(chromePath))
    throw new Error(
      `No Chromium at ${chromePath ?? "Playwright's path or /opt/pw-browsers/chromium"}: run \`npx playwright install chromium\`, or point ORISO_PERF_CHROME at a Chromium binary`,
    );
  const work = mkdtempSync(join(tmpdir(), `oriso-perf-${name}-`));
  const wrapper = join(work, "chromium.sh");
  writeFileSync(
    wrapper,
    `#!/bin/sh\necho $$ > "${work}/pid"\nexec taskset -c ${cpuSet} "${chromePath}" "$@"\n`,
  );
  chmodSync(wrapper, 0o755);
  const browser = await chromium.launch({
    executablePath: wrapper,
    args: [
      "--no-sandbox",
      "--proxy-server=direct://",
      "--proxy-bypass-list=*",
      ...args,
    ],
  });
  const pid = Number(readFileSync(join(work, "pid"), "utf8"));
  return { browser, pid, work };
}
