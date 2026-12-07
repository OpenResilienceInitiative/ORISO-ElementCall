/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import "./orisoScene.js";

/*
 * The rule that decides how lively the backdrop may be. jsdom has no 2D
 * canvas, so nothing is painted here; the element still decides its level,
 * which is what is under test. WebGL answers as a hardware GPU unless a case
 * says otherwise with the `no-gpu` attribute.
 *
 * The test setup installs a second jsdom window over the first, and the
 * module registered the element in the realm its globals came from; so the
 * element is made with its own constructor and lives in that realm's
 * document.
 */
type Scene = HTMLElement & { lod: number };

const Ctor = customElements.get("oriso-scene")!;
const realm = (new Ctor() as HTMLElement).ownerDocument;
// The module makes its canvases with the global `document`, which belongs
// to the other window: stub the canvas of every window in play.
const canvases = [
  ...new Set([
    HTMLCanvasElement.prototype,
    realm.defaultView!.HTMLCanvasElement.prototype,
    document.defaultView!.HTMLCanvasElement.prototype,
  ]),
];
const realGetContext = canvases.map((c) => c.getContext);
const hardwareGl = {
  getExtension: (name: string): object | null =>
    name === "WEBGL_debug_renderer_info"
      ? { UNMASKED_RENDERER_WEBGL: 0x9246 }
      : name === "WEBGL_lose_context"
        ? { loseContext: (): void => {} }
        : null,
  getParameter: (): string => "ANGLE (Intel, Mesa Intel UHD Graphics)",
};

beforeAll(() => {
  for (const c of canvases)
    c.getContext = function (type: string) {
      return type === "webgl" ? hardwareGl : null;
    } as typeof c.getContext;
});
afterAll(() => {
  canvases.forEach((c, i) => (c.getContext = realGetContext[i]));
});
afterEach(() => realm.body.replaceChildren());

const make = (attributes: Record<string, string>): Scene => {
  const el = new Ctor() as Scene;
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  return el;
};

const levelFor = (attributes: Record<string, string>): number => {
  const el = make({ scene: "wald", tone: "light", ...attributes });
  realm.body.append(el);
  return el.lod;
};

describe("how lively the backdrop may be", () => {
  it("is full for two people in the circle on a desktop with a GPU", () => {
    expect(levelFor({ people: "2", layout: "kreis", device: "desktop" })).toBe(
      3,
    );
  });

  it.each([
    ["four people", { people: "4", layout: "kreis" }, 2],
    ["five people and more", { people: "5", layout: "kreis" }, 1],
    ["the Felder", { people: "3", layout: "felder" }, 2],
    ["the Kacheln", { people: "3", layout: "kacheln" }, 1],
    ["the spotlight", { people: "3", layout: "spotlight" }, 1],
    ["a phone", { people: "2", layout: "kreis", device: "phone" }, 1],
    ["no GPU", { people: "2", layout: "kreis", "no-gpu": "" }, 2],
    [
      "a carrier's ceiling",
      { people: "2", layout: "kreis", intensity: "1" },
      1,
    ],
  ])("gets calmer with %s", (_, attributes, level) => {
    expect(levelFor(attributes)).toBe(level);
  });

  it.each([
    ["the call reports CPU pressure", { overloaded: "" }],
    ["the person asked for less motion", { "reduced-motion": "" }],
  ])("stands still when %s", (_, attributes) => {
    expect(levelFor({ people: "2", layout: "kreis", ...attributes })).toBe(0);
  });

  it("takes the strictest of all reasons", () => {
    expect(
      levelFor({
        people: "4",
        layout: "kacheln",
        device: "phone",
        "no-gpu": "",
      }),
    ).toBe(1);
  });

  it("follows a changed head count while the call runs", () => {
    const el = make({ people: "3", layout: "kreis" });
    realm.body.append(el);
    expect(el.lod).toBe(3);
    el.setAttribute("people", "6");
    expect(el.lod).toBe(1);
  });

  it("treats a level that is not a number as no setting", () => {
    expect(levelFor({ people: "2", layout: "kreis", lod: "x" })).toBe(3);
    expect(levelFor({ people: "2", layout: "kreis", intensity: "x" })).toBe(3);
    expect(levelFor({ people: "2", layout: "kreis", lod: "0" })).toBe(0);
  });

  it("says why it chose its level", () => {
    const el = make({ people: "5", layout: "kacheln" });
    let reasons: string[] = [];
    el.addEventListener("lodchange", (e) => {
      reasons = (e as CustomEvent<{ reasons: string[] }>).detail.reasons;
    });
    realm.body.append(el);
    expect(reasons.length).toBeGreaterThan(0);
  });
});
