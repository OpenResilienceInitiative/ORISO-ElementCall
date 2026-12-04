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
 * So in that one case — a picture TALLER in shape than its tile, of which
 * cropping would throw away most — the whole picture is shown instead
 * (`contain`), with the stage visible beside it.
 *
 * The other way round stays as it always was: a landscape laptop camera in a
 * tall phone tile is cropped at the sides and keeps filling the tile.
 */

/** Below this share of the picture left visible, cropping is too much. */
export const MIN_VISIBLE_SHARE = 0.6;

/**
 * Once shown whole, the picture is cropped again only when cropping would
 * keep this much more than {@link MIN_VISIBLE_SHARE}: a tile resized around
 * the limit does not flip back and forth.
 */
export const VISIBLE_SHARE_HYSTERESIS = 0.05;

export interface Size {
  width: number;
  height: number;
}

/**
 * A picture's shape, width over height, to two decimals: 0.56 for an upright
 * 9:16 phone, 1.78 for a laptop. Undefined while the size is unknown. Rounded
 * so that a simulcast layer change (1280x720 to 640x360) is the same shape.
 */
export function videoAspectOf(video: Size): number | undefined {
  if (!(video.width > 0 && video.height > 0)) return undefined;
  return Math.round((video.width / video.height) * 100) / 100;
}

/** Share of the picture that stays visible when it covers the tile (0..1). */
export function visibleShareWhenCovering(
  videoAspect: number,
  tile: Size,
): number {
  if (!(videoAspect > 0 && tile.width > 0 && tile.height > 0)) return 1;
  const tileAspect = tile.width / tile.height;
  return Math.min(videoAspect, tileAspect) / Math.max(videoAspect, tileAspect);
}

/**
 * The fit to use: the requested one, except that a `cover` of a picture
 * taller in shape than its tile (an upright phone in a wider tile) which
 * would leave less than {@link MIN_VISIBLE_SHARE} of it visible becomes
 * `contain`. A picture wider in shape than its tile is always cropped as
 * requested. An unknown shape keeps the requested fit.
 *
 * `previous` is what this picture was last shown as; with `contain` the
 * limit is raised by {@link VISIBLE_SHARE_HYSTERESIS}.
 */
export function readableVideoFit(
  requested: "cover" | "contain",
  videoAspect: number | undefined,
  tile: Size,
  previous?: "cover" | "contain",
): "cover" | "contain" {
  if (requested === "contain" || videoAspect === undefined) return requested;
  if (!(tile.width > 0 && tile.height > 0)) return requested;
  if (videoAspect >= tile.width / tile.height) return "cover";
  const limit =
    previous === "contain"
      ? MIN_VISIBLE_SHARE + VISIBLE_SHARE_HYSTERESIS
      : MIN_VISIBLE_SHARE;
  return visibleShareWhenCovering(videoAspect, tile) < limit
    ? "contain"
    : "cover";
}
