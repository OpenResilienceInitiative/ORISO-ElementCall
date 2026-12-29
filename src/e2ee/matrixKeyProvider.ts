/*
Copyright 2023, 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { BaseKeyProvider } from "livekit-client";
import { logger } from "matrix-js-sdk/lib/logger";
import {
  type CallMembership,
  type MatrixRTCSession,
  type MatrixRTCSessionEventHandlerMap,
  MatrixRTCSessionEvent,
} from "matrix-js-sdk/lib/matrixrtc";
import { BehaviorSubject } from "rxjs";

import { type Behavior } from "../state/Behavior";
import { LocalMediaEncryptionError } from "../utils/errors";

export type LocalMediaEncryptionState =
  | "pending"
  | "ready"
  | LocalMediaEncryptionError;

export interface LocalMediaKey {
  localKeyState$: Behavior<LocalMediaEncryptionState>;
  retryLocalKey: (retryPending?: boolean) => void;
}

export type LocalMatrixDevice = Pick<CallMembership, "userId" | "deviceId">;

type MatrixMediaKey = {
  participantId: string;
  bytes: Uint8Array;
  index: number;
};

export class MatrixKeyProvider
  extends BaseKeyProvider
  implements LocalMediaKey
{
  private rtcSession?: MatrixRTCSession;
  /** Index of the last key set for the local participant. */
  private latestLocalKeyIndex = 0;
  private pendingLocalKey?: MatrixMediaKey;
  private localImportRevision = 0;
  private readonly localKeyStateSubject$ =
    new BehaviorSubject<LocalMediaEncryptionState>("pending");
  public readonly localKeyState$: Behavior<LocalMediaEncryptionState> =
    this.localKeyStateSubject$;

  public constructor(private readonly localDevice: LocalMatrixDevice) {
    super({ ratchetWindowSize: 10, keyringSize: 256 });
  }

  public setRTCSession(rtcSession?: MatrixRTCSession): void {
    if (this.rtcSession === rtcSession) return;
    this.rtcSession?.off(
      MatrixRTCSessionEvent.EncryptionKeyChanged,
      this.onEncryptionKeyChanged,
    );
    ++this.localImportRevision;
    this.pendingLocalKey = undefined;
    this.rtcSession = rtcSession;
    this.localKeyStateSubject$.next("pending");

    rtcSession?.on(
      MatrixRTCSessionEvent.EncryptionKeyChanged,
      this.onEncryptionKeyChanged,
    );
    rtcSession?.reemitEncryptionKeys();
  }

  public retryLocalKey = (retryPending = false): void => {
    const state = this.localKeyStateSubject$.value;
    if (state === "ready" || (state === "pending" && !retryPending)) return;
    if (this.pendingLocalKey) this.importLocalKey(this.pendingLocalKey);
    else this.rtcSession?.reemitEncryptionKeys();
  };

  private importLocalKey(key: MatrixMediaKey): void {
    const revision = ++this.localImportRevision;
    this.pendingLocalKey = key;
    this.localKeyStateSubject$.next("pending");
    void this.importKey(key, revision);
  }

  // The backend identity is opaque. Decide which device is local using Matrix,
  // then keep the SDK's LiveKit identity intact, including across retries.
  private readonly onEncryptionKeyChanged: MatrixRTCSessionEventHandlerMap[MatrixRTCSessionEvent.EncryptionKeyChanged] =
    (bytes, index, membership, participantId) => {
      const key: MatrixMediaKey = { bytes, index, participantId };
      if (
        membership.userId === this.localDevice.userId &&
        membership.deviceId === this.localDevice.deviceId
      ) {
        this.importLocalKey(key);
      } else {
        void this.importKey(key);
      }
    };

  /**
   * When a LiveKit room (re)connects, livekit-client >= 2.17.3 makes a stored
   * key the current one only if its index equals this value. The base class
   * returns the last index set for ANY participant, so after a remote
   * participant rotated to another index, a new room's local sender could
   * stay on an old key (or on index 0 with no key). Only the local
   * participant's current index matters for sending; receivers read the key
   * index from every frame.
   */
  public override getLatestManuallySetKeyIndex(): number {
    return this.latestLocalKeyIndex;
  }

  private async importKey(
    { bytes, index, participantId }: MatrixMediaKey,
    localRevision?: number,
  ): Promise<void> {
    const session = this.rtcSession;
    const isCurrent = (): boolean =>
      this.rtcSession === session &&
      (localRevision === undefined ||
        localRevision === this.localImportRevision);
    try {
      const keyMaterial = await crypto.subtle.importKey(
        "raw",
        // WebCrypto expects bytes in a plain ArrayBuffer.
        bytes as Uint8Array<ArrayBuffer>,
        "HKDF",
        false,
        ["deriveBits", "deriveKey"],
      );
      // A late import must never replace the current sender key in LiveKit.
      if (!isCurrent()) return;
      if (localRevision !== undefined) {
        this.latestLocalKeyIndex = index;
      }
      this.onSetEncryptionKey(keyMaterial, participantId, index);
      if (localRevision !== undefined) {
        this.pendingLocalKey = undefined;
        this.localKeyStateSubject$.next("ready");
      }
    } catch (error) {
      if (!isCurrent()) return;
      logger.error("Failed to prepare a media key for LiveKit");
      if (localRevision !== undefined) {
        this.localKeyStateSubject$.next(new LocalMediaEncryptionError(error));
      }
    }
  }
}
