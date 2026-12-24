/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The "media access blocked" banner must be readable in every ORISO theme.
 * Frank, 4 Dec, on an iPhone: its words were magenta on magenta.
 * Asserted on the stylesheets: jsdom paints nothing.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { computeOrisoPalette } from "../oriso/theme/orisoScheme";

const strip = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");
const view = strip(readFileSync("src/room/InCallView.module.css", "utf8"));
const theme = strip(readFileSync("src/oriso-theme.css", "utf8"));

const channel = (value: number): number => {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};
const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

describe("the media error banner", () => {
  const banner = /\.mediaError\s*\{([^}]*)\}/.exec(view)?.[1] ?? "";
  // Following a Träger the ink is --m3-on-error; without one the fallback.
  const text =
    /(?:^|[\s;])color:\s*var\(--m3-on-error,\s*var\((--[\w-]+)\)\)/.exec(
      banner,
    )?.[1];
  const background = /background:\s*var\((--[\w-]+)\)/.exec(banner)?.[1];

  it("names a text and a background colour of the theme", () => {
    expect(text).toBeDefined();
    expect(background).toBeDefined();
  });

  it("is readable (4.5:1) in every theme", () => {
    const blocks = [...theme.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map((m) => [m[1].trim(), m[2]] as const)
      .filter(([, body]) => body.includes(`${background}:`));
    expect(blocks.length).toBeGreaterThanOrEqual(6);
    for (const [selector, body] of blocks) {
      const read = (token?: string): string =>
        new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})`).exec(body)?.[1] ?? "";
      const ratio = contrast(read(text), read(background));
      expect(ratio, selector).toBeGreaterThanOrEqual(4.5);
    }
  });

  // The fill follows the host as --m3-error, so the ink must be that fill's
  // own: the brand's ink is dark for a light Träger colour.
  it.each(["#cc0000", "#ffcc00", "#00a3a3", "#7bd389"])(
    "is readable under the Träger colour %s",
    (primary) => {
      for (const scheme of ["light", "dark"] as const)
        for (const level of ["standard", "medium", "high"] as const) {
          const { tokens } = computeOrisoPalette({ primary }, scheme, level);
          expect(
            contrast(tokens["--m3-on-error"], tokens["--m3-error"]),
          ).toBeGreaterThanOrEqual(4.5);
        }
    },
  );
});
