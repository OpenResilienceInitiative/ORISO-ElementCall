/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, vi, afterEach, beforeEach, test } from "vitest";
import { type FC } from "react";
import { fireEvent, render } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { BrowserRouter } from "react-router-dom";

import { MediaDevicesContext } from "./MediaDevicesContext";
import { useAudioContext } from "./useAudioContext";
import { soundEffectVolume as soundEffectVolumeSetting } from "./settings/settings";
import { mockMediaDevices } from "./utils/test";
import { constant } from "./state/Behavior";

const staticSounds = Promise.resolve({
  aSound: new ArrayBuffer(0),
});

const TestComponent: FC = () => {
  const audioCtx = useAudioContext({
    sounds: staticSounds,
    latencyHint: "balanced",
  });
  if (!audioCtx) {
    return null;
  }
  return (
    <>
      <button onClick={() => void audioCtx.playSound("aSound")}>
        Valid sound
      </button>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any*/}
      <button onClick={() => void audioCtx.playSound("not-valid" as any)}>
        Invalid sound
      </button>
    </>
  );
};
const TestComponentWrapper: FC = () => {
  return (
    <BrowserRouter>
      <TestComponent />
    </BrowserRouter>
  );
};

const gainNode = vi.mocked(
  {
    connect: (node: AudioNode) => node,
    gain: {
      setValueAtTime: vi.fn(),
      value: 1,
    },
  },
  true,
);
const panNode = vi.mocked(
  {
    connect: (node: AudioNode) => node,
    pan: {
      setValueAtTime: vi.fn(),
      value: 0,
    },
  },
  true,
);
/**
 * A shared audio context test instance.
 * It can also be used to mock the `AudioContext` constructor in tests:
 * `vi.stubGlobal("AudioContext", () => testAudioContext);`
 */
export const testAudioContext = {
  gain: gainNode,
  pan: panNode,
  setSinkId: vi.fn().mockResolvedValue(undefined),
  decodeAudioData: vi.fn().mockReturnValue(1),
  createBufferSource: vi.fn().mockReturnValue(
    vi.mocked({
      connect: (v: unknown) => v,
      start: () => {},
      addEventListener: (_name: string, cb: () => void) => cb(),
    }),
  ),
  createGain: vi.fn().mockReturnValue(gainNode),
  createStereoPanner: vi.fn().mockReturnValue(panNode),
  close: vi.fn().mockResolvedValue(undefined),
  state: "running" as AudioContextState,
  /** Suspends under way. */
  suspending: 0,
  // Like a browser, the state changes only when the promise settles, a little
  // later: until then a suspending context still reads "running".
  suspend: vi.fn(async function (this: {
    state: AudioContextState;
    suspending: number;
  }) {
    this.suspending++;
    await new Promise((r) => setTimeout(r, 200));
    this.state = "suspended";
    this.suspending--;
  }),
  resume: vi.fn(async function (this: { state: AudioContextState }) {
    await new Promise((r) => setTimeout(r, 5));
    this.state = "running";
  }),
};
export const TestAudioContextConstructor = vi.fn(() => testAudioContext);

let user: UserEvent;
beforeEach(() => {
  vi.stubGlobal("AudioContext", TestAudioContextConstructor);
  testAudioContext.state = "running";
  testAudioContext.suspending = 0;
  user = userEvent.setup();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

test("can play a single sound", async () => {
  const { findByText } = render(
    <MediaDevicesContext value={mockMediaDevices({})}>
      <TestComponentWrapper />
    </MediaDevicesContext>,
  );
  await user.click(await findByText("Valid sound"));
  await vi.waitFor(() =>
    expect(testAudioContext.createBufferSource).toHaveBeenCalledOnce(),
  );
});

test("will ignore sounds that are not registered", async () => {
  const { findByText } = render(
    <MediaDevicesContext value={mockMediaDevices({})}>
      <TestComponentWrapper />
    </MediaDevicesContext>,
  );
  await user.click(await findByText("Invalid sound"));
  expect(testAudioContext.createBufferSource).not.toHaveBeenCalled();
});

test("will use the correct device", () => {
  render(
    <MediaDevicesContext
      value={mockMediaDevices({
        audioOutput: {
          available$: constant(new Map<never, never>()),
          selected$: constant({ id: "chosen-device", virtualEarpiece: false }),
          select: () => {},
        },
      })}
    >
      <TestComponentWrapper />
    </MediaDevicesContext>,
  );
  expect(testAudioContext.createBufferSource).not.toHaveBeenCalled();
  expect(testAudioContext.setSinkId).toHaveBeenCalledWith("chosen-device");
});

test("will use the correct volume level", async () => {
  soundEffectVolumeSetting.setValue(0.33);
  const { findByText } = render(
    <MediaDevicesContext value={mockMediaDevices({})}>
      <TestComponentWrapper />
    </MediaDevicesContext>,
  );
  await user.click(await findByText("Valid sound"));
  await vi.waitFor(() =>
    expect(testAudioContext.gain.gain.setValueAtTime).toHaveBeenCalledWith(
      0.33,
      0,
    ),
  );
  expect(testAudioContext.pan.pan.setValueAtTime).toHaveBeenCalledWith(0, 0);
});

test("will use the pan if earpiece is selected", async () => {
  const { findByText } = render(
    <MediaDevicesContext
      value={mockMediaDevices({
        audioOutput: {
          available$: constant(new Map<never, never>()),
          selected$: constant({ id: "chosen-device", virtualEarpiece: true }),
          select: () => {},
        },
      })}
    >
      <TestComponentWrapper />
    </MediaDevicesContext>,
  );
  await user.click(await findByText("Valid sound"));
  await vi.waitFor(() =>
    expect(testAudioContext.pan.pan.setValueAtTime).toHaveBeenCalledWith(1, 0),
  );

  expect(testAudioContext.gain.gain.setValueAtTime).toHaveBeenCalledWith(
    soundEffectVolumeSetting.getValue() * 0.1,
    0,
  );
});

/*
 * A running AudioContext keeps the audio thread and the output device busy
 * whether or not it plays anything; a call holds several of them for its
 * whole length (#225). Between sounds they rest.
 */
test("never starts a sound on a context that is going to sleep", async () => {
  // A sound started while a suspend is still under way would sit on a
  // stopped clock and never end; leaving the call waits for that sound.
  const statesAtStart: string[] = [];
  const source = (): ReturnType<typeof testAudioContext.createBufferSource> => {
    statesAtStart.push(
      testAudioContext.suspending > 0
        ? "going to sleep"
        : testAudioContext.state,
    );
    return {
      connect: (v: unknown) => v,
      start: (): void => {},
      addEventListener: (_name: string, cb: () => void): void => cb(),
    };
  };
  testAudioContext.createBufferSource
    .mockImplementationOnce(source)
    .mockImplementationOnce(source);
  const { findByText } = render(
    <MediaDevicesContext value={mockMediaDevices({})}>
      <TestComponentWrapper />
    </MediaDevicesContext>,
  );
  const button = await findByText("Valid sound");
  await vi.waitFor(() => expect(testAudioContext.state).toBe("suspended"));
  // Two sounds back to back: the second one comes while the context is
  // falling asleep after the first.
  fireEvent.click(button);
  await vi.waitFor(() =>
    expect(testAudioContext.suspend).toHaveBeenCalledTimes(2),
  );
  fireEvent.click(button);
  await vi.waitFor(() => expect(statesAtStart).toHaveLength(2));
  expect(statesAtStart).toEqual(["running", "running"]);
});

test("rests the context while no sound plays", async () => {
  const { findByText } = render(
    <MediaDevicesContext value={mockMediaDevices({})}>
      <TestComponentWrapper />
    </MediaDevicesContext>,
  );
  await findByText("Valid sound");
  expect(testAudioContext.suspend).toHaveBeenCalled();
  await vi.waitFor(() => expect(testAudioContext.state).toBe("suspended"));
});

test("wakes the context to play a sound and rests it afterwards", async () => {
  const { findByText } = render(
    <MediaDevicesContext value={mockMediaDevices({})}>
      <TestComponentWrapper />
    </MediaDevicesContext>,
  );
  await user.click(await findByText("Valid sound"));
  await vi.waitFor(() =>
    expect(testAudioContext.createBufferSource).toHaveBeenCalled(),
  );
  expect(testAudioContext.resume).toHaveBeenCalled();
  expect(testAudioContext.resume.mock.invocationCallOrder[0]).toBeLessThan(
    testAudioContext.createBufferSource.mock.invocationCallOrder[0],
  );
  await vi.waitFor(() => expect(testAudioContext.state).toBe("suspended"));
});
