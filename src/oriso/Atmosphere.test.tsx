/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ATMOSPHERE_NAMES, Atmosphere } from "./Atmosphere";
import {
  clearCpuConstrained,
  cpuConstrained$,
  markCpuConstrained,
} from "../state/cpuPressure";

afterEach(clearCpuConstrained);

const scene = (container: HTMLElement): HTMLElement =>
  container.querySelector("oriso-scene")!;

describe("the backdrop behind a group call", () => {
  it.each([
    ["lichtung", "wald", "light"],
    ["lagerfeuer", "wald", "dark"],
    ["wolken", "himmel", "light"],
    ["sterne", "himmel", "dark"],
  ] as const)("draws %s as %s by %s", (palette, place, tone) => {
    const { container } = render(<Atmosphere palette={palette} />);
    expect(scene(container).getAttribute("scene")).toBe(place);
    expect(scene(container).getAttribute("tone")).toBe(tone);
  });

  it("covers every motif there is", () => {
    expect([...ATMOSPHERE_NAMES].sort()).toEqual(
      ["lagerfeuer", "lichtung", "sterne", "wolken"].sort(),
    );
  });

  it("passes on what decides how lively it may be", () => {
    const { container } = render(
      <Atmosphere
        palette="lichtung"
        people={5}
        layout="kreis"
        device="phone"
      />,
    );
    const el = scene(container);
    expect(el.getAttribute("people")).toBe("5");
    expect(el.getAttribute("layout")).toBe("kreis");
    expect(el.getAttribute("device")).toBe("phone");
    expect(el.getAttribute("aria-hidden")).toBe("true");
  });

  it("changes motif and head count on the same element, without a remount", () => {
    const { container, rerender } = render(
      <Atmosphere palette="lichtung" people={3} />,
    );
    const first = scene(container);
    rerender(<Atmosphere palette="sterne" people={4} />);
    expect(scene(container)).toBe(first);
    expect(first.getAttribute("scene")).toBe("himmel");
    expect(first.getAttribute("people")).toBe("4");
  });

  it("holds still for good once LiveKit reports the encoder starved of CPU", () => {
    const { container } = render(<Atmosphere palette="lichtung" />);
    expect(scene(container).hasAttribute("overloaded")).toBe(false);
    act(() => markCpuConstrained());
    expect(scene(container).hasAttribute("overloaded")).toBe(true);
    // There is no "relaxed" event: a second report changes nothing.
    act(() => markCpuConstrained());
    expect(cpuConstrained$.value).toBe(true);
  });
});
