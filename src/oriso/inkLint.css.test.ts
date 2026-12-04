/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The call's stylesheets under the app's two colour lint rules
 * (ORISO-Frontend#2618): no Träger fill drawn as text, icon or ring, and
 * every fill with its own ink. See src/oriso/theme/inkLint.ts.
 *
 * All of src/ is checked, upstream files included: their ORISO overrides
 * live there, and upstream rules that break a rule would break for a Träger
 * colour too. A deliberate exception takes
 * `/* ink-lint-ignore: <one-line reason> *\/` on the line before it.
 * `src/oriso-theme.css` (generated) and copied fixtures are skipped.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { lintInk } from "./theme/inkLint";

const stylesheets = (readdirSync("src", { recursive: true }) as string[])
  .filter(
    (file) =>
      file.endsWith(".css") &&
      file !== "oriso-theme.css" &&
      !file.includes("__fixtures__"),
  )
  .map((file) => `src/${file}`);

describe("the call's stylesheets keep the brand legible", () => {
  it("finds the stylesheets", () => {
    expect(stylesheets.length).toBeGreaterThan(30);
  });

  it.each(stylesheets)("%s", (path) => {
    const findings = lintInk(readFileSync(path, "utf8")).map(
      (f) => `${path}:${f.line} ${f.rule} [${f.selector}] ${f.message}`,
    );
    expect(findings).toEqual([]);
  });
});
