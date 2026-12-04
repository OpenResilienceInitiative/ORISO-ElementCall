/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import {
  type TrackReference,
  type TrackReferencePlaceholder,
} from "@livekit/components-core";
import { LocalTrackPublication, Track } from "livekit-client";
import { TrackInfo } from "@livekit/protocol";
import { type ComponentProps } from "react";

import { MediaView } from "./MediaView";
import { EncryptionStatus } from "../state/MediaViewModel";
import { mockLocalParticipant } from "../utils/test";
import { HALO_ROOM_PX, haloFor, shapelessFaceSide } from "../oriso/halo";
import { type OrisoIdentity } from "../oriso/identity";
import { resetArtworkCache } from "../oriso/artwork";
import { OrisoStageContext } from "../oriso/useOrisoIdentities";
import { liftFor } from "../oriso/lift";

const participant = mockLocalParticipant({});
const placeholder: TrackReferencePlaceholder = {
  participant,
  source: Track.Source.Camera,
};
const track: TrackReference = {
  ...placeholder,
  publication: new LocalTrackPublication(
    Track.Kind.Video,
    new TrackInfo({ sid: "id", name: "name" }),
  ),
};

const base: ComponentProps<typeof MediaView> = {
  displayName: "ruhiger Fuchs 432",
  videoEnabled: true,
  videoFit: "cover",
  targetWidth: 300,
  targetHeight: 200,
  encryptionStatus: EncryptionStatus.Connecting,
  mirror: false,
  unencryptedWarning: false,
  video: track,
  userId: "@alice:example.com",
  mxcAvatarUrl: undefined,
  focusable: true,
};

const FOX: OrisoIdentity = {
  kind: "animal",
  file: "fox.svg",
  bg: "#165e83",
  ink: "#ffffff",
};

afterEach(() => {
  resetArtworkCache();
  vi.restoreAllMocks();
});

describe("without an identity, the tile is upstream's", () => {
  it("keeps the Matrix avatar and the plate behind it", () => {
    render(<MediaView {...base} />);
    expect(screen.getByTestId("videoTile").dataset.oriso).toBeUndefined();
    expect(screen.queryByTestId("oriso-face")).toBeNull();
  });

  it("still shows the video element the old way", () => {
    render(<MediaView {...base} />);
    // Upstream keeps the track mounted and toggles display, which is what
    // lets it switch without renegotiating. That must not change.
    expect(screen.getByTestId("video").style.display).toBe("block");
  });
});

describe("ORISO call mode", () => {
  const stage = { enabled: true, identities: new Map(), parentUrl: null };
  const identity: OrisoIdentity = {
    ...FOX,
    kind: "initials",
    file: undefined,
    initials: "F",
  };

  it("shows the participant symbol in an audio call even if a camera track is present", () => {
    render(
      <OrisoStageContext value={{ ...stage, audioOnly: true }}>
        <MediaView {...base} orisoIdentity={identity} />
      </OrisoStageContext>,
    );

    expect(screen.queryByTestId("video")).not.toBeInTheDocument();
    expect(screen.getByTestId("oriso-initials")).toHaveTextContent("F");
  });

  it("keeps the same rectangular video tile when the camera turns off", () => {
    const tile = (videoEnabled: boolean): React.ReactNode => (
      <OrisoStageContext value={{ ...stage, rectangular: true }}>
        <MediaView
          {...base}
          orisoIdentity={identity}
          videoEnabled={videoEnabled}
        />
      </OrisoStageContext>
    );
    const { rerender } = render(tile(true));

    const frame = screen.getByTestId("videoTile");
    expect(frame).toHaveAttribute("data-oriso-rectangular", "true");
    expect(screen.getByTestId("video")).toBeInTheDocument();

    rerender(tile(false));
    expect(screen.getByTestId("videoTile")).toBe(frame);
    expect(screen.queryByTestId("video")).not.toBeInTheDocument();
    expect(screen.getByTestId("oriso-initials")).toHaveTextContent("F");
  });

  it("takes my name out of my own small circle, keeping it for screen readers", () => {
    render(
      <OrisoStageContext value={{ ...stage, rectangular: true }}>
        <MediaView {...base} orisoIdentity={identity} orisoOwn />
      </OrisoStageContext>,
    );
    const tile = screen.getByTestId("videoTile");
    expect(tile).toHaveAttribute("data-oriso-round", "true");
    expect(tile).toHaveAttribute("data-oriso-own-circle", "true");
    expect(screen.getByTestId("name_tag")).toBeInTheDocument();
  });

  it("keeps the other person's name on their picture", () => {
    render(
      <OrisoStageContext value={{ ...stage, rectangular: true }}>
        <MediaView {...base} orisoIdentity={identity} />
      </OrisoStageContext>,
    );
    expect(screen.getByTestId("videoTile")).not.toHaveAttribute(
      "data-oriso-own-circle",
    );
  });

  it("rings whoever speaks on a rectangular tile, which has no halo", () => {
    const tile = (speaking: boolean): React.ReactNode => (
      <OrisoStageContext value={{ ...stage, rectangular: true }}>
        <MediaView
          {...base}
          orisoIdentity={identity}
          orisoSpeaking={speaking}
        />
      </OrisoStageContext>
    );
    const { rerender } = render(tile(false));
    expect(screen.queryByTestId("oriso-rim")).toBeNull();

    rerender(tile(true));
    expect(screen.getByTestId("oriso-rim")).toBeInTheDocument();
  });

  describe("a shared screen (#2233, R25)", () => {
    it("is marked as the ORISO share: a rounded rectangle, no form", () => {
      render(<MediaView {...base} videoFit="contain" orisoShare />);
      const tile = screen.getByTestId("videoTile");
      expect(tile).toHaveAttribute("data-oriso-share", "true");
      expect(screen.queryByTestId("oriso-face")).toBeNull();
      expect(screen.getByTestId("video")).toBeInTheDocument();
    });

    it("is upstream's plain tile without the flag", () => {
      render(<MediaView {...base} videoFit="contain" />);
      expect(screen.getByTestId("videoTile")).not.toHaveAttribute(
        "data-oriso-share",
      );
    });
  });
});

describe("with an identity, the tile is a form", () => {
  it("is accessible", async () => {
    const { container } = render(
      <MediaView {...base} orisoIdentity={FOX} orisoParentUrl={null} />,
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it("replaces the plate with the person's own colour", () => {
    render(<MediaView {...base} orisoIdentity={FOX} />);
    expect(screen.getByTestId("videoTile").dataset.oriso).toBe("true");
    expect(screen.getByTestId("oriso-face").style.background).toBe(
      "rgb(22, 94, 131)",
    );
  });

  it("takes the form the layout gave it", () => {
    render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        orisoShape={{ radius: "48% 52% 61% 39%", tilt: 4.2 }}
      />,
    );
    const face = screen.getByTestId("oriso-face");
    expect(face.style.borderRadius).toBe("48% 52% 61% 39%");
    expect(face.style.transform).toBe("rotate(4.2deg)");
  });

  it("judges the lift against the form, not against the tile", () => {
    /*
     * 300x200: a form sized off the width would overflow the tile vertically,
     * and its lift would be judged against the wrong number. The lift grows
     * with the form, so it has to be given the form's own side — which for a
     * shapeless face is the shorter side less the halo's room, not the
     * shorter side itself.
     */
    render(<MediaView {...base} orisoIdentity={FOX} videoEnabled={false} />);
    expect(screen.getByTestId("oriso-face").style.boxShadow).toBe(
      liftFor(shapelessFaceSide(300, 200)),
    );
    expect(liftFor(shapelessFaceSide(300, 200))).not.toBe(liftFor(300));
  });

  it("draws a speaking halo that fits the room the spotlight leaves it", () => {
    /*
     * The spotlight clips (`SpotlightTile`'s `.contents`, `Grid`), and a
     * small tile caps the room at 8%: 16px a side here. The whole stack
     * reaches 56px, so drawn whole it was cut along the tile's top and
     * bottom into a faint rectangle. Drawn to the room, nothing cuts it.
     */
    render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        orisoSpeaking
        videoEnabled={false}
      />,
    );
    const shadow = screen.getByTestId("oriso-face").style.boxShadow;
    expect(shadow).not.toBe(haloFor(FOX.bg, true));
    expect(shadow).toBe(
      haloFor(FOX.bg, true, (200 - shapelessFaceSide(300, 200)) / 2),
    );
  });

  it("is a circle, not an ellipse, when the layout gave it no shape", () => {
    /*
     * The spotlight's single form, and any other face with no shape.
     *
     * `.face` fills its tile, which the grove and the fields want — their
     * eight-value radius is meant for that box. With no shape the radius
     * falls back to `50%`, and 50% of this 300x200 tile is a 300x200 oval
     * with the camera stretched into it. The handoff's default is a circle.
     */
    render(<MediaView {...base} orisoIdentity={FOX} />);
    const face = screen.getByTestId("oriso-face");
    expect(face.style.borderRadius).toBe("50%");
    // 200 less the halo's room on each side, capped at 8% of 200 = 16.
    expect(face.style.inlineSize).toBe("168px");
    expect(face.style.blockSize).toBe("168px");
    // Centred against the tile root, which is a containing block for it.
    expect(face.style.position).toBe("absolute");
    expect(face.style.margin).toBe("auto");
  });

  it("insets its chrome to the circle, not to the rectangle around it", () => {
    /*
     * The other half of the circle. `OrisoFace` centres a square, and the
     * chrome layer beside it was still inset by 8% of the whole rectangle —
     * so in a 300x200 tile the circle begins at x=66 while the capsule began
     * at x=24, floating off the form it names.
     *
     * Both numbers come from `shapelessFaceSide`, which is the point: in a
     * 300x200 tile the square is 168, centred, so 66px either side
     * horizontally and 16px vertically, plus 8% of 168 = 13.44 in both.
     */
    const { container } = render(<MediaView {...base} orisoIdentity={FOX} />);
    const root = container.querySelector<HTMLElement>(
      '[data-oriso-circle="true"]',
    )!;
    expect(root.style.getPropertyValue("--oriso-circle-inset-inline")).toBe(
      "79px",
    );
    expect(root.style.getPropertyValue("--oriso-circle-inset-block")).toBe(
      "29px",
    );
  });

  it("keeps the person's own form in a picture-in-picture tile", () => {
    /*
     * A DECISION, recorded here so it can be overturned in one place.
     *
     * `CallViewModel` deliberately leaves `windowMode === "pip"` to upstream's
     * layout, because the handoff draws no picture-in-picture ARRANGEMENT.
     * That is a statement about where tiles go. It is not a statement about
     * what a person looks like, and identity is deliberately independent of
     * the layout: the call inherits who somebody is and never decides it.
     *
     * Three things say the form should stay:
     *
     *   - A review finding earlier in this epic required exactly this for the
     *     spotlight — upstream's layout, rendering an ORISO participant, had
     *     to draw a proper circle rather than an ellipse. PiP renders through
     *     the same `SpotlightTile`. Suppressing identity there would make that
     *     fix conditional on window size, so the same person would be a circle
     *     at 341px wide and a rectangle at 340px.
     *   - An anonymous advice seeker has no avatar behind the form. Falling
     *     back to upstream's tile shows initials on a plate, which is the
     *     stand-in this design replaced.
     *   - The geometry does not degenerate at that size, which is what this
     *     test pins: 340x400 is the largest PiP and 280x180 the smallest the
     *     host can produce, since the floating stage's minimum is 280x180.
     */
    for (const [width, height] of [
      [340, 400],
      [280, 180],
    ] as const) {
      const { container, unmount } = render(
        <MediaView
          {...base}
          targetWidth={width}
          targetHeight={height}
          orisoIdentity={FOX}
        />,
      );
      const face = container.querySelector<HTMLElement>(
        '[data-testid="oriso-face"]',
      )!;
      const side = shapelessFaceSide(width, height);
      expect(face.style.inlineSize).toBe(`${side}px`);
      // Still a circle, still smaller than the box, still room for the halo.
      expect(face.style.borderRadius).toBe("50%");
      expect(side).toBeLessThan(Math.min(width, height));
      expect(side).toBeGreaterThan(0);
      // And the chrome is inset to the circle rather than off it.
      const root = container.querySelector<HTMLElement>(
        '[data-oriso-circle="true"]',
      )!;
      expect(
        Number.parseInt(
          root.style.getPropertyValue("--oriso-circle-inset-block"),
          10,
        ),
      ).toBeGreaterThan(0);
      unmount();
    }
  });

  it("keeps the halo's room inside the box that clips it", () => {
    /*
     * The speaking halo is an OUTER shadow, and every box the design puts a
     * form in clips: `SpotlightTile`'s `.contents` carries `contain: strict`
     * with `overflow-y: hidden`, and `Grid` carries `contain: strict`. A form
     * sized to the full shorter side touches those edges, so the halo was cut
     * along them — both short edges of a landscape spotlight, all four of a
     * square one, which is most of what speaking looks like.
     *
     * Relaxing the containment would not have been enough: the `overflow-y`
     * is there for the spotlight's scroll-snap and clips either way. So the
     * form reserves the room instead, and this is the assertion that the room
     * is actually reserved — in a 800x450 spotlight, where the cap does not
     * bind and the full 32px is taken on each side.
     */
    render(
      <MediaView
        {...base}
        targetWidth={800}
        targetHeight={450}
        orisoIdentity={FOX}
      />,
    );
    const face = screen.getByTestId("oriso-face");
    expect(face.style.inlineSize).toBe(`${450 - 2 * HALO_ROOM_PX}px`);
    expect(HALO_ROOM_PX).toBeGreaterThan(0);
  });

  it("still fills the tile when the layout DID give it a shape", () => {
    // The blob is meant to fill its slot; squaring it off would shrink
    // every grove form to its smaller side and undo the packing.
    render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        orisoShape={{ radius: "48% 52% 61% 39%", tilt: 4.2 }}
      />,
    );
    const face = screen.getByTestId("oriso-face");
    expect(face.style.inlineSize).toBe("");
    expect(face.style.position).toBe("");
  });

  it("puts the camera inside the form rather than beside it", () => {
    render(<MediaView {...base} orisoIdentity={FOX} />);
    const face = screen.getByTestId("oriso-face");
    expect(face.contains(screen.getByTestId("video"))).toBe(true);
  });

  it("drops the camera entirely when it is off, instead of hiding it", () => {
    // Upstream hides the element with display:none and leaves a black plate.
    // In the form there is nothing behind it to be black, so the artwork has
    // to take its place.
    render(<MediaView {...base} orisoIdentity={FOX} videoEnabled={false} />);
    expect(screen.queryByTestId("video")).toBeNull();
  });

  it("marks speaking on the tile, for the capsule to follow", () => {
    render(<MediaView {...base} orisoIdentity={FOX} orisoSpeaking />);
    expect(screen.getByTestId("videoTile").dataset.orisoSpeaking).toBe("true");
    expect(screen.getByTestId("oriso-face").dataset.speaking).toBe("true");
  });

  it("still carries the name, the mute glyph and the menu", () => {
    // The form replaces the picture, not the chrome. The name tag, the
    // microphone state, the raised hand and the options menu are real
    // function and are restyled rather than rebuilt.
    render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        nameTagLeadingIcon={<svg data-testid="mic" />}
        primaryButton={<button>options</button>}
      />,
    );
    expect(screen.getByTestId("name_tag").textContent).toBe(
      "ruhiger Fuchs 432",
    );
    expect(screen.getByTestId("mic")).toBeTruthy();
  });
});

describe("the name, when it does not fit", () => {
  it("keeps the number that tells two foxes apart", () => {
    render(
      <MediaView {...base} orisoIdentity={FOX} displayName="naher Otter 303" />,
    );
    const tag = screen.getByTestId("name_tag");
    // Whole to a screen reader and to a copy-paste; only the middle gives
    // way visually, and only when there is not enough room.
    expect(tag.textContent).toBe("naher Otter 303");
    expect(tag.lastElementChild?.textContent).toBe(" 303");
  });

  it("knows which side of the circle its name stands on", () => {
    /*
     * The names stand under the circle (section 2b): the left half's at the
     * circle's left edge, the right half's at its right edge. `focusX` is
     * the middle of the half the layout gave this tile, so it says which.
     */
    const side = (focusX: number): string | undefined =>
      render(
        <MediaView
          {...base}
          orisoIdentity={FOX}
          orisoShape={{
            radius: "50%",
            tilt: 0,
            clipPath: "url(#seam)",
            focusX,
          }}
        />,
      ).container.querySelector<HTMLElement>('[data-oriso-half="true"]')!
        .dataset.orisoSide;

    expect(side(0.31)).toBe("start");
    expect(side(0.69)).toBe("end");
    // The whole circle of the person waiting alone (#210).
    expect(side(0.5)).toBe("center");
  });

  it("says neither 'speaking' nor 'listening' under a circle of one (#210)", () => {
    render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        orisoSpeaking
        orisoShape={{ radius: "50%", tilt: 0, focusX: 0.5 }}
      />,
    );
    expect(screen.getByTestId("oriso_status").textContent).toBe("");
  });

  it("clips the face, not the tile, so the name under the circle shows", () => {
    /*
     * In the Einzelgespräch both tiles are given the WHOLE circle and differ
     * only by the clip path — that is what makes them one body. The clip
     * used to sit on the tile ROOT, which also cut off everything outside
     * the circle: the names had to sit on top of it as capsules. The face
     * carries the clip now (and is the hit target, along that clip), so the
     * chrome can stand below the circle.
     */
    const { container } = render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        orisoShape={{
          radius: "50%",
          tilt: 0,
          clipPath: "url(#seam)",
          focusX: 0.31,
          contentShare: 0.22 / 0.86,
        }}
      />,
    );
    const tile = container.querySelector<HTMLElement>(
      '[data-testid="videoTile"]',
    )!;
    expect(tile.style.clipPath).toBe("");
    expect(screen.getByTestId("oriso-face").style.clipPath).toBe("url(#seam)");
    expect(tile.dataset.orisoHalf).toBe("true");
    // (0.31 - 0.5) * min(300, 200) = -38
    expect(tile.style.getPropertyValue("--oriso-focus-shift")).toBe("-38px");
  });

  it("says under the name whether this person speaks or listens", () => {
    const half = (speaking: boolean): HTMLElement => {
      const { unmount } = render(
        <MediaView
          {...base}
          orisoIdentity={FOX}
          orisoSpeaking={speaking}
          orisoShape={{ radius: "50%", tilt: 0, focusX: 0.25 }}
        />,
      );
      const status = screen.getByTestId("oriso_status");
      const copy = status.cloneNode(true) as HTMLElement;
      unmount();
      return copy;
    };

    const talking = half(true);
    expect(talking.dataset.speaking).toBe("true");
    expect(talking.textContent).toBe("speaking");
    const listening = half(false);
    expect(listening.dataset.speaking).toBe("false");
    expect(listening.textContent).toBe("listening");
  });

  it("keeps the capsule, without a status line, outside the Einzelgespräch", () => {
    render(<MediaView {...base} orisoIdentity={FOX} />);
    expect(screen.queryByTestId("oriso_status")).toBeNull();
  });

  it("asks for neither when the layout gave it the whole shape", () => {
    const { container } = render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        orisoShape={{ radius: "48% 52% 61% 39%", tilt: 4.2 }}
      />,
    );
    const tile = container.querySelector<HTMLElement>(
      '[data-testid="videoTile"]',
    )!;
    expect(tile.style.clipPath).toBe("");
    expect(tile.dataset.orisoHalf).toBeUndefined();
  });

  it("leaves upstream's name alone", () => {
    render(<MediaView {...base} displayName="naher Otter 303" />);
    const tag = screen.getByTestId("name_tag");
    expect(tag.textContent).toBe("naher Otter 303");
    expect(tag.children).toHaveLength(0);
  });
});
