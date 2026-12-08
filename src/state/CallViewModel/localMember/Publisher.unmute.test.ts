/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Joining muted, one click unmutes (upstream element-hq/element-call#3962,
 * 408a38a7: "When starting muted, have to click twice to unmute in call").
 *
 * The real mute state and the real publisher, on a local participant that
 * does what LiveKit's `setTrackEnabled` does (2.16.1 to 2.26.2): an existing publication
 * is unmuted, a missing one is created and published, and
 * `isMicrophoneEnabled` / `isCameraEnabled` read the publication.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ConnectionState as LivekitConnectionState,
  type LocalParticipant,
  Track,
} from "livekit-client";
import { of } from "rxjs";
import { logger } from "matrix-js-sdk/lib/logger";

import { ObservableScope } from "../../ObservableScope";
import { constant } from "../../Behavior";
import {
  flushPromises,
  mockLivekitRoom,
  mockLocalParticipant,
  mockMediaDevices,
} from "../../../utils/test";
import { MuteStates } from "../../MuteStates";
import { Publisher } from "./Publisher";
import { type Connection } from "../remoteMembers/Connection";

interface FakeTrack {
  kind: Track.Kind;
  source: Track.Source;
  isMuted: boolean;
  mute(): Promise<void>;
  unmute(): Promise<void>;
  stop(): void;
}

const fakeTrack = (kind: Track.Kind, source: Track.Source): FakeTrack => ({
  kind,
  source,
  isMuted: false,
  async mute(): Promise<void> {
    this.isMuted = true;
    return Promise.resolve();
  },
  async unmute(): Promise<void> {
    this.isMuted = false;
    return Promise.resolve();
  },
  stop(): void {},
});

function livekitLikeParticipant(): LocalParticipant {
  const publications = new Map<Track.Source, { track: FakeTrack }>();
  const createTracks = async ({
    audio,
    video,
  }: {
    audio?: boolean;
    video?: boolean;
  }): Promise<FakeTrack[]> =>
    Promise.resolve([
      ...(audio ? [fakeTrack(Track.Kind.Audio, Track.Source.Microphone)] : []),
      ...(video ? [fakeTrack(Track.Kind.Video, Track.Source.Camera)] : []),
    ]);
  const publishTrack = async (track: FakeTrack): Promise<unknown> => {
    const publication = { track };
    publications.set(track.source, publication);
    return Promise.resolve(publication);
  };
  const setTrackEnabled = async (
    source: Track.Source,
    enabled: boolean,
  ): Promise<void> => {
    const publication = publications.get(source);
    if (enabled && publication) await publication.track.unmute();
    else if (enabled)
      for (const track of await createTracks({
        audio: source === Track.Source.Microphone,
        video: source === Track.Source.Camera,
      }))
        await publishTrack(track);
    else await publication?.track.mute();
  };
  const enabled = (source: Track.Source): boolean =>
    !(publications.get(source)?.track.isMuted ?? true);

  const participant = mockLocalParticipant({
    createTracks: vi.fn(createTracks) as never,
    publishTrack: vi.fn(publishTrack) as never,
    getTrackPublication: ((source: Track.Source) =>
      publications.get(source)) as never,
    setMicrophoneEnabled: vi.fn(async (on: boolean) =>
      setTrackEnabled(Track.Source.Microphone, on),
    ) as never,
    setCameraEnabled: vi.fn(async (on: boolean) =>
      setTrackEnabled(Track.Source.Camera, on),
    ) as never,
  });
  Object.defineProperties(participant, {
    isMicrophoneEnabled: {
      get: (): boolean => enabled(Track.Source.Microphone),
    },
    isCameraEnabled: { get: (): boolean => enabled(Track.Source.Camera) },
  });
  return participant;
}

describe("Publisher: joining muted", () => {
  let scope: ObservableScope;
  let muteStates: MuteStates;
  let participant: LocalParticipant;
  let publisher: Publisher;

  beforeEach(() => {
    scope = new ObservableScope();
    muteStates = new MuteStates(scope, mockMediaDevices({}), of(true));
    participant = livekitLikeParticipant();
    publisher = new Publisher(
      scope,
      {
        livekitRoom: mockLivekitRoom({
          state: LivekitConnectionState.Connected,
          localParticipant: participant,
          getActiveDevice: vi.fn(),
        }),
        state$: constant(LivekitConnectionState.Connected),
      } as unknown as Connection,
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );
  });

  afterEach(() => scope.end());

  /** Mute before the join, as in a pre-join check, then join. */
  const joinWith = async (audio: boolean, video: boolean): Promise<void> => {
    muteStates.audio.setEnabled$.value!(audio);
    muteStates.video.setEnabled$.value!(video);
    await flushPromises();
    await publisher.createAndSetupTracks();
    await publisher.startPublishing();
    await flushPromises();
  };

  it("unmutes the microphone with one click after joining with both off", async () => {
    await joinWith(false, false);
    expect(muteStates.audio.enabled$.value).toBe(false);
    expect(participant.isMicrophoneEnabled).toBe(false);

    muteStates.audio.toggle$.value!();
    await flushPromises();

    expect(participant.setMicrophoneEnabled).toHaveBeenCalledExactlyOnceWith(
      true,
    );
    expect(participant.isMicrophoneEnabled).toBe(true);
    expect(muteStates.audio.enabled$.value).toBe(true);
  });

  it("starts the camera with one click after joining with both off", async () => {
    await joinWith(false, false);

    muteStates.video.toggle$.value!();
    await flushPromises();

    expect(participant.setCameraEnabled).toHaveBeenCalledExactlyOnceWith(true);
    expect(muteStates.video.enabled$.value).toBe(true);
  });

  it("unmutes the microphone with one click after joining with only the camera", async () => {
    await joinWith(false, true);
    expect(
      (publisher.tracks$.value as unknown as FakeTrack[]).map((t) => t.source),
    ).toEqual([Track.Source.Camera]);

    muteStates.audio.toggle$.value!();
    await flushPromises();

    expect(participant.setMicrophoneEnabled).toHaveBeenCalledExactlyOnceWith(
      true,
    );
    expect(muteStates.audio.enabled$.value).toBe(true);
  });
});
