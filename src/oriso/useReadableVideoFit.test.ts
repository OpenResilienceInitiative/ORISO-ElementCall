/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type SyntheticEvent } from "react";
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { useReadableVideoFit } from "./useReadableVideoFit";

type Options = Parameters<typeof useReadableVideoFit>[0];

const landscape = { width: 1600, height: 900 };
const camera = { sid: "camera" };

function setup(initial: Partial<Options> = {}): {
  fit: () => string;
  renders: () => number;
  sendPicture: (width: number, height: number) => void;
  update: (next: Partial<Options>) => void;
} {
  let count = 0;
  let props: Options = {
    requested: "cover",
    enabled: true,
    tile: landscape,
    track: camera,
    ...initial,
  };
  const { result, rerender } = renderHook(
    (options: Options) => {
      count++;
      return useReadableVideoFit(options);
    },
    { initialProps: props },
  );
  return {
    fit: () => result.current.fit,
    renders: () => count,
    sendPicture: (width, height): void =>
      act(() =>
        result.current.onVideoSize({
          currentTarget: { videoWidth: width, videoHeight: height },
        } as SyntheticEvent<HTMLVideoElement>),
      ),
    update: (next): void => {
      props = { ...props, ...next };
      rerender(props);
    },
  };
}

describe("useReadableVideoFit", () => {
  it("shows an upright phone whole once its shape is known", () => {
    const tile = setup();
    expect(tile.fit()).toBe("cover");
    tile.sendPicture(720, 1280);
    expect(tile.fit()).toBe("contain");
  });

  it("does not re-render for a simulcast layer of the same shape", () => {
    const tile = setup();
    tile.sendPicture(720, 1280);
    const settled = tile.renders();
    tile.sendPicture(360, 640);
    tile.sendPicture(180, 320);
    expect(tile.renders()).toBe(settled);
    expect(tile.fit()).toBe("contain");
  });

  it("forgets the shape when the track changes", () => {
    const tile = setup();
    tile.sendPicture(720, 1280);
    expect(tile.fit()).toBe("contain");
    tile.update({ track: { sid: "another camera" } });
    expect(tile.fit()).toBe("cover");
    tile.sendPicture(720, 1280);
    expect(tile.fit()).toBe("contain");
    // And back: the first track's shape is measured again, not remembered.
    tile.update({ track: camera });
    expect(tile.fit()).toBe("cover");
    tile.sendPicture(720, 1280);
    expect(tile.fit()).toBe("contain");
  });

  it("keeps the requested fit when it is switched off", () => {
    const tile = setup({ enabled: false });
    tile.sendPicture(720, 1280);
    expect(tile.fit()).toBe("cover");
  });

  it("keeps a requested contain", () => {
    const tile = setup({ requested: "contain" });
    tile.sendPicture(1280, 720);
    expect(tile.fit()).toBe("contain");
  });

  it("does not flip back and forth while the tile is resized around the limit", () => {
    const tile = setup();
    tile.sendPicture(720, 1280);
    // 0.56 in a 0.9 tile keeps 62%: over the 60% limit, but it was whole.
    tile.update({ tile: { width: 900, height: 1000 } });
    expect(tile.fit()).toBe("contain");
    // 70%: past the band, cropped.
    tile.update({ tile: { width: 800, height: 1000 } });
    expect(tile.fit()).toBe("cover");
    // Back to 62%: it was cropped, and stays cropped.
    tile.update({ tile: { width: 900, height: 1000 } });
    expect(tile.fit()).toBe("cover");
    // Under the limit: whole again.
    tile.update({ tile: { width: 1000, height: 1000 } });
    expect(tile.fit()).toBe("contain");
  });
});
