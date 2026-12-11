/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { type FC, useState } from "react";

import { AtmospherePicker } from "./AtmospherePicker";
import { ATMOSPHERE_LOOKS, ATMOSPHERE_NAMES } from "./Atmosphere";
import {
  type AtmosphereChoice,
  DARK_ATMOSPHERES,
  readAtmosphereChoice,
  resolveAtmosphere,
} from "./atmosphereChoice";
import { readNameStyle } from "./nameStyle";

describe("the atmosphere a person chooses (S5)", () => {
  it("defaults to the carrier's motif", () => {
    expect(readAtmosphereChoice(null)).toBe("traeger");
    expect(readAtmosphereChoice("not-a-motif")).toBe("traeger");
    expect(resolveAtmosphere("traeger", "wolken")).toBe("wolken");
  });

  it("falls back to the clearing when the carrier set nothing usable", () => {
    expect(resolveAtmosphere("traeger", null)).toBe("lichtung");
    expect(resolveAtmosphere("traeger", "nonsense")).toBe("lichtung");
  });

  it("lets the person's own choice win over the carrier's", () => {
    expect(readAtmosphereChoice("sterne")).toBe("sterne");
    expect(resolveAtmosphere("sterne", "lichtung")).toBe("sterne");
  });

  it("gives the carrier's light motif the same place by night in dark mode (FE#1134)", () => {
    expect(resolveAtmosphere("traeger", "lichtung", "dark")).toBe("lagerfeuer");
    expect(resolveAtmosphere("traeger", "wolken", "dark")).toBe("sterne");
    expect(resolveAtmosphere("traeger", null, "dark")).toBe("lagerfeuer");
    expect(resolveAtmosphere("traeger", "wolken", "light")).toBe("wolken");
    expect(resolveAtmosphere("traeger", "wolken")).toBe("wolken");
  });

  it("keeps a dark carrier motif and the person's own choice in dark mode", () => {
    expect(resolveAtmosphere("traeger", "sterne", "dark")).toBe("sterne");
    expect(resolveAtmosphere("wolken", "lichtung", "dark")).toBe("wolken");
  });

  it("keeps a retired dark pond preset dark and lets light ones fall back", () => {
    // Stored by somebody, or set by a carrier, before the two places.
    expect(readAtmosphereChoice("nacht")).toBe("sterne");
    expect(readAtmosphereChoice("spirale")).toBe("sterne");
    expect(readAtmosphereChoice("fluss")).toBe("traeger");
    expect(resolveAtmosphere("traeger", "nacht")).toBe("sterne");
    expect(resolveAtmosphere("traeger", "fluss")).toBe("lichtung");
    expect(resolveAtmosphere("traeger", "lagerfeuer")).toBe("lagerfeuer");
  });

  it("lists exactly the motifs drawn by night as dark", () => {
    expect([...DARK_ATMOSPHERES].sort()).toEqual(
      ATMOSPHERE_NAMES.filter(
        (n) => ATMOSPHERE_LOOKS[n].tone === "dark",
      ).sort(),
    );
    expect([...DARK_ATMOSPHERES].sort()).toEqual(["lagerfeuer", "sterne"]);
  });

  it("reads the name style, capsule by default", () => {
    expect(readNameStyle(null)).toBe("popout");
    expect(readNameStyle("dezent")).toBe("dezent");
    expect(readNameStyle("x")).toBe("popout");
  });
});

const Harness: FC<{ onChoose: (c: AtmosphereChoice) => void }> = ({
  onChoose,
}) => {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<AtmosphereChoice>("traeger");
  return (
    <AtmospherePicker
      choice={choice}
      current={resolveAtmosphere(choice, "lichtung")}
      onChoose={(c) => {
        setChoice(c);
        onChoose(c);
      }}
      open={open}
      onOpenChange={setOpen}
    />
  );
};

describe("the atmosphere popover", () => {
  it("offers every motif and the carrier's, with the design's sentence", () => {
    render(<Harness onChoose={vi.fn()} />);
    fireEvent.click(screen.getByTestId("oriso-atmosphere-button"));
    const popover = screen.getByTestId("oriso-atmosphere-popover");
    expect(popover.querySelectorAll("[data-motif]")).toHaveLength(
      ATMOSPHERE_NAMES.length + 1,
    );
    expect(popover.textContent).toContain("You choose what does you good.");
    expect(
      popover
        .querySelector('[data-motif="traeger"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("chooses a motif and keeps the popover open to compare", () => {
    const onChoose = vi.fn();
    render(<Harness onChoose={onChoose} />);
    fireEvent.click(screen.getByTestId("oriso-atmosphere-button"));
    fireEvent.click(
      screen
        .getByTestId("oriso-atmosphere-popover")
        .querySelector('[data-motif="sterne"]')!,
    );
    expect(onChoose).toHaveBeenCalledWith("sterne");
    expect(
      screen
        .getByTestId("oriso-atmosphere-popover")
        .querySelector('[data-motif="sterne"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("closes on Escape and on a click elsewhere", () => {
    render(<Harness onChoose={vi.fn()} />);
    const button = screen.getByTestId("oriso-atmosphere-button");
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByTestId("oriso-atmosphere-popover"), {
      key: "Escape",
    });
    expect(screen.queryByTestId("oriso-atmosphere-popover")).toBeNull();
    fireEvent.click(button);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId("oriso-atmosphere-popover")).toBeNull();
  });
});
