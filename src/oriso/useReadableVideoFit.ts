/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type SyntheticEvent, useCallback, useState } from "react";

import { readableVideoFit, type Size, videoAspectOf } from "./videoFit";

type Fit = "cover" | "contain";

interface Options {
  /** The fit the tile was asked for. */
  requested: Fit;
  /**
   * Whether this tile takes part at all: an ORISO rectangle. Round forms and
   * upstream's tiles keep the requested fit untouched.
   */
  enabled: boolean;
  tile: Size;
  /**
   * The track whose picture this is (any stable identity). A shape measured
   * on another track is forgotten, not carried over.
   */
  track: unknown;
}

interface Measured {
  track: unknown;
  /** Width over height, two decimals (`videoAspectOf`). */
  aspect: number | undefined;
  /** What that picture was last shown as, for the hysteresis. */
  fit: Fit | undefined;
}

/**
 * The fit a tile's camera is actually shown with (`readableVideoFit`).
 *
 * An upright smartphone sends a tall picture. Cropped into a landscape stage
 * it shows a forehead and a nose, so there it is shown whole instead. The
 * shape comes from the `<video>` itself — pass `onVideoSize` to its
 * `onLoadedMetadata` and `onResize` — and follows a phone turned mid-call.
 */
export function useReadableVideoFit({
  requested,
  enabled,
  tile,
  track,
}: Options): {
  fit: Fit;
  onVideoSize: (event: SyntheticEvent<HTMLVideoElement>) => void;
} {
  const [measured, setMeasured] = useState<Measured>({
    track,
    aspect: undefined,
    fit: undefined,
  });
  // Another track: its shape is not known yet.
  const current =
    measured.track === track
      ? measured
      : { track, aspect: undefined, fit: undefined };

  // Only the shape is kept, not the pixels: a simulcast layer change resizes
  // the picture without changing its shape, and must not re-render the tile.
  const knownAspect = current.aspect;
  const onVideoSize = useCallback(
    (event: SyntheticEvent<HTMLVideoElement>) => {
      const { videoWidth: width, videoHeight: height } = event.currentTarget;
      const aspect = videoAspectOf({ width, height });
      if (aspect === knownAspect) return;
      setMeasured((was) => ({
        track,
        aspect,
        fit: was.track === track ? was.fit : undefined,
      }));
    },
    [track, knownAspect],
  );

  const fit = enabled
    ? readableVideoFit(requested, current.aspect, tile, current.fit)
    : requested;
  // Remembered for the hysteresis; React re-renders at once, before paint.
  const remembered = enabled ? fit : undefined;
  if (current !== measured || current.fit !== remembered) {
    setMeasured({ ...current, fit: remembered });
  }

  return { fit, onVideoSize };
}
