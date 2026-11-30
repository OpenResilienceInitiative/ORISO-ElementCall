/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// @vitest-environment node

/**
 * The rendered call, measured (ORISO-Frontend#1134 / #2618): the real 1:1
 * and group views of the harness, in Chromium, for the default red, a
 * yellow and a blue Träger, light and dark, standard and high contrast.
 * Every label must reach 4.5:1 (large text 3:1) and every icon 3:1 against
 * what is really behind it (src/oriso/legibleText.ts).
 *
 * It needs a browser, so it runs on request only:
 *
 *   ORISO_RENDERED=1 yarn vitest run src/oriso/legibility.rendered.test.ts
 *
 * `PW_CHROMIUM` may point at an installed Chromium (as the other harness
 * scripts take it); otherwise Playwright's own is used.
 */
import { type Browser, chromium } from "@playwright/test";
import { type ViteDevServer, createServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type LegibilityReport } from "./legibleText";

const PAGES = {
  "1:1": "einzelCall.html?call=audio&header=1&waiting=1&invite=1",
  "1:1 menu": "einzelCall.html?call=audio&header=1&waiting=1&invite=1",
  group: "buehne.html?n=6&invite=1&notes=1",
  // The call audit's findings (FE#2618): the Kreis's disc and the raised
  // hand's time, the atmosphere popover, the failed-share toast and the
  // settings dialog, each in every scheme and Träger colour.
  "Kreis, hands":
    "buehne.html?n=6&call=audio&view=kreis&speaking=0&hand=2,4&muted=1,3",
  atmosphere: "buehne.html?n=6&call=audio&open=atmosphere",
  "share failed": "einzelCall.html?call=video&header=1&shareFailed=blocked",
  "settings, names": "settings.html?tab=preferences",
  "settings, devices": "settings.html?tab=audio",
} as const;

const BRANDS = ["a5000a", "f9a825", "1565c0"] as const;
const SCHEMES = ["light", "dark"] as const;
const CONTRASTS = ["standard", "high"] as const;

const cases = Object.entries(PAGES).flatMap(([page, query]) =>
  BRANDS.flatMap((brand) =>
    SCHEMES.flatMap((scheme) =>
      CONTRASTS.map((contrast) => ({ page, query, brand, scheme, contrast })),
    ),
  ),
);

describe.skipIf(process.env.ORISO_RENDERED !== "1")(
  "the rendered call keeps every label legible",
  () => {
    let server: ViteDevServer;
    let browser: Browser;
    let base: string;

    beforeAll(async () => {
      server = await createServer({
        configFile: "harness/vite.harness.config.ts",
        server: { port: 6260, strictPort: false },
        logLevel: "error",
      });
      await server.listen();
      base = server.resolvedUrls!.local[0];
      browser = await chromium.launch(
        process.env.PW_CHROMIUM
          ? { executablePath: process.env.PW_CHROMIUM }
          : {},
      );
    }, 60_000);

    afterAll(async () => {
      await browser?.close();
      await server?.close();
    });

    it.each(cases)(
      "$page, #$brand, $scheme, $contrast",
      async ({ page: name, query, brand, scheme, contrast }) => {
        const context = await browser.newContext({
          viewport: { width: 1280, height: 800 },
        });
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        const level = contrast === "high" ? "&contrast=high" : "";
        await page.goto(
          `${base}harness/${query}&scheme=${scheme}${level}#?orisoPrimary=${brand}`,
        );
        await page.waitForFunction(
          () =>
            "orisoLegibility" in window &&
            document.getElementById("oriso-brand-theme") !== null,
        );
        if (name === "1:1 menu") {
          await page.getByTestId("incall_menu").click();
        }
        // Fades and the atmosphere settle before anything is measured.
        await page.waitForTimeout(900);
        const report = await page.evaluate(() =>
          (
            window as unknown as { orisoLegibility: () => LegibilityReport }
          ).orisoLegibility(),
        );
        await context.close();
        expect(errors).toEqual([]);
        expect(report.measured).toBeGreaterThan(5);
        expect(report.illegible).toEqual([]);
      },
      30_000,
    );
  },
);
