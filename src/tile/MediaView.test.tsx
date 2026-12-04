/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it, test } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { TooltipProvider } from "@vector-im/compound-web";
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

describe("MediaView", () => {
  const participant = mockLocalParticipant({});
  const trackReferencePlaceholder: TrackReferencePlaceholder = {
    participant,
    source: Track.Source.Camera,
  };
  const trackReference: TrackReference = {
    ...trackReferencePlaceholder,
    publication: new LocalTrackPublication(
      Track.Kind.Video,
      new TrackInfo({ sid: "id", name: "name" }),
    ),
  };

  const baseProps: ComponentProps<typeof MediaView> = {
    displayName: "some name",
    videoEnabled: true,
    videoFit: "contain",
    targetWidth: 300,
    targetHeight: 200,
    encryptionStatus: EncryptionStatus.Connecting,
    mirror: false,
    unencryptedWarning: false,
    video: trackReference,
    userId: "@alice:example.com",
    mxcAvatarUrl: undefined,
    focusable: true,
  };

  test("is accessible", async () => {
    const { container } = render(<MediaView {...baseProps} />);
    expect(await axe(container)).toHaveNoViolations();
  });

  describe("placeholder track", () => {
    test("neither video nor avatar are shown", () => {
      render(<MediaView {...baseProps} video={trackReferencePlaceholder} />);
      expect(screen.queryByTestId("video")).toBeNull();
      expect(
        screen.queryAllByRole("img", { name: "@alice:example.com" }).length,
      ).toBe(0);
    });
  });

  describe("with no video", () => {
    it("shows avatar", () => {
      render(<MediaView {...baseProps} video={undefined} />);
      expect(
        screen.getByRole("img", { name: "@alice:example.com" }),
      ).toBeVisible();
      expect(screen.queryByTestId("video")).toBe(null);
    });
  });

  describe("an upright smartphone camera", () => {
    function sendPicture(width: number, height: number): void {
      const video = screen.getByTestId("video") as HTMLVideoElement;
      Object.defineProperty(video, "videoWidth", { value: width });
      Object.defineProperty(video, "videoHeight", { value: height });
      fireEvent(video, new Event("resize"));
    }

    test("is shown whole in a landscape tile instead of cropped", () => {
      render(
        <MediaView
          {...baseProps}
          videoFit="cover"
          targetWidth={1600}
          targetHeight={900}
        />,
      );
      expect(screen.getByTestId("videoTile")).toHaveAttribute(
        "data-video-fit",
        "cover",
      );
      sendPicture(720, 1280);
      expect(screen.getByTestId("videoTile")).toHaveAttribute(
        "data-video-fit",
        "contain",
      );
    });

    test("a laptop camera in the same tile stays cropped", () => {
      render(
        <MediaView
          {...baseProps}
          videoFit="cover"
          targetWidth={1600}
          targetHeight={900}
        />,
      );
      sendPicture(1280, 720);
      expect(screen.getByTestId("videoTile")).toHaveAttribute(
        "data-video-fit",
        "cover",
      );
    });
  });

  describe("name tag", () => {
    test("is shown with name", () => {
      render(<MediaView {...baseProps} displayName="Bob" />);
      expect(screen.getByTestId("name_tag")).toHaveTextContent("Bob");
    });
  });

  describe("waitingForMedia", () => {
    test("defaults to false", () => {
      render(<MediaView {...baseProps} />);
      expect(screen.queryAllByText("Waiting for media...").length).toBe(0);
    });
    test("shows and is accessible", async () => {
      const { container } = render(
        <TooltipProvider>
          <MediaView {...baseProps} waitingForMedia={true} />
        </TooltipProvider>,
      );
      expect(await axe(container)).toHaveNoViolations();
      expect(screen.getByText("Waiting for media...")).toBeVisible();
    });
  });

  describe("unencryptedWarning", () => {
    test("is shown and accessible", async () => {
      const { container } = render(
        <TooltipProvider>
          <MediaView {...baseProps} unencryptedWarning={true} />
        </TooltipProvider>,
      );
      expect(await axe(container)).toHaveNoViolations();
      expect(screen.getByRole("img", { name: "Not encrypted" })).toBeTruthy();
    });

    test("is not shown", () => {
      render(
        <TooltipProvider>
          <MediaView {...baseProps} unencryptedWarning={false} />
        </TooltipProvider>,
      );
      expect(
        screen.queryAllByRole("img", { name: "Not encrypted" }).length,
      ).toBe(0);
    });
  });

  describe("videoEnabled", () => {
    test("just video is visible", () => {
      render(
        <TooltipProvider>
          <MediaView {...baseProps} videoEnabled={true} />
        </TooltipProvider>,
      );
      expect(screen.getByTestId("video")).toBeVisible();
      expect(screen.queryAllByRole("img", { name: "some name" }).length).toBe(
        0,
      );
    });

    test("just avatar is visible", () => {
      render(
        <TooltipProvider>
          <MediaView {...baseProps} videoEnabled={false} />
        </TooltipProvider>,
      );
      expect(
        screen.getByRole("img", { name: "@alice:example.com" }),
      ).toBeVisible();
      expect(screen.getByTestId("video")).not.toBeVisible();
    });
  });
});

describe("MediaView in the ORISO design (S6)", () => {
  it("puts a raised hand with its duration into the name's capsule", () => {
    const now = Date.now();
    render(
      <TooltipProvider>
        <MediaView
          displayName="ruhiger Fuchs 432"
          videoEnabled={false}
          videoFit="cover"
          targetWidth={300}
          targetHeight={300}
          encryptionStatus={EncryptionStatus.Okay}
          mirror={false}
          unencryptedWarning={false}
          video={undefined}
          userId="@fox:oriso.test"
          mxcAvatarUrl={undefined}
          focusable
          orisoIdentity={{
            kind: "initials",
            bg: "#165E83",
            ink: "#fff",
            initials: "RF",
          }}
          raisedHandTime={new Date(now - 100_000)}
        />
      </TooltipProvider>,
    );
    const hand = screen.getByTestId("oriso-hand");
    expect(hand.textContent).toBe("1:40");
    expect(screen.getByTestId("name_tag").parentElement?.contains(hand)).toBe(
      true,
    );
    expect(hand.getAttribute("aria-label")).toContain("1:40");
  });

  it("shows the hand's duration on a half of the 1:1 circle, setting or not (#173)", () => {
    // The Einzelgespräch's halves keep upstream's hand badge, whose timer
    // is a setting that is off by default: Frank saw a bare, small hand and
    // no "1:40". In an ORISO call the duration is always shown, as it is in
    // the capsule of every other form.
    render(
      <TooltipProvider>
        <MediaView
          displayName="Beratung"
          videoEnabled={false}
          videoFit="cover"
          targetWidth={300}
          targetHeight={300}
          encryptionStatus={EncryptionStatus.Okay}
          mirror={false}
          unencryptedWarning={false}
          video={undefined}
          userId="@counsellor:oriso.test"
          mxcAvatarUrl={undefined}
          focusable
          orisoIdentity={{
            kind: "initials",
            bg: "#165E83",
            ink: "#fff",
            initials: "B",
          }}
          orisoShape={{ radius: "50%", tilt: 0, square: true, focusX: 0.75 }}
          raisedHandTime={new Date(Date.now() - 100_000)}
        />
      </TooltipProvider>,
    );
    // Not the capsule: the half keeps its badge.
    expect(screen.queryByTestId("oriso-hand")).toBeNull();
    // The badge rounds up, so a test that takes a moment reads 1:41.
    expect(screen.getByText(/^0?1:4[01]$/)).toBeTruthy();
  });
});
