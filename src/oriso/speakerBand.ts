/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type StageView } from "./ViewSwitcher";
import { kreisCentreNamesSpeaker } from "./kreis";
import { type SpotlightSide, stageBesideSpotlight } from "./spotlightRoom";

/**
 * Where the wave band with the speaker's name goes (R27, design 5b).
 *
 * - `"header"`: condensed into the middle of the desktop header — the same
 *   bars and name in one 40px line, so the stage keeps its height and the
 *   band covers no face and no part of the bar.
 * - `"pip"`: a slim line above the one form of the minimised call, which
 *   has no header to put it in.
 * - `null`: not drawn.
 */
export type SpeakerBandPlace = "header" | "pip" | null;

/** The pip line's height and its margin above, which the form gives up. */
export const PIP_BAND_BLOCK = 32 + 6;

export interface SpeakerBandInput {
  /** The ORISO design is on. */
  enabled: boolean;
  /** The call is minimised to its picture-in-picture (`layout.type`). */
  pip: boolean;
  /** The ORISO header is drawn (controls shown, not in pip). */
  headerShown: boolean;
  /** A phone's full screen (compact header). */
  mobile: boolean;
  view: StageView;
  /** The Kreis's centre is big enough to say who speaks itself. */
  kreisNamesSpeaker: boolean;
  /**
   * I am the only person in the call (#210). Then the band could only ever
   * name me — "Beratung spricht" to the counsellor waiting for the guest.
   */
  alone?: boolean;
}

/**
 * Who is speaking is shown in every view, the minimised call included —
 * once there is somebody else to speak (#210).
 *
 * The one exception is a desktop Kreis whose centre already reads
 * "Susanne P. spricht" in the middle of the circle: the header saying the
 * same sentence again, a hand's width above it, is noise. Where the centre is
 * too small for the name — or is left out — the band is back. A phone keeps
 * its band in the Kreis too, because there the band is part of the header in
 * every view (5b) and the centre is mostly too small for a name anyway.
 */
export function speakerBandPlace(input: SpeakerBandInput): SpeakerBandPlace {
  if (!input.enabled) return null;
  // Waiting alone there is nobody else to name (#210); the stage says what
  // the person is waiting for instead.
  if (input.alone === true) return null;
  if (input.pip) return "pip";
  if (!input.headerShown) return null;
  /*
   * A phone in full screen draws no band (Frank, 3 Dec): the stage says who
   * speaks itself — the seam, the halos — and the band took a third of a
   * small screen. It stays where the stage is too small to say it: the
   * minimised call (`pip`, above).
   */
  if (input.mobile) return null;
  if (input.view === "kreis" && input.kreisNamesSpeaker) return null;
  return "header";
}

/**
 * Whether the Kreis's centre names the speaker, on the stage it really gets.
 *
 * Nothing shared: the centre names the speaker where it is big enough
 * (`kreisCentreNamesSpeaker`). A shared screen (B11) takes the Kreis's own
 * stage and the grove draws no centre beside it, so then the header must
 * name the speaker, however big the grid is (review on #252).
 */
export function kreisNamesSpeakerBeside(
  grid: { width: number; height: number },
  spotlight: SpotlightSide,
): boolean {
  if (spotlight !== null) return false;
  return kreisCentreNamesSpeaker(
    stageBesideSpotlight(grid.width, grid.height, spotlight),
  );
}
