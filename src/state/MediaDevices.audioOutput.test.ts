/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BehaviorSubject } from "rxjs";

import { ObservableScope } from "./ObservableScope";
import { type MediaDevices } from "./MediaDevices";

// Ported from upstream element-hq/element-call#4244 (src/state/AudioOutput.test.ts).

// The browser's device lists, one per kind, as LiveKit would report them.
const lists = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@livekit/components-core", () => ({
  createMediaDeviceObserver: (kind: string): unknown => lists.get(kind),
}));

const getUrlParams = vi.hoisted(() => vi.fn());
vi.mock("../UrlParams", () => ({ getUrlParams }));

vi.hoisted(() => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string): string | null => values.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        values.set(key, value);
      },
      removeItem: (key: string): void => {
        values.delete(key);
      },
      clear: (): void => values.clear(),
    },
  });
});

const LAPTOP_SPEAKER = {
  deviceId: "EcUxTMu8He2wz+3Y8m/u0fy6M92pUk=",
  kind: "audiooutput",
  label: "Raptor AVS Speaker",
  groupId: "kSrdanhpEDLg3vN8z6Z9MJ1EdanB8zI+Q1dxA=",
} as unknown as MediaDeviceInfo;

const MONITOR_SPEAKER = {
  deviceId: "gBryZdAdC8I/rrJpr9r6R+rZzKkoIK5cpU=",
  kind: "audiooutput",
  label: "Raptor AVS HDMI / DisplayPort 1 Output",
  groupId: "kSrdanhpEDLg3vN8z6Z9MJ1EdanB8zI+Q1dxA=",
} as unknown as MediaDeviceInfo;

// No "default" pseudo-device in this list, as on Firefox.
const DEVICE_LIST_B = [LAPTOP_SPEAKER, MONITOR_SPEAKER];

describe("MediaDevices: audio output without a default pseudo-device", () => {
  let scope: ObservableScope;
  let speakers$: BehaviorSubject<MediaDeviceInfo[]>;

  beforeEach(() => {
    localStorage.clear();
    scope = new ObservableScope();
    lists.set("audioinput", new BehaviorSubject([]));
    lists.set("videoinput", new BehaviorSubject([]));
    speakers$ = new BehaviorSubject(DEVICE_LIST_B);
    lists.set("audiooutput", speakers$);
  });

  afterEach(() => {
    scope.end();
    vi.resetModules();
  });

  const create = async (): Promise<MediaDevices> => {
    getUrlParams.mockReturnValue({ controlledAudioDevices: false });
    const { MediaDevices } = await import("./MediaDevices");
    return new MediaDevices(scope);
  };

  it("lists the virtual browser default first", async () => {
    const devices = await create();
    expect([...devices.audioOutput.available$.value]).toEqual([
      ["", { type: "default", name: null }],
      [LAPTOP_SPEAKER.deviceId, { type: "name", name: LAPTOP_SPEAKER.label }],
      [MONITOR_SPEAKER.deviceId, { type: "name", name: MONITOR_SPEAKER.label }],
    ]);
  });

  it("selects the virtual browser default until the user picks something", async () => {
    const devices = await create();
    expect(devices.audioOutput.selected$.value).toEqual({
      id: "",
      virtualEarpiece: false,
    });

    devices.audioOutput.select(MONITOR_SPEAKER.deviceId);
    expect(devices.audioOutput.selected$.value).toEqual({
      id: MONITOR_SPEAKER.deviceId,
      virtualEarpiece: false,
    });
  });

  it("falls back to the browser default when the selected device disappears", async () => {
    const devices = await create();
    devices.audioOutput.select(MONITOR_SPEAKER.deviceId);

    // The monitor is unplugged (or a Bluetooth sink changes profile)
    speakers$.next([LAPTOP_SPEAKER]);

    // Rather than pinning some other physical device, let the browser route
    expect(devices.audioOutput.selected$.value).toEqual({
      id: "",
      virtualEarpiece: false,
    });
  });
});
