/*
Copyright 2023-2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type IWidgetApiRequest } from "matrix-widget-api";
import { logger } from "matrix-js-sdk/lib/logger";
import {
  BehaviorSubject,
  combineLatest,
  distinctUntilChanged,
  firstValueFrom,
  fromEvent,
  map,
  merge,
  Observable,
  of,
  Subject,
  switchMap,
  withLatestFrom,
} from "rxjs";

import { type MediaDevices, type MediaDevice } from "../state/MediaDevices";
import { ElementWidgetActions, widget } from "../widget";
import { Config } from "../config/Config";
import { getUrlParams } from "../UrlParams";
import { type ObservableScope } from "./ObservableScope";
import { type Behavior, constant } from "./Behavior";

interface MuteStateData {
  enabled$: Observable<boolean>;
  syncing$: Observable<boolean>;
  set: ((enabled: boolean) => void) | null;
  toggle: (() => void) | null;
}

export type Handler = (desired: boolean) => Promise<boolean>;
const defaultHandler: Handler = async (desired) => Promise.resolve(desired);

/**
 * Internal class - exported only for testing purposes.
 * Do not use directly outside of tests.
 */
export class MuteState<Label, Selected> {
  // TODO: rewrite this to explain behavior, it is not understandable, and cannot add logging
  private readonly enabledByDefault$ =
    // In upstream Element Call, the default mute state depends on `skipLobby`
    // and whether the user has already "joined" the call. For the ORISO
    // integration we want a much simpler behaviour: if the feature is enabled
    // in config, start with the track **unmuted** and let the user (or host
    // app) mute it explicitly.
    //
    // This keeps mic/camera ON by default for local media, which avoids the
    // "audio and video is false" failure in `Publisher.createAndSetupTracks`
    // when joining calls programmatically from the host app.
    this.enabledByConfig ? of(true) : of(false);

  private readonly handler$ = new BehaviorSubject(defaultHandler);

  public setHandler(handler: Handler): void {
    if (this.handler$.value !== defaultHandler)
      throw new Error("Multiple mute state handlers are not supported");
    this.handler$.next(handler);
  }

  public unsetHandler(): void {
    this.handler$.next(defaultHandler);
  }

  private readonly canControlDevices$ = combineLatest([
    this.device.available$,
    this.forceMute$,
  ]).pipe(
    map(([available, forceMute]) => {
      // ORIGINAL UPSTREAM BEHAVIOUR:
      //   return !forceMute && available.size > 0;
      //
      // In the ORISO integration, Element Call runs as a standalone app inside
      // an iframe. Browsers often report an empty device list (`available.size === 0`)
      // until after getUserMedia has been called at least once, which caused
      // `canControlDevices` to be false, the mute state to be forced off, and
      // ultimately `createTracks({ audio:false, video:false })` to throw
      // "audio and video is false" – resulting in a blank call with no local media.
      //
      // To avoid this deadlock, we treat devices as controllable whenever we're
      // not in a forced‑mute state, even if `available.size` is currently zero.
      // LiveKit/Element Call will still handle actual getUserMedia errors.
      return !forceMute;
    }),
  );

  private readonly data$ = this.scope.behavior<MuteStateData>(
    this.canControlDevices$.pipe(
      distinctUntilChanged(),
      withLatestFrom(
        this.enabledByDefault$,
        (canControlDevices, enabledByDefault) => {
          logger.info(
            `MuteState: canControlDevices: ${canControlDevices}, enabled by default: ${enabledByDefault}`,
          );
          if (!canControlDevices) {
            logger.info(
              `MuteState: devices connected: ${canControlDevices}, disabling`,
            );
            // We need to sync the mute state with the handler
            // to ensure nothing is beeing published.
            this.handler$.value(false).catch((err) => {
              logger.error("MuteState-disable: handler error", err);
            });
            return {
              enabled$: of(false),
              syncing$: of(false),
              set: null,
              toggle: null,
            };
          }

          // Assume the default value only once devices are actually connected
          let enabled = enabledByDefault;
          // What the person last asked for. While the handler is still
          // switching, a toggle flips this rather than the device's current
          // state, so a second click undoes the first instead of repeating it.
          // Once idle, a toggle flips the actual state: if the handler refused
          // the last request (the media gate was closed), the next click must
          // try again, not cancel a request that never took effect.
          let latestDesired = enabledByDefault;
          const set$ = new Subject<boolean>();
          const toggle$ = new Subject<void>();
          const syncing$ = new BehaviorSubject(false);
          const desired$ = merge(
            set$,
            toggle$.pipe(
              map(() => !(syncing$.value ? latestDesired : enabled)),
            ),
          );
          const enabled$ = new Observable<boolean>((subscriber) => {
            subscriber.next(enabled);
            latestDesired = enabled;

            const sync = async (): Promise<void> => {
              if (enabled === latestDesired) {
                syncing$.next(false);
              } else {
                const previouslyEnabled = enabled;
                syncing$.next(true);
                try {
                  enabled = await firstValueFrom(
                    this.handler$.pipe(
                      switchMap(async (handler) => handler(latestDesired)),
                    ),
                  );
                } catch (e) {
                  // The device stays as it was. Without this the button would
                  // read busy and ignore every later click for the whole call.
                  syncing$.next(false);
                  throw e;
                }
                if (enabled === previouslyEnabled) {
                  syncing$.next(false);
                } else {
                  subscriber.next(enabled);
                  syncing$.next(true);
                  sync().catch((err) => {
                    // TODO: better error handling
                    logger.error("MuteState: handler error", err);
                  });
                }
              }
            };

            const s = desired$.subscribe((desired) => {
              latestDesired = desired;
              if (syncing$.value === false) {
                syncing$.next(true);
                sync().catch((err) => {
                  // TODO: better error handling
                  logger.error("MuteState: handler error", err);
                });
              }
            });
            return (): void => {
              s.unsubscribe();
              syncing$.complete();
            };
          });

          return {
            set: (enabled: boolean): void => set$.next(enabled),
            // Never dropped: a toggle while the handler runs flips the desired
            // state, and the sync loop brings the device there once the
            // running call returns.
            toggle: (): void => toggle$.next(),
            enabled$,
            syncing$,
          };
        },
      ),
    ),
  );

  public readonly enabled$: Behavior<boolean> = this.scope.behavior(
    this.data$.pipe(switchMap(({ enabled$ }) => enabled$)),
  );

  public readonly setEnabled$: Behavior<((enabled: boolean) => void) | null> =
    this.scope.behavior(this.data$.pipe(map(({ set }) => set)));

  public readonly toggle$: Behavior<(() => void) | null> = this.scope.behavior(
    this.data$.pipe(map(({ toggle }) => toggle)),
  );

  /** True while the mute handler is bringing the track to the desired state. */
  public readonly syncing$: Behavior<boolean> = this.scope.behavior(
    this.data$.pipe(switchMap(({ syncing$ }) => syncing$)),
  );

  public constructor(
    private readonly scope: ObservableScope,
    private readonly device: MediaDevice<Label, Selected>,
    joined$: Observable<boolean>,
    private readonly enabledByConfig: boolean,
    /**
     * An optional observable which, when it emits `true`, will force the mute.
     * Used for video to stop camera when earpiece mode is on.
     * @private
     */
    private readonly forceMute$: Observable<boolean>,
  ) {}
}

export class MuteStates {
  private readonly urlParams = getUrlParams();

  private readonly defaultAudioEnabled =
    Config.get().media_devices.enable_audio &&
    (this.urlParams.defaultAudioEnabled ?? true);

  private readonly defaultVideoEnabled =
    Config.get().media_devices.enable_video &&
    (this.urlParams.defaultVideoEnabled ??
      this.urlParams.callIntent !== "audio");

  /**
   *  True if the selected audio output device is an earpiece.
   *  Used to force-disable video when on earpiece.
   */
  private readonly isEarpiece$ = combineLatest(
    this.mediaDevices.audioOutput.available$,
    this.mediaDevices.audioOutput.selected$,
  ).pipe(
    map(([available, selected]) => {
      if (!selected?.id) return false;
      const device = available.get(selected.id);
      logger.info(`MuteStates: selected audio output device:`, device);
      return device?.type === "earpiece";
    }),
  );

  public readonly audio = new MuteState(
    this.scope,
    this.mediaDevices.audioInput,
    this.joined$,
    this.defaultAudioEnabled,
    constant(false),
  );
  public readonly video = new MuteState(
    this.scope,
    this.mediaDevices.videoInput,
    this.joined$,
    this.defaultVideoEnabled,
    this.urlParams.orisoDesign && this.urlParams.callIntent === "audio"
      ? constant(true)
      : this.isEarpiece$,
  );

  public constructor(
    private readonly scope: ObservableScope,
    private readonly mediaDevices: MediaDevices,
    private readonly joined$: Observable<boolean>,
  ) {
    if (widget !== null) {
      // Sync our mute states with the hosting client
      const widgetApiState$ = combineLatest(
        [this.audio.enabled$, this.video.enabled$],
        (audio, video) => ({ audio_enabled: audio, video_enabled: video }),
      );
      widgetApiState$.pipe(this.scope.bind()).subscribe((state) => {
        widget!.api.transport
          .send(ElementWidgetActions.DeviceMute, state)
          .catch((e) =>
            logger.warn("Could not send DeviceMute action to widget", e),
          );
      });

      // Also sync the hosting client's mute states back with ours
      const muteActions$ = fromEvent(
        widget.lazyActions,
        ElementWidgetActions.DeviceMute,
      ) as Observable<CustomEvent<IWidgetApiRequest>>;
      muteActions$
        .pipe(
          withLatestFrom(
            widgetApiState$,
            this.audio.setEnabled$,
            this.video.setEnabled$,
          ),
          this.scope.bind(),
        )
        .subscribe(([ev, state, setAudioEnabled, setVideoEnabled]) => {
          // First copy the current state into our new state
          const newState = { ...state };
          // Update new state if there are any requested changes from the widget
          // action in `ev.detail.data`.
          if (
            ev.detail.data.audio_enabled != null &&
            typeof ev.detail.data.audio_enabled === "boolean" &&
            setAudioEnabled !== null
          ) {
            newState.audio_enabled = ev.detail.data.audio_enabled;
            setAudioEnabled(newState.audio_enabled);
          }
          if (
            ev.detail.data.video_enabled != null &&
            typeof ev.detail.data.video_enabled === "boolean" &&
            setVideoEnabled !== null
          ) {
            newState.video_enabled = ev.detail.data.video_enabled;
            setVideoEnabled(newState.video_enabled);
          }
          widget!.api.transport.reply(ev.detail, newState);
        });
    }
  }
}
