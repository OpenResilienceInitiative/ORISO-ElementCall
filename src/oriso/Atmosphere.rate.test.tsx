/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** The host tells the backdrop how often to wake, and keeps that current. */
import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Atmosphere } from "./Atmosphere";

const realMatchMedia = window.matchMedia;
const realWidth = window.innerWidth;
let coarse = false;

const stubMatchMedia = (): void => {
  window.matchMedia = ((query: string) =>
    ({
      matches: coarse && query.includes("pointer: coarse"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as Partial<MediaQueryList> as MediaQueryList) as typeof window.matchMedia;
};

const setWidth = (w: number): void => {
  Object.defineProperty(window, "innerWidth", { value: w, configurable: true });
};

afterEach(() => {
  window.matchMedia = realMatchMedia;
  setWidth(realWidth);
  coarse = false;
});

describe("the backdrop's wake rate", () => {
  it("is set on the element from the device", () => {
    coarse = true;
    stubMatchMedia();
    setWidth(390);
    const { container } = render(<Atmosphere palette="fluss" />);
    expect(container.querySelector("oriso-pond")?.getAttribute("rate")).toBe(
      "2",
    );
  });

  it("follows the window when it is resized", () => {
    coarse = true;
    stubMatchMedia();
    setWidth(390);
    const { container } = render(<Atmosphere palette="fluss" />);
    const pond = container.querySelector("oriso-pond");
    coarse = false;
    setWidth(1440);
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(pond?.getAttribute("rate")).toBe("5");
  });
});
