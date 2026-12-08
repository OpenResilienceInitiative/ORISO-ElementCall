/*
Copyright 2026 ORISO

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

/*
 * #237: index.html paints the call's canvas before any stylesheet or script
 * of the app has loaded, so a dark call no longer opens on a white page.
 * Its two colours are copies of `--cpd-color-bg-canvas-default`; this keeps
 * them equal to the theme, and runs the inline script as the page would.
 */
const html = readFileSync(resolve(__dirname, "../index.html"), "utf8");
const theme = readFileSync(resolve(__dirname, "oriso-theme.css"), "utf8");
const canvasScript = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map((m) => m[1])
  .find((body) => body.includes("colorScheme"));

const canvasTokens = [
  ...theme.matchAll(/--cpd-color-bg-canvas-default:\s*(#[0-9a-f]{6})/gi),
].map((m) => m[1].toLowerCase());

const runWith = (
  hash: string,
  search = "",
): { colorScheme: string; backgroundColor: string } => {
  const style = { colorScheme: "", backgroundColor: "" };
  runInNewContext(canvasScript!, {
    window: { location: { hash, search } },
    document: { documentElement: { style } },
    URLSearchParams,
  });
  return style;
};

describe("index.html canvas", () => {
  it("uses the theme's own canvas colours", () => {
    expect(canvasScript).toBeDefined();
    const light = canvasTokens[0];
    const dark = canvasTokens[1];
    expect(light).toBe("#fcf9f9");
    expect(dark).toBe("#131314");
    expect(canvasScript).toContain(`"${light}"`);
    expect(canvasScript).toContain(`"${dark}"`);
  });

  it.each([
    ["#?theme=dark&roomId=x", "dark", "#131314"],
    ["#?roomId=x&theme=dark-high-contrast", "dark", "#131314"],
    ["#?theme=light-medium-contrast", "light", "#fcf9f9"],
    ["#?theme=light", "light", "#fcf9f9"],
    // Element Call's own default without a theme is dark (useTheme).
    ["#?roomId=x", "dark", "#131314"],
    ["", "dark", "#131314"],
  ])("reads %s as %s", (hash, scheme, colour) => {
    expect(runWith(hash)).toEqual({
      colorScheme: scheme,
      backgroundColor: colour,
    });
  });

  it("falls back to the query string, as getUrlParams does", () => {
    expect(runWith("", "?theme=light").colorScheme).toBe("light");
  });
});
