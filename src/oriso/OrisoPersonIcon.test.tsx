/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

import { OrisoPersonIcon } from "./OrisoPersonIcon";
import { resetArtworkCache } from "./artwork";
import { fallbackIdentity, type OrisoIdentity } from "./identity";

const FOX: OrisoIdentity = {
  kind: "animal",
  file: "fox.svg",
  bg: "#165e83",
  ink: "#ffffff",
  name: "ruhiger Fuchs Mika",
};

const SVG =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">' +
  '<path d="M0 0h10v10H0z"/></svg>';

beforeEach(() => resetArtworkCache());
afterEach(() => vi.restoreAllMocks());

/* ADR 0001: drawing, then letters, never an empty circle. */
describe("a person's small icon", () => {
  it("shows the animal once the host's drawing is there", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(SVG, { headers: { "content-type": "image/svg+xml" } }),
    );
    render(
      <OrisoPersonIcon
        identity={FOX}
        size={36}
        parentUrl="https://oriso.test"
      />,
    );
    const art = await screen.findByTestId("oriso-person-artwork");
    expect(art.getAttribute("width")).toBe("24");
    expect(screen.queryByTestId("oriso-person-letters")).toBeNull();
  });

  it("shows letters while the drawing is not there, and if it never comes", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    render(
      <OrisoPersonIcon
        identity={FOX}
        size={36}
        parentUrl="https://oriso.test"
      />,
    );
    expect(screen.getByTestId("oriso-person-letters").textContent).toBe("FM");
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.getByTestId("oriso-person-letters").textContent).toBe("FM");
  });

  it("gives somebody who published nothing letters, never their login name's", () => {
    render(
      <OrisoPersonIcon
        identity={fallbackIdentity(
          "@hugo.simpson_at_example:oriso.org",
          "hugo.simpson_at_example",
        )}
        size={26}
        parentUrl={null}
      />,
    );
    const letters = screen.getByTestId("oriso-person-letters").textContent;
    expect(letters).not.toBe("HS");
    expect(letters).not.toBe("");
  });

  it("is in the person's colour and hidden from assistive tech", () => {
    render(<OrisoPersonIcon identity={FOX} size={36} parentUrl={null} />);
    const icon = screen.getByTestId("oriso-person-icon");
    expect(icon.style.background).toBe("rgb(22, 94, 131)");
    expect(icon.getAttribute("aria-hidden")).toBe("true");
  });
});
