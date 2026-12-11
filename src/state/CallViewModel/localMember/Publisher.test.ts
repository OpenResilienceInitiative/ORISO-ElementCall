/*
Copyright 2025 Element Creations Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import {
  ConnectionState as LivekitConenctionState,
  RoomEvent,
  type LocalTrackPublication,
  type LocalVideoTrack,
  ParticipantEvent,
} from "livekit-client";
import { type BehaviorSubject } from "rxjs";
import { logger } from "matrix-js-sdk/lib/logger";

import { ObservableScope } from "../../ObservableScope";
import { constant } from "../../Behavior";
import {
  deviceStub,
  flushPromises,
  mockLivekitRoom,
  mockLocalParticipant,
  mockMediaDevices,
} from "../../../utils/test";
import { LocalMediaEncryptionError } from "../../../utils/errors";
import { Publisher } from "./Publisher";
import { type Connection } from "../remoteMembers/Connection";
import { type MuteStates } from "../../MuteStates";
import { type MediaDevices } from "../../MediaDevices";
import { cpuConstrained$ } from "../../cpuPressure";

describe("Publisher", () => {
  let scope: ObservableScope;
  let connection: Connection;
  let muteStates: MuteStates;
  beforeEach(() => {
    muteStates = {
      audio: {
        enabled$: constant(false),
        unsetHandler: vi.fn(),
        setHandler: vi.fn(),
      },
      video: {
        enabled$: constant(false),
        unsetHandler: vi.fn(),
        setHandler: vi.fn(),
      },
    } as unknown as MuteStates;
    scope = new ObservableScope();
    connection = {
      state$: constant(LivekitConenctionState.Connected),
      livekitRoom: mockLivekitRoom({
        localParticipant: mockLocalParticipant({}),
      }),
    } as unknown as Connection;
  });

  afterEach(() => scope.end());

  it("stills the backdrop for this call only once the encoder runs out of CPU", () => {
    const localParticipant = mockLocalParticipant({});
    connection = {
      state$: constant(LivekitConenctionState.Connected),
      livekitRoom: mockLivekitRoom({ localParticipant }),
    } as unknown as Connection;
    const call = new ObservableScope();
    new Publisher(
      call,
      connection,
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );
    expect(cpuConstrained$.value).toBe(false);
    localParticipant.emit(
      ParticipantEvent.LocalTrackCpuConstrained,
      {} as LocalVideoTrack,
      {} as LocalTrackPublication,
    );
    expect(cpuConstrained$.value).toBe(true);
    // The next call starts with a moving backdrop again.
    call.end();
    expect(cpuConstrained$.value).toBe(false);
  });

  it("enables E2EE when the LiveKit room has E2EE configured", () => {
    const livekitRoom = mockLivekitRoom({
      hasE2EESetup: true,
      localParticipant: mockLocalParticipant({}),
      setE2EEEnabled: vi.fn().mockResolvedValue(undefined),
    });
    connection = {
      state$: constant(LivekitConenctionState.Connected),
      livekitRoom,
    } as unknown as Connection;

    new Publisher(
      scope,
      connection,
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );

    expect(livekitRoom.setE2EEEnabled).toHaveBeenCalledOnce();
    expect(livekitRoom.setE2EEEnabled).toHaveBeenCalledWith(true);
  });

  it("withholds local publication until the room acknowledges encryption", async () => {
    const activation = Promise.withResolvers<void>();
    const localParticipant = mockLocalParticipant({
      createTracks: vi
        .fn()
        .mockResolvedValue([{ kind: "audio", mute: vi.fn() }]),
      publishTrack: vi.fn().mockResolvedValue(undefined),
    });
    const livekitRoom = mockLivekitRoom({
      hasE2EESetup: true,
      localParticipant,
      setE2EEEnabled: vi.fn().mockReturnValue(activation.promise),
    });
    const publisher = new Publisher(
      scope,
      { livekitRoom, state$: connection.state$ },
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );
    await publisher.createAndSetupTracks();
    await publisher.startPublishing();
    expect(localParticipant.publishTrack).not.toHaveBeenCalled();

    activation.resolve();
    await flushPromises();
    await publisher.startPublishing();
    expect(localParticipant.publishTrack).toHaveBeenCalledOnce();
  });

  it("blocks the mic and camera from starting before encryption but still allows muting", async () => {
    const activation = Promise.withResolvers<void>();
    const setMicrophoneEnabled = vi.fn().mockResolvedValue(undefined);
    const setCameraEnabled = vi.fn().mockResolvedValue(undefined);
    const localParticipant = mockLocalParticipant({
      createTracks: vi.fn().mockResolvedValue([]),
      setMicrophoneEnabled,
      setCameraEnabled,
    });
    const livekitRoom = mockLivekitRoom({
      hasE2EESetup: true,
      localParticipant,
      setE2EEEnabled: vi.fn().mockReturnValue(activation.promise),
    });
    const publisher = new Publisher(
      scope,
      { livekitRoom, state$: connection.state$ },
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );
    await publisher.createAndSetupTracks();
    const [updateMic] = vi.mocked(muteStates.audio.setHandler).mock.calls[0];
    const [updateCamera] = vi.mocked(muteStates.video.setHandler).mock.calls[0];
    await updateMic(true);
    await updateCamera(true);
    await updateMic(false);
    await updateCamera(false);
    expect(setMicrophoneEnabled.mock.calls).toEqual([[false]]);
    expect(setCameraEnabled.mock.calls).toEqual([[false]]);

    activation.resolve();
    await flushPromises();
    await updateMic(true);
    await updateCamera(true);
    expect(setMicrophoneEnabled.mock.calls).toEqual([[false], [true]]);
    expect(setCameraEnabled.mock.calls).toEqual([[false], [true]]);

    const lateMic = Promise.withResolvers<undefined>();
    const lateCamera = Promise.withResolvers<undefined>();
    setMicrophoneEnabled.mockReturnValueOnce(lateMic.promise);
    setCameraEnabled.mockReturnValueOnce(lateCamera.promise);
    const enablingMic = updateMic(true);
    const enablingCamera = updateCamera(true);
    publisher.retire();
    lateMic.resolve(undefined);
    lateCamera.resolve(undefined);
    await Promise.all([enablingMic, enablingCamera]);
    expect(setMicrophoneEnabled).toHaveBeenLastCalledWith(false);
    expect(setCameraEnabled).toHaveBeenLastCalledWith(false);
  });

  it("exposes activation failure and retries without turning encryption off", async () => {
    const activation = vi
      .fn()
      .mockRejectedValueOnce(new Error("enable failed"))
      .mockResolvedValueOnce(undefined);
    const livekitRoom = mockLivekitRoom({
      hasE2EESetup: true,
      localParticipant: mockLocalParticipant({}),
      setE2EEEnabled: activation,
    });
    const publisher = new Publisher(
      scope,
      { livekitRoom, state$: connection.state$ },
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );
    await flushPromises();
    expect(publisher.encryptionState$.value).toBeInstanceOf(
      LocalMediaEncryptionError,
    );

    publisher.retryEncryption();
    await flushPromises();
    expect(publisher.encryptionState$.value).toBe("ready");
    expect(activation.mock.calls).toEqual([[true], [true]]);
  });

  it("retries pending SDK activation and ignores rejection from the timed-out attempt", async () => {
    const earlier = Promise.withResolvers<void>();
    const activation = vi
      .fn()
      .mockReturnValueOnce(earlier.promise)
      .mockResolvedValueOnce(undefined);
    const livekitRoom = mockLivekitRoom({
      hasE2EESetup: true,
      localParticipant: mockLocalParticipant({}),
      setE2EEEnabled: activation,
    });
    const publisher = new Publisher(
      scope,
      { livekitRoom, state$: connection.state$ },
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );
    publisher.retryEncryption(true);
    await flushPromises();
    earlier.reject(new Error("older setup"));
    await flushPromises();
    expect(publisher.encryptionState$.value).toBe("ready");
    expect(activation.mock.calls).toEqual([[true], [true]]);
  });

  it("ignores delayed activation completion after retiring the publisher", async () => {
    const activation = Promise.withResolvers<void>();
    const localParticipant = mockLocalParticipant({});
    const livekitRoom = mockLivekitRoom({
      hasE2EESetup: true,
      localParticipant,
      setE2EEEnabled: vi.fn().mockReturnValue(activation.promise),
    });
    const publisher = new Publisher(
      scope,
      { livekitRoom, state$: connection.state$ },
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );
    publisher.retire();
    activation.reject(new Error("old connection"));
    await flushPromises();
    expect(publisher.encryptionState$.value).toBe("pending");
    publisher.retryEncryption();
    expect(livekitRoom.setE2EEEnabled).toHaveBeenCalledOnce();
  });

  it("does not toggle E2EE when the LiveKit room has no E2EE setup", () => {
    const livekitRoom = mockLivekitRoom({
      hasE2EESetup: false,
      localParticipant: mockLocalParticipant({}),
    });
    connection = {
      state$: constant(LivekitConenctionState.Connected),
      livekitRoom,
    } as unknown as Connection;

    new Publisher(
      scope,
      connection,
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );

    expect(livekitRoom.setE2EEEnabled).not.toHaveBeenCalled();
  });

  it("throws if livekit room could not publish", async () => {
    const publisher = new Publisher(
      scope,
      connection,
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );

    // should do nothing if no tracks have been created yet.
    await publisher.startPublishing();
    expect(
      connection.livekitRoom.localParticipant.publishTrack,
    ).not.toHaveBeenCalled();

    (muteStates.audio.enabled$ as BehaviorSubject<boolean>).next(true);

    (
      connection.livekitRoom.localParticipant.createTracks as Mock
    ).mockResolvedValue([{}, {}]);

    await expect(publisher.createAndSetupTracks()).resolves.not.toThrow();
    expect(
      connection.livekitRoom.localParticipant.createTracks,
    ).toHaveBeenCalledOnce();

    // failiour due to localParticipant.publishTrack
    (
      connection.livekitRoom.localParticipant.publishTrack as Mock
    ).mockRejectedValue(Error("testError"));

    await expect(publisher.startPublishing()).rejects.toThrow(
      new Error("testError"),
    );

    // Microphone and camera are published together (#188), so both were
    // tried, and the failure is still reported.
    expect(
      connection.livekitRoom.localParticipant.publishTrack,
    ).toHaveBeenCalledTimes(2);

    // success case
    (
      connection.livekitRoom.localParticipant.publishTrack as Mock
    ).mockResolvedValue({});

    await expect(publisher.startPublishing()).resolves.not.toThrow();

    expect(
      connection.livekitRoom.localParticipant.publishTrack,
    ).toHaveBeenCalledTimes(4);
  });

  it("takes the camera off air again when the microphone fails to publish (#188)", async () => {
    const mic = { kind: "audio", id: "mic" };
    const camera = { kind: "video", id: "camera" };
    (muteStates.audio.enabled$ as BehaviorSubject<boolean>).next(true);
    const localParticipant = connection.livekitRoom
      .localParticipant as unknown as {
      createTracks: Mock;
      publishTrack: Mock;
      unpublishTrack?: Mock;
    };
    localParticipant.createTracks.mockResolvedValue([mic, camera]);
    localParticipant.publishTrack.mockImplementation(async (track) =>
      track === mic ? Promise.reject(Error("mic failed")) : Promise.resolve({}),
    );
    localParticipant.unpublishTrack = vi.fn().mockResolvedValue(undefined);
    const publisher = new Publisher(
      scope,
      connection,
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );
    await publisher.createAndSetupTracks();

    await expect(publisher.startPublishing()).rejects.toThrow("mic failed");

    expect(localParticipant.publishTrack).toHaveBeenCalledTimes(2);
    expect(localParticipant.unpublishTrack).toHaveBeenCalledExactlyOnceWith(
      camera,
    );
  });

  it("joins with microphone and camera both off: a muted microphone, no camera (#116)", async () => {
    // The host's pre-join check said "both off". The call must still join,
    // and nothing may be heard or seen until the person switches it on.
    const micTrack = {
      kind: "audio",
      mute: vi.fn().mockResolvedValue(undefined),
    };
    (
      connection.livekitRoom.localParticipant.createTracks as Mock
    ).mockResolvedValue([micTrack]);
    const publisher = new Publisher(
      scope,
      connection,
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );

    await expect(publisher.createAndSetupTracks()).resolves.toBeUndefined();

    expect(
      connection.livekitRoom.localParticipant.createTracks,
    ).toHaveBeenCalledExactlyOnceWith({ audio: true, video: false });
    expect(micTrack.mute).toHaveBeenCalledOnce();
    expect(publisher.tracks$.value).toEqual([micTrack]);
  });

  it("does not hand over a microphone it could not mute (#116)", async () => {
    const micTrack = {
      kind: "audio",
      mute: vi.fn().mockRejectedValue(new Error("no")),
      stop: vi.fn(),
    };
    (
      connection.livekitRoom.localParticipant.createTracks as Mock
    ).mockResolvedValue([micTrack]);
    const publisher = new Publisher(
      scope,
      connection,
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );

    await expect(publisher.createAndSetupTracks()).rejects.toThrow("no");
    expect(micTrack.stop).toHaveBeenCalledOnce();
    expect(publisher.tracks$.value).toEqual([]);
  });

  it("propagates media permission failures to the caller", async () => {
    (muteStates.audio.enabled$ as BehaviorSubject<boolean>).next(true);
    const permissionError = new DOMException(
      "Permission denied",
      "NotAllowedError",
    );
    (
      connection.livekitRoom.localParticipant.createTracks as Mock
    ).mockRejectedValue(permissionError);

    const publisher = new Publisher(
      scope,
      connection,
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );

    await expect(publisher.createAndSetupTracks()).rejects.toBe(
      permissionError,
    );
  });

  it("retries track creation without installing mute handlers twice", async () => {
    (muteStates.audio.enabled$ as BehaviorSubject<boolean>).next(true);
    const permissionError = new DOMException(
      "Permission denied",
      "NotAllowedError",
    );
    (connection.livekitRoom.localParticipant.createTracks as Mock)
      .mockRejectedValueOnce(permissionError)
      .mockResolvedValueOnce([{}, {}]);

    const makeHandlerInstaller = (): Mock => {
      const installer = vi.fn(() => {
        if (installer.mock.calls.length > 1) {
          throw new Error("Multiple mute state handlers are not supported");
        }
      });
      return installer;
    };
    muteStates.audio.setHandler = makeHandlerInstaller();
    muteStates.video.setHandler = makeHandlerInstaller();

    const publisher = new Publisher(
      scope,
      connection,
      mockMediaDevices({}),
      muteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );

    await expect(publisher.createAndSetupTracks()).rejects.toBe(
      permissionError,
    );
    await expect(publisher.createAndSetupTracks()).resolves.not.toThrow();
    expect(muteStates.audio.setHandler).toHaveBeenCalledOnce();
    expect(muteStates.video.setHandler).toHaveBeenCalledOnce();
  });
});

// Ported from upstream element-hq/element-call#4498 (17e3c02a,
// LivekitMediaTrack.test.ts): a failed switch returns to the device it had.
describe("Publisher device switch", () => {
  let scope: ObservableScope;
  beforeEach(() => {
    scope = new ObservableScope();
  });
  afterEach(() => scope.end());

  /** Our own camera, open on cam-1, in a room whose device switch the test decides. */
  function cameraOnCam1AskedForCam2(
    switchActiveDevice: Mock,
    track: { isMuted?: boolean; isUpstreamPaused?: boolean } = {},
  ): void {
    const livekitRoom = mockLivekitRoom({
      state: LivekitConenctionState.Connected,
      localParticipant: mockLocalParticipant({
        getTrackPublication: vi.fn().mockReturnValue({
          track: { isMuted: false, isUpstreamPaused: false, ...track },
        }),
      }),
      getActiveDevice: vi.fn().mockReturnValue("cam-1"),
      switchActiveDevice,
    });
    new Publisher(
      scope,
      {
        livekitRoom,
        state$: constant(LivekitConenctionState.Connected),
      } as unknown as Connection,
      mockMediaDevices({
        videoInput: {
          ...deviceStub,
          selected$: constant({ id: "cam-2" }),
        } as unknown as MediaDevices["videoInput"],
      }),
      {
        audio: { enabled$: constant(false), setHandler: vi.fn() },
        video: { enabled$: constant(false), setHandler: vi.fn() },
      } as unknown as MuteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );
  }

  it("puts the selected audio output back when LiveKit moves it", async () => {
    // Firefox: our selection is the virtual "" browser default. On a
    // devicechange LiveKit moves an output it cannot find in the device list
    // to the first physical one.
    let activeOutput = "";
    const switchActiveDevice = vi.fn(async (kind: string, id: string) => {
      if (kind === "audiooutput") activeOutput = id;
      return Promise.resolve(true);
    });
    const livekitRoom = mockLivekitRoom({
      state: LivekitConenctionState.Connected,
      localParticipant: mockLocalParticipant({
        getTrackPublication: vi.fn().mockReturnValue(undefined),
      }),
      getActiveDevice: vi.fn((kind: MediaDeviceKind) =>
        kind === "audiooutput" ? activeOutput : undefined,
      ),
      switchActiveDevice,
    });
    new Publisher(
      scope,
      {
        livekitRoom,
        state$: constant(LivekitConenctionState.Connected),
      } as unknown as Connection,
      mockMediaDevices({
        audioOutput: {
          ...deviceStub,
          selected$: constant({ id: "" }),
        } as unknown as MediaDevices["audioOutput"],
      }),
      {
        audio: { enabled$: constant(false), setHandler: vi.fn() },
        video: { enabled$: constant(false), setHandler: vi.fn() },
      } as unknown as MuteStates,
      constant({ supported: false, processor: undefined }),
      logger,
    );
    await flushPromises();
    expect(switchActiveDevice).not.toHaveBeenCalled();

    activeOutput = "speakers-1";
    livekitRoom.emit(
      RoomEvent.ActiveDeviceChanged,
      "audiooutput",
      "speakers-1",
    );
    await flushPromises();

    expect(switchActiveDevice).toHaveBeenCalledWith("audiooutput", "");
    expect(activeOutput).toBe("");
  });

  it("returns to the device it had where the one asked for does not open", async () => {
    const switchActiveDevice = vi
      .fn()
      .mockRejectedValueOnce(new Error("gone"))
      .mockResolvedValue(true);

    cameraOnCam1AskedForCam2(switchActiveDevice);
    await flushPromises();

    expect(switchActiveDevice.mock.calls).toEqual([
      ["videoinput", "cam-2"],
      ["videoinput", "cam-1"],
    ]);
  });

  it("reports the switch that failed where the return fails too", async () => {
    const gone = new Error("gone");
    const switchActiveDevice = vi
      .fn()
      .mockRejectedValueOnce(gone)
      .mockRejectedValue(new Error("busy"));
    const error = vi.spyOn(logger, "error").mockImplementation(() => {});

    cameraOnCam1AskedForCam2(switchActiveDevice);
    await flushPromises();

    expect(switchActiveDevice).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledWith(
      "Failed to sync videoinput device with LiveKit",
      gone,
    );
    error.mockRestore();
  });

  // It is stopped, and opens the device LiveKit remembers on turning on
  it("does not return a camera that is off to its device", async () => {
    const switchActiveDevice = vi.fn().mockRejectedValue(new Error("gone"));

    cameraOnCam1AskedForCam2(switchActiveDevice, { isMuted: true });
    await flushPromises();

    expect(switchActiveDevice).toHaveBeenCalledOnce();
  });

  // ORISO: the restart resumes the upstream, and the media gate in
  // LocalMember pauses it again on UpstreamResumed (#244). Without the return
  // the gate would later resume a stopped track.
  it("returns a camera the media gate paused to its device", async () => {
    const switchActiveDevice = vi
      .fn()
      .mockRejectedValueOnce(new Error("gone"))
      .mockResolvedValue(true);

    cameraOnCam1AskedForCam2(switchActiveDevice, { isUpstreamPaused: true });
    await flushPromises();

    expect(switchActiveDevice.mock.calls).toEqual([
      ["videoinput", "cam-2"],
      ["videoinput", "cam-1"],
    ]);
  });
});
