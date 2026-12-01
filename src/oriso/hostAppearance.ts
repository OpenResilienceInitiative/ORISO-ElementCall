/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Whether the call takes the person's own light/dark and contrast choice
 * from the host (`theme=` on the URL, `ThemeChange` later).
 *
 * Every call in the ORISO design does: the 1:1, the Kreis and the group,
 * audio and video alike. Until ORISO-Frontend#1134 (Frank, 30 Nov) only the
 * single video call did, so a person in dark mode got a dark 1:1 but a light
 * group call. The conversation type and the call intent no longer take part
 * in this decision; they still decide the arrangement, never the scheme.
 */
export function followsHostAppearance(orisoDesign: boolean): boolean {
  return orisoDesign;
}

/**
 * The header's tone. Following the host it is the person's scheme; outside
 * the ORISO design (a plain Element Call embedding) the earlier fixed tones
 * stay: dark over a video stage, light over the atmosphere.
 */
export function orisoHeaderTone(
  follows: boolean,
  scheme: "light" | "dark",
  videoOneOnOne: boolean,
): "light" | "dark" {
  if (follows) return scheme;
  return videoOneOnOne ? "dark" : "light";
}
