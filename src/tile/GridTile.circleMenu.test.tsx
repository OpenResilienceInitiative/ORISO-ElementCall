/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The `⋮` beside a name under the Einzelgespräch's circle (#209).
 *
 * It used to offer pin, video fit and "always show" — none of which does
 * anything in a circle without a camera — so on a phone it did nothing
 * useful. Now it is there only with a real action: for a counsellor, muting
 * or turning down the other person for themselves.
 */
import { type RemoteTrackPublication } from "livekit-client";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@vector-im/compound-web";
import { type MatrixRTCSession } from "matrix-js-sdk/lib/matrixrtc";

import { GridTile } from "./GridTile";
import {
  mockRtcMembership,
  createRemoteMedia,
  mockRemoteParticipant,
} from "../utils/test";
import { GridTileViewModel } from "../state/TileViewModel";
import { ReactionsSenderProvider } from "../reactions/useReactionsSender";
import type { CallViewModel } from "../state/CallViewModel/CallViewModel";
import { constant } from "../state/Behavior";
import { OrisoStageContext } from "../oriso/useOrisoIdentities";
import { OrisoShapeStore, OrisoShapesContext } from "../oriso/useOrisoShape";
import { type TileShape } from "../oriso/shape";

global.IntersectionObserver = class MockIntersectionObserver {
  public observe(): void {}
  public unobserve(): void {}
  public disconnect(): void {}
} as unknown as typeof IntersectionObserver;
global.ResizeObserver ??= class MockResizeObserver {
  public observe(): void {}
  public unobserve(): void {}
  public disconnect(): void {}
} as unknown as typeof ResizeObserver;

/** The left half of the circle, as `EinzelgespraechLayout` publishes it. */
const HALF: TileShape = {
  radius: "50%",
  tilt: 0,
  clipPath: "url(#seam)",
  focusX: 0.25,
};

const renderRemote = ({
  shape,
  viewerCounsellor,
}: {
  shape: TileShape | undefined;
  viewerCounsellor: boolean;
}): void => {
  const vm = createRemoteMedia(
    mockRtcMembership("@guest:oriso.org", "AAAA"),
    { rawDisplayName: "ruhiger Fuchs 432", getMxcAvatarUrl: () => undefined },
    mockRemoteParticipant({
      setVolume() {},
      getTrackPublication: () =>
        ({}) as Partial<RemoteTrackPublication> as RemoteTrackPublication,
    }),
  );
  const shapes = new OrisoShapeStore();
  if (shape) shapes.publish(new Map([[vm.id, shape]]));
  const fakeRtcSession = {
    on: () => {},
    off: () => {},
    room: {
      on: () => {},
      off: () => {},
      client: {
        getUserId: () => null,
        getDeviceId: () => null,
        on: () => {},
        off: () => {},
      },
    },
    memberships: [],
  } as unknown as MatrixRTCSession;
  const cVm = {
    reactions$: constant({}),
    handsRaised$: constant({}),
  } as Partial<CallViewModel> as CallViewModel;

  render(
    <TooltipProvider>
      <OrisoStageContext
        value={{
          identities: new Map(),
          parentUrl: null,
          enabled: true,
          viewerCounsellor,
        }}
      >
        <OrisoShapesContext value={shapes}>
          <ReactionsSenderProvider vm={cVm} rtcSession={fakeRtcSession}>
            <GridTile
              vm={new GridTileViewModel(constant(vm))}
              onOpenProfile={null}
              targetWidth={300}
              targetHeight={300}
              showSpeakingIndicators={false}
              focusable
            />
          </ReactionsSenderProvider>
        </OrisoShapesContext>
      </OrisoStageContext>
    </TooltipProvider>,
  );
};

describe("the ⋮ under the Einzelgespräch's circle (#209)", () => {
  it("is not there for a guest, who had nothing in it that worked", () => {
    renderRemote({ shape: HALF, viewerCounsellor: false });
    expect(screen.queryByRole("button", { name: "Options" })).toBeNull();
  });

  it("lets a counsellor mute the other person for themselves", async () => {
    const user = userEvent.setup();
    renderRemote({ shape: HALF, viewerCounsellor: true });
    await user.click(screen.getByRole("button", { name: "Options" }));
    expect(
      await screen.findByRole("menuitemcheckbox", { name: "Mute for me" }),
    ).toBeInTheDocument();
    // Only what works in the circle: no pin, no video fit.
    expect(screen.queryByText("Pin")).toBeNull();
    expect(screen.queryByRole("menuitemcheckbox", { name: /fit/i })).toBeNull();
  });

  it("keeps the full menu on every other stage", async () => {
    const user = userEvent.setup();
    renderRemote({ shape: undefined, viewerCounsellor: false });
    await user.click(screen.getByRole("button", { name: "Options" }));
    expect(
      await screen.findByRole("menuitemcheckbox", { name: "Mute for me" }),
    ).toBeInTheDocument();
  });
});
