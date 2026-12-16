/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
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

const otherTrack: TrackReference = {
  ...placeholder,
  publication: new LocalTrackPublication(
    Track.Kind.Video,
    new TrackInfo({ sid: "other", name: "other" }),
  ),
};

/** The camera reports its picture's size, as a browser does. */
function sendPicture(
  width: number,
  height: number,
  event: "resize" | "loadedmetadata" = "resize",
): void {
  const video = screen.getByTestId("video") as HTMLVideoElement;
  Object.defineProperty(video, "videoWidth", {
    value: width,
    configurable: true,
  });
  Object.defineProperty(video, "videoHeight", {
    value: height,
    configurable: true,
  });
  fireEvent(video, new Event(event));
}

const fitOf = (): string | null =>
  screen.getByTestId("videoTile").getAttribute("data-video-fit");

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

  describe("my own small circle", () => {
    const mine = (
      props: Partial<ComponentProps<typeof MediaView>> = {},
    ): void => {
      render(
        <OrisoStageContext value={{ ...stage, rectangular: true }}>
          <MediaView {...base} orisoIdentity={identity} orisoOwn {...props} />
        </OrisoStageContext>,
      );
    };

    it("is marked, and the other person's picture is not", () => {
      mine();
      const tile = screen.getByTestId("videoTile");
      expect(tile).toHaveAttribute("data-oriso-round", "true");
      expect(tile).toHaveAttribute("data-oriso-own-circle", "true");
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

    it("keeps my name for assistive technology, my raised hand and my muted microphone", () => {
      mine({
        raisedHandTime: new Date(Date.now() - 100_000),
        nameTagLeadingIcon: (
          <svg data-testid="mic" data-muted="true" aria-label="Muted" />
        ),
      });
      // The name is in the accessibility tree: found by its text, neither
      // `hidden` nor `aria-hidden` on it or above it.
      const name = screen.getByTestId("name_tag");
      expect(name).toHaveTextContent("ruhiger Fuchs 432");
      expect(name.closest("[aria-hidden='true'], [hidden]")).toBeNull();
      // The capsule's hand, with its time, and the microphone are drawn.
      expect(screen.getByTestId("oriso-hand")).toHaveTextContent("1:40");
      expect(
        screen.getByRole("img", { name: "Hand raised for 1:40" }),
      ).toBeInTheDocument();
      expect(screen.getByTestId("mic")).toBeInTheDocument();
    });

    /*
     * jsdom applies no stylesheet, so what hides what is asserted against the
     * stylesheet itself (as `OrisoFace.rimCss.test.ts` does).
     */
    describe("in the stylesheet", () => {
      const css = readFileSync("src/tile/MediaView.module.css", "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\s+/g, " ");
      const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .map(([, selector, body]) => ({ selector: selector.trim(), body }))
        .filter(({ selector }) =>
          selector.includes('[data-oriso-own-circle="true"]'),
        );
      const hides = (body: string): boolean =>
        /clip-path|display:\s*none|visibility:\s*hidden|(?:inline|block)-size:\s*1px/.test(
          body,
        );

      it("hides the name's text only, and keeps it for screen readers", () => {
        const hidden = rules.filter(({ body }) => hides(body));
        // One visually-hidden rule serves several things (#245); of my own
        // circle it hides the name and nothing else.
        expect(
          hidden.flatMap(({ selector }) =>
            selector
              .split(",")
              .map((one) => one.trim())
              .filter((one) => one.includes('[data-oriso-own-circle="true"]')),
          ),
        ).toEqual([
          '.media.oriso[data-oriso-own-circle="true"] .nameTag > .name',
        ]);
        const [{ body }] = hidden;
        // Visually hidden: still rendered, so still read out.
        expect(body).not.toMatch(/display:\s*none|visibility:\s*hidden/);
        expect(body).toMatch(/position:\s*absolute/);
        expect(body).toMatch(/clip-path:\s*inset\(50%\)/);
        expect(body).toMatch(/overflow:\s*hidden/);
        // Really 1px: the capsule's name has minimum sizes of its own.
        expect(body).toMatch(/[^-]inline-size:\s*1px/);
        expect(body).toMatch(/[^-]block-size:\s*1px/);
        expect(body).toMatch(/min-inline-size:\s*0/);
        expect(body).toMatch(/min-block-size:\s*0/);
      });

      it("drops the capsule only when it has nothing left to show", () => {
        const bare = rules.filter(({ body }) =>
          /background:\s*none/.test(body),
        );
        expect(bare).toHaveLength(1);
        expect(bare[0].selector).toContain(
          ':not(:has(.orisoHand, svg[data-muted="true"], .errorIcon))',
        );
      });
    });
  });

  describe("an upright smartphone camera on the video stage", () => {
    const stageTile = (
      props: Partial<ComponentProps<typeof MediaView>> = {},
    ): React.ReactNode => (
      <OrisoStageContext value={{ ...stage, rectangular: true }}>
        <MediaView
          {...base}
          orisoIdentity={identity}
          targetWidth={1600}
          targetHeight={900}
          {...props}
        />
      </OrisoStageContext>
    );

    it("is shown whole instead of cropped to a forehead", () => {
      render(stageTile());
      expect(fitOf()).toBe("cover");
      sendPicture(720, 1280);
      expect(fitOf()).toBe("contain");
      expect(screen.getByTestId("oriso-video")).toHaveAttribute(
        "data-fit",
        "contain",
      );
    });

    it("is read from the first frame's metadata too", () => {
      render(stageTile());
      sendPicture(720, 1280, "loadedmetadata");
      expect(fitOf()).toBe("contain");
    });

    it("follows a phone turned mid-call", () => {
      render(stageTile());
      sendPicture(720, 1280);
      expect(fitOf()).toBe("contain");
      sendPicture(1280, 720);
      expect(fitOf()).toBe("cover");
    });

    it("leaves a laptop camera cropped, in a landscape tile and on a phone", () => {
      const { rerender } = render(stageTile());
      sendPicture(1280, 720);
      expect(fitOf()).toBe("cover");
      // The tall tile of a phone's screen: cropping keeps under a third of
      // the laptop's picture, and it is cropped all the same.
      rerender(stageTile({ targetWidth: 390, targetHeight: 700 }));
      expect(fitOf()).toBe("cover");
    });

    it("stays cropped in my own circle", () => {
      render(
        stageTile({ orisoOwn: true, targetWidth: 300, targetHeight: 170 }),
      );
      expect(screen.getByTestId("videoTile")).toHaveAttribute(
        "data-oriso-round",
        "true",
      );
      sendPicture(720, 1280);
      expect(fitOf()).toBe("cover");
    });

    it("stays cropped in a round form beside a shared screen", () => {
      render(
        <OrisoStageContext value={{ ...stage, rectangular: true, round: true }}>
          <MediaView
            {...base}
            orisoIdentity={identity}
            targetWidth={300}
            targetHeight={170}
          />
        </OrisoStageContext>,
      );
      sendPicture(720, 1280);
      expect(fitOf()).toBe("cover");
    });

    it("stays cropped in a form off the video stage", () => {
      render(
        <MediaView
          {...base}
          orisoIdentity={FOX}
          targetWidth={1600}
          targetHeight={900}
        />,
      );
      sendPicture(720, 1280);
      expect(fitOf()).toBe("cover");
    });

    it("forgets the shape when the track changes", () => {
      const { rerender } = render(stageTile());
      sendPicture(720, 1280);
      expect(fitOf()).toBe("contain");
      rerender(stageTile({ video: otherTrack }));
      expect(fitOf()).toBe("cover");
    });

    it("leaves upstream's tile exactly as it was asked for", () => {
      render(<MediaView {...base} targetWidth={1600} targetHeight={900} />);
      sendPicture(720, 1280);
      sendPicture(720, 1280, "loadedmetadata");
      expect(fitOf()).toBe("cover");
    });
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

/*
 * Variant B (#245, Frank 8 Dec 2026): the layout says where the name goes
 * and how much of it shows; the full name stays the capsule's accessible
 * name and title, and comes back on hover, on focus and while speaking.
 */
describe("the name where the layout placed it", () => {
  const ring = {
    radius: "50%",
    tilt: 0,
    nameLabel: {
      place: "ring" as const,
      tier: "short" as const,
      text: "Fuchs 432",
      anchor: { dx: 54, dy: 0, bx: 0, by: 0.5 },
    },
  };

  it("shows the short name and keeps the full one for screen readers", () => {
    render(<MediaView {...base} orisoIdentity={FOX} orisoShape={ring} />);
    const tag = screen.getByTestId("name_tag");
    expect(tag).toHaveAttribute("title", "ruhiger Fuchs 432");
    const shown = tag.querySelector("[aria-hidden='true']");
    expect(shown?.textContent).toBe("Fuchs 432");
    const full = screen.getByText("ruhiger Fuchs 432");
    expect(full.closest("[aria-hidden]")).toBeNull();
    expect(tag.contains(full)).toBe(true);
  });

  it("cuts its own name, not whatever the layout measured", () => {
    render(
      <MediaView
        {...base}
        displayName="Mehmet Yılmaz"
        orisoIdentity={FOX}
        orisoShape={{
          ...ring,
          nameLabel: { ...ring.nameLabel, text: "something else" },
        }}
      />,
    );
    expect(
      screen.getByTestId("name_tag").querySelector("[aria-hidden='true']")
        ?.textContent,
    ).toBe("Mehmet Y.");
  });

  it("shows only the full name where all of it fits", () => {
    render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        orisoShape={{
          ...ring,
          nameLabel: {
            ...ring.nameLabel,
            tier: "full",
            text: "ruhiger Fuchs 432",
          },
        }}
      />,
    );
    expect(screen.getByTestId("name_tag").textContent).toBe(
      "ruhiger Fuchs 432",
    );
  });

  it("tells the stylesheet where the capsule hangs and how much shows", () => {
    render(<MediaView {...base} orisoIdentity={FOX} orisoShape={ring} />);
    const tile = screen.getByTestId("videoTile");
    expect(tile.dataset.orisoNamePlace).toBe("ring");
    expect(tile.dataset.orisoNameTier).toBe("short");
    expect(tile.style.getPropertyValue("--oriso-name-dx")).toBe("54px");
    expect(tile.style.getPropertyValue("--oriso-name-dy")).toBe("0px");
    expect(tile.style.getPropertyValue("--oriso-name-bx")).toBe("0");
    expect(tile.style.getPropertyValue("--oriso-name-by")).toBe("0.5");
  });

  it("marks a compact capsule, whose microphone and hand time only screen readers get", () => {
    render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        orisoShape={{
          ...ring,
          nameLabel: {
            ...ring.nameLabel,
            tier: "number",
            text: "432",
            compact: true,
          },
        }}
      />,
    );
    expect(screen.getByTestId("videoTile").dataset.orisoNameCompact).toBe(
      "true",
    );
  });

  it("marks names on demand, and keeps the full name for screen readers", () => {
    render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        orisoShape={{
          ...ring,
          nameLabel: { ...ring.nameLabel, onDemand: true },
        }}
      />,
    );
    expect(screen.getByTestId("videoTile").dataset.orisoNameOnDemand).toBe(
      "true",
    );
    expect(screen.getByText("ruhiger Fuchs 432").closest("[aria-hidden]")).toBe(
      null,
    );
  });

  it("keeps a compact capsule's hand and its time for screen readers", () => {
    render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        raisedHandTime={new Date(Date.now() - 100_000)}
        orisoShape={{
          ...ring,
          nameLabel: {
            ...ring.nameLabel,
            tier: "number",
            text: "432",
            compact: true,
          },
        }}
      />,
    );
    expect(
      screen.getByRole("img", { name: /Hand raised for 1:4\d/ }),
    ).toBeInTheDocument();
  });

  it("passes a lower-edge name's shift onto the stage to the stylesheet", () => {
    render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        orisoShape={{
          radius: "50%",
          tilt: 0,
          nameLabel: {
            place: "bottom",
            tier: "number",
            text: "432",
            anchor: { dx: -12.5, dy: 0, bx: 0.5, by: 1 },
          },
        }}
      />,
    );
    expect(
      screen.getByTestId("videoTile").style.getPropertyValue("--oriso-name-dx"),
    ).toBe("-12.5px");
  });

  it("holds a cut short name to its width and keeps its number", () => {
    render(
      <MediaView
        {...base}
        displayName="flinkes Eichhorn 46"
        orisoIdentity={FOX}
        orisoShape={{
          radius: "50%",
          tilt: 0,
          nameLabel: {
            place: "bottom",
            tier: "short",
            text: "Eichhorn 46",
            max: 60,
          },
        }}
      />,
    );
    const tile = screen.getByTestId("videoTile");
    expect(tile.style.getPropertyValue("--oriso-name-max")).toBe("60px");
    const shown = screen.getByTestId("name_tag").querySelector("[aria-hidden]");
    // Head and tail, so the stylesheet cuts the middle, never the number.
    expect(shown?.lastElementChild?.textContent).toBe("n 46");
  });

  it("is accessible with the short name showing", async () => {
    const { container } = render(
      <MediaView {...base} orisoIdentity={FOX} orisoShape={ring} />,
    );
    expect(await axe(container)).toHaveNoViolations();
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

/*
 * B15: a grown form's edge is further out, and its name moves with it —
 * away from the face, whichever side of the form the layout put it on.
 */
describe("the name of a grown form", () => {
  const grown = { scale: 1.46, durationMs: 700, growing: true };
  const shift = (
    nameLabel: NonNullable<
      ComponentProps<typeof MediaView>["orisoShape"]
    >["nameLabel"],
  ): [number, number] => {
    render(
      <MediaView
        {...base}
        orisoIdentity={FOX}
        orisoShape={{ radius: "50%", tilt: 0, nameLabel }}
        orisoEmphasis={grown}
      />,
    );
    const tile = screen.getByTestId("videoTile");
    return [
      parseFloat(tile.style.getPropertyValue("--oriso-emphasis-shift-x")),
      parseFloat(tile.style.getPropertyValue("--oriso-emphasis-shift-y")),
    ];
  };

  it("moves outward along the ring, where the layout hung it", () => {
    const [x, y] = shift({
      place: "ring",
      tier: "full",
      text: "ruhiger Fuchs 432",
      anchor: { dx: 54, dy: 0, bx: 0, by: 0.5 },
    });
    expect(x).toBeGreaterThan(0);
    expect(y).toBe(0);
  });

  it("moves down with the lower edge when it sits at the bottom", () => {
    const [x, y] = shift({
      place: "bottom",
      tier: "full",
      text: "ruhiger Fuchs 432",
    });
    expect(x).toBe(0);
    expect(y).toBeGreaterThan(0);
  });

  it("moves down, not sideways, when the bottom name was pushed into the stage", () => {
    // `groveLabels` records a sideways push as the anchor's dx: where the
    // capsule sits, not which way the form's edge moves.
    const [x, y] = shift({
      place: "bottom",
      tier: "full",
      text: "ruhiger Fuchs 432",
      anchor: { dx: 18, dy: 0, bx: 0.5, by: 1 },
    });
    expect(x).toBe(0);
    expect(y).toBeGreaterThan(0);
  });
});
