/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * The video 1:1's docked notes (Schmierzettel, #112).
 *
 * The card used to be a fixed 312px. On a desktop window that left the type
 * buttons cut to "Fr…" and a narrow strip to write in, while the stage beside
 * it had plenty to spare. It now grows with the window: 312px on a small
 * laptop, up to 440px on a wide screen, and the stage keeps at least about
 * 70% of the width at every size.
 */
export const VIDEO_NOTES_MIN_WIDTH = 312;
export const VIDEO_NOTES_MAX_WIDTH = 440;
const WINDOW_SHARE = 0.28;

export function videoNotesWidth(windowWidth: number): number {
  return Math.round(
    Math.min(
      VIDEO_NOTES_MAX_WIDTH,
      Math.max(VIDEO_NOTES_MIN_WIDTH, windowWidth * WINDOW_SHARE),
    ),
  );
}
