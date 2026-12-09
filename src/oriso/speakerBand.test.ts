/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
  kreisNamesSpeakerBeside,
  type SpeakerBandInput,
  speakerBandPlace,
} from "./speakerBand";
import { KREIS_CENTRE_TEXT_MIN, kreisPlan } from "./kreis";
import { stageBesideSpotlight } from "./spotlightRoom";
import { type StageView } from "./ViewSwitcher";

const desktop: SpeakerBandInput = {
  enabled: true,
  pip: false,
  headerShown: true,
  mobile: false,
  view: "hain",
  kreisNamesSpeaker: false,
};

const ALL_VIEWS: StageView[] = [
  "kreis",
  "hain",
  "felder",
  "kacheln",
  "spotlight",
  "einzelgespraech",
];

describe("where the speaker band goes (R27)", () => {
  it("is not drawn on a phone in full screen, in any view (Frank, 3 Dec)", () => {
    // The stage says who speaks; the band took a third of a small screen.
    for (const view of ALL_VIEWS)
      expect(speakerBandPlace({ ...desktop, mobile: true, view })).toBeNull();
  });

  it("sits in the desktop header, condensed, in every view but a Kreis that names the speaker", () => {
    for (const view of ALL_VIEWS.filter((v) => v !== "kreis"))
      expect(speakerBandPlace({ ...desktop, view })).toBe("header");
    // The Kreis's centre already says "Susanne P. spricht" in the middle of
    // the circle; the same sentence in the header would say it twice.
    expect(
      speakerBandPlace({ ...desktop, view: "kreis", kreisNamesSpeaker: true }),
    ).toBeNull();
    // A centre too small for the name (or left out) leaves it to the band.
    expect(
      speakerBandPlace({ ...desktop, view: "kreis", kreisNamesSpeaker: false }),
    ).toBe("header");
  });

  it("is in the minimised call (pip), where there is no header", () => {
    expect(
      speakerBandPlace({ ...desktop, pip: true, headerShown: false }),
    ).toBe("pip");
    expect(
      speakerBandPlace({
        ...desktop,
        pip: true,
        headerShown: false,
        mobile: true,
      }),
    ).toBe("pip");
  });

  it("is not drawn without the ORISO design or without any call chrome", () => {
    expect(speakerBandPlace({ ...desktop, enabled: false })).toBeNull();
    expect(
      speakerBandPlace({ ...desktop, enabled: false, pip: true }),
    ).toBeNull();
    expect(speakerBandPlace({ ...desktop, headerShown: false })).toBeNull();
  });

  it("is not drawn while I wait alone, on any screen (#210)", () => {
    // It could only ever name me: "Beratung spricht" to the counsellor
    // waiting for the guest.
    for (const place of [
      { ...desktop, view: "einzelgespraech" as const },
      { ...desktop, mobile: true, view: "einzelgespraech" as const },
      { ...desktop, pip: true },
    ])
      expect(speakerBandPlace({ ...place, alone: true })).toBeNull();
    // And it is back once somebody else is there.
    expect(
      speakerBandPlace({
        ...desktop,
        view: "einzelgespraech",
        alone: false,
      }),
    ).toBe("header");
  });
});

describe("the Kreis beside a shared screen (#2233 review)", () => {
  // InCallView's grid at 1440x900 (header 72, bar 144).
  const GRID = { width: 1440, height: 684 };

  it("measures the centre on the stage the grove gives it, not the whole grid", () => {
    // The whole grid has room for "Susanne P. spricht" in the middle…
    expect(kreisNamesSpeakerBeside(GRID, null)).toBe(true);
    // …but a shared screen takes its band off the top or the bottom, the
    // centre shrinks below the name, and the header has to say it.
    for (const side of ["start", "end"] as const) {
      expect(kreisNamesSpeakerBeside(GRID, side)).toBe(false);
      expect(
        speakerBandPlace({
          ...desktop,
          view: "kreis",
          kreisNamesSpeaker: kreisNamesSpeakerBeside(GRID, side),
        }),
      ).toBe("header");
    }
  });

  it("leaves the name to the header while a screen is shared, on any grid (B11)", () => {
    // The grove draws a shared screen on the Kreis's own stage and no centre
    // beside it, so nothing on the stage says who speaks; a big grid used to
    // leave the name to that missing centre.
    const big = { width: 1920, height: 1080 };
    for (const side of ["start", "end"] as const) {
      expect(kreisNamesSpeakerBeside(big, side)).toBe(false);
      expect(
        speakerBandPlace({
          ...desktop,
          view: "kreis",
          kreisNamesSpeaker: kreisNamesSpeakerBeside(big, side),
        }),
      ).toBe("header");
    }
    // Nothing shared: the centre names the speaker as before.
    expect(kreisNamesSpeakerBeside(big, null)).toBe(true);
  });

  it.each([null, "start", "end"] as const)(
    "agrees with the centre the grove draws (%s)",
    (side) => {
      const { centre } = kreisPlan(
        6,
        stageBesideSpotlight(GRID.width, GRID.height, side),
      );
      expect(kreisNamesSpeakerBeside(GRID, side)).toBe(
        centre.size >= KREIS_CENTRE_TEXT_MIN,
      );
    },
  );
});
