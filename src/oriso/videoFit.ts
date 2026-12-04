/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * How a camera picture fills its tile.
 *
 * A tile crops its camera to fill the shape (`cover`). That suits a laptop
 * camera in a landscape tile: a 4:3 picture in a 16:9 tile loses a strip at
 * the top and bottom and nobody notices. A smartphone held upright sends a
 * 9:16 picture, and in the same landscape tile `cover` keeps only about a
 * third of it — the counsellor sees a forehead and a nose instead of a face.
 *
 * So when cropping would throw away most of the picture, the whole picture is
 * shown instead (`contain`), with the stage visible beside it.
 */

/** Below this share of the picture left visible, cropping is too much. */
export const MIN_VISIBLE_SHARE = 0.6;

export interface Size {
  width: number;
  height: number;
}

/** Share of the picture that stays visible when it covers the tile (0..1). */
export function visibleShareWhenCovering(video: Size, tile: Size): number {
  if (
    !(video.width > 0 && video.height > 0 && tile.width > 0 && tile.height > 0)
  ) {
    return 1;
  }
  const videoAspect = video.width / video.height;
  const tileAspect = tile.width / tile.height;
  return Math.min(videoAspect, tileAspect) / Math.max(videoAspect, tileAspect);
}

/**
 * The fit to use: the requested one, except that a `cover` which would leave
 * less than {@link MIN_VISIBLE_SHARE} of the picture visible — typically an
 * upright phone in a landscape tile, or a landscape camera in a tall phone
 * tile — becomes `contain`. Unknown sizes keep the requested fit.
 */
export function readableVideoFit(
  requested: "cover" | "contain",
  video: Size | undefined,
  tile: Size,
): "cover" | "contain" {
  if (requested === "contain" || video === undefined) return requested;
  return visibleShareWhenCovering(video, tile) < MIN_VISIBLE_SHARE
    ? "contain"
    : "cover";
}
