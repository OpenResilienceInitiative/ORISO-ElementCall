/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * "Namen & Symbole" lives in the settings, not in the call menu (Frank,
 * 12 Nov, ORISO-Frontend#2233), and the capsule is the default.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { OrisoNameStyleSetting } from "./OrisoNameStyleSetting";
import { NAME_STYLE_KEY } from "./nameStyle";
import { NAME_SIZE_KEY, readNameSize } from "./nameSize";
import { PreferencesSettingsTab } from "../settings/PreferencesSettingsTab";

afterEach(() => {
  localStorage.removeItem(NAME_STYLE_KEY);
  localStorage.removeItem(NAME_SIZE_KEY);
});

describe("Namen & Symbole in the settings", () => {
  it("starts on the capsule, listed first as the default", () => {
    render(<OrisoNameStyleSetting />);
    const radios = screen
      .getAllByRole("radio")
      .filter((r) => r.dataset.nameStyle);
    expect(radios.map((r) => r.dataset.nameStyle)).toEqual([
      "popout",
      "dezent",
    ]);
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    expect(radios[1]).toHaveAttribute("aria-checked", "false");
  });

  it("saves the choice for the next call", () => {
    render(<OrisoNameStyleSetting />);
    fireEvent.click(screen.getAllByRole("radio")[1]);
    expect(localStorage.getItem(NAME_STYLE_KEY)).toBe("dezent");
    expect(screen.getAllByRole("radio")[1]).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("is part of the preferences in the ORISO design only", () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={["/room/#?orisoDesign=true"]}>
        <PreferencesSettingsTab />
      </MemoryRouter>,
    );
    expect(screen.getByTestId("oriso-name-style-setting")).toBeTruthy();
    unmount();
    render(
      <MemoryRouter initialEntries={["/room/#?widgetId=w"]}>
        <PreferencesSettingsTab />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId("oriso-name-style-setting")).toBeNull();
  });
});

/*
 * The names' size (Frank, 8 Dec 2026, #245): "teilweise auch sehr klein",
 * so people choose it, like the capsule, in the preferences.
 */
describe("Namensgröße in the settings", () => {
  const sizes = (): HTMLElement[] =>
    screen.getAllByRole("radio").filter((r) => r.dataset.nameSize);

  it("offers normal, large and very large, starting on normal", () => {
    render(<OrisoNameStyleSetting />);
    expect(sizes().map((r) => r.dataset.nameSize)).toEqual([
      "normal",
      "gross",
      "sehrGross",
    ]);
    expect(sizes()[0]).toHaveAttribute("aria-checked", "true");
  });

  it("saves the size for the next call", () => {
    render(<OrisoNameStyleSetting />);
    fireEvent.click(sizes()[2]);
    expect(localStorage.getItem(NAME_SIZE_KEY)).toBe("sehrGross");
    expect(sizes()[2]).toHaveAttribute("aria-checked", "true");
    expect(sizes()[0]).toHaveAttribute("aria-checked", "false");
  });

  it("reads anything it does not know as normal", () => {
    expect(readNameSize(null)).toBe("normal");
    expect(readNameSize("riesig")).toBe("normal");
    expect(readNameSize("gross")).toBe("gross");
  });
});
