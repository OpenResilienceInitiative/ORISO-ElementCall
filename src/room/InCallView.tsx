/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { Button, IconButton, Text, Tooltip } from "@vector-im/compound-web";
import { type MatrixClient, type Room as MatrixRoom } from "matrix-js-sdk";
import {
  type CSSProperties,
  type FC,
  type PointerEvent,
  type TouchEvent,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode,
} from "react";
import useMeasure from "react-use-measure";
import { type MatrixRTCSession } from "matrix-js-sdk/lib/matrixrtc";
import classNames from "classnames";
import { BehaviorSubject, map } from "rxjs";
import { useObservable } from "observable-hooks";
import { logger as rootLogger } from "matrix-js-sdk/lib/logger";
import {
  ListBulletedIcon,
  VoiceCallSolidIcon,
  VolumeOnSolidIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import { useTranslation } from "react-i18next";

import { CallAppearanceContext } from "../useTheme";
import {
  followsHostAppearance as followsHostAppearanceFor,
  orisoHeaderTone,
} from "../oriso/hostAppearance";
import type { IWidgetApiRequest } from "matrix-widget-api";
import {
  EndCallButton,
  MicButton,
  VideoButton,
  ShareScreenButton,
  SettingsButton,
  ReactionToggleButton,
} from "../button";
import { Header, LeftNav, RightNav, RoomHeaderInfo } from "../Header";
import { type HeaderStyle, useUrlParams } from "../UrlParams";
import { useCallViewKeyboardShortcuts } from "../useCallViewKeyboardShortcuts";
import { ElementWidgetActions, widget } from "../widget";
import styles from "./InCallView.module.css";
import { GridTile } from "../tile/GridTile";
import { type OTelGroupCallMembership } from "../otel/OTelGroupCallMembership";
import { SettingsModal, defaultSettingsTab } from "../settings/SettingsModal";
import { useRageshakeRequestModal } from "../settings/submit-rageshake";
import { RageshakeRequestModal } from "./RageshakeRequestModal";
import { useWakeLock } from "../useWakeLock";
import { useMergedRefs } from "../useMergedRefs";
import { type MuteStates } from "../state/MuteStates";
import { type MatrixInfo } from "./VideoPreview";
import { InviteButton } from "../button/InviteButton";
import { LayoutToggle } from "./LayoutToggle";
import {
  type CallViewModel,
  createCallViewModel$,
  type GridMode,
} from "../state/CallViewModel/CallViewModel.ts";
import { Grid, type TileProps } from "../grid/Grid";
import { useInitial } from "../useInitial";
import { SpotlightTile } from "../tile/SpotlightTile";
import { type EncryptionSystem } from "../e2ee/sharedKeyManagement";
import { E2eeType } from "../e2ee/e2eeType";
import { LocalMediaEncryptionError } from "../utils/errors";
import { useSharePointer } from "../oriso/pointer/useSharePointer";
import { makeGridLayout } from "../grid/GridLayout";
import {
  type CallLayoutOutputs,
  type Alignment,
  defaultPipAlignment,
  defaultSpotlightAlignment,
} from "../grid/CallLayout";
import { makeOneOnOneLayout } from "../grid/OneOnOneLayout";
import { makeSpotlightExpandedLayout } from "../grid/SpotlightExpandedLayout";
import { makeSpotlightLandscapeLayout } from "../grid/SpotlightLandscapeLayout";
import { makeSpotlightPortraitLayout } from "../grid/SpotlightPortraitLayout";
import { makeOrisoGroveLayout } from "../grid/OrisoGroveLayout";
import { makeEinzelgespraechLayouts } from "../grid/EinzelgespraechLayout";
import { type StageView, ViewSwitcher } from "../oriso/ViewSwitcher";
import { KachelnPager } from "../oriso/KachelnPager";
import { AtmospherePicker } from "../oriso/AtmospherePicker";
import {
  ATMOSPHERE_CHOICE_KEY,
  type AtmosphereChoice,
  atmosphereLabel,
  readAtmosphereChoice,
  resolveAtmosphere,
} from "../oriso/atmosphereChoice";
import { useNameStyle } from "../oriso/nameStyle";
import { useNameSize } from "../oriso/nameSize";
import {
  type CallMenuProps,
  OrisoMobileMenu,
  OrisoToolbar,
} from "../oriso/OrisoToolbar";
import { LiveWaveBand } from "../oriso/WaveBand";
import {
  kreisNamesSpeakerBeside,
  PIP_BAND_BLOCK,
  speakerBandPlace,
} from "../oriso/speakerBand";
import { useStageScrolled } from "../oriso/useStageScrolled";
import { OrisoNotes } from "../oriso/OrisoNotes";
import { videoNotesWidth } from "../oriso/videoNotesWidth";
import { OrisoHeader } from "../oriso/OrisoHeader";
import { useOrisoWindow } from "../oriso/useOrisoWindow";
import { useHostOwnsLink } from "../oriso/useOrisoInviteAvailable";
import {
  type HostSharePlace,
  useOrisoHostShare,
  useOrisoHostSharePlace,
} from "../oriso/useOrisoHostShare";
import { useOrisoMediaState } from "../oriso/useOrisoMediaState";
import { useOrisoCounsellors } from "../oriso/useOrisoCounsellors";
import { CallDuration } from "../oriso/CallDuration";
import {
  conversationStartOf,
  OrisoWaitingContext,
} from "../oriso/waitingAlone";
import { useOrisoKnock } from "../oriso/useOrisoKnock";
import {
  OrisoStageContext,
  useOrisoIdentities,
} from "../oriso/useOrisoIdentities";
import { OrisoShapeStore, OrisoShapesContext } from "../oriso/useOrisoShape";
import { rectangularStage, roundStage } from "../oriso/shape";
import {
  type OrisoPins,
  OrisoPinsContext,
  OrisoViewContext,
  type OrisoView,
} from "../oriso/useOrisoView";
import {
  arrangementFor,
  isGroupPlan,
  resolveStageView,
  viewStorageKey,
} from "../oriso/stageViews";
import { stageTitle, stageTitleText } from "../oriso/stageTitle";
import { useLocalStorage } from "../useLocalStorage";
import { Atmosphere } from "../oriso/Atmosphere";
import { GridTileViewModel, type TileViewModel } from "../state/TileViewModel";
import {
  ReactionsSenderProvider,
  useReactionsSender,
} from "../reactions/useReactionsSender";
import { ReactionsAudioRenderer } from "./ReactionAudioRenderer";
import { ReactionsOverlay } from "./ReactionsOverlay";
import { CallEventAudioRenderer } from "./CallEventAudioRenderer";
import {
  debugTileLayout as debugTileLayoutSetting,
  matrixRTCMode as matrixRTCModeSetting,
  useSetting,
} from "../settings/settings";
import { ReactionsReader } from "../reactions/ReactionsReader";
import { LivekitRoomAudioRenderer } from "../livekit/MatrixAudioRenderer.tsx";
import { muteAllAudio$ } from "../state/MuteAllAudioModel.ts";
import { useMediaDevices } from "../MediaDevicesContext.ts";
import { InitialDeviceNotice } from "./InitialDeviceNotice";
import { EarpieceOverlay } from "./EarpieceOverlay.tsx";
import { useAppBarHidden, useAppBarSecondaryButton } from "../AppBar.tsx";
import { useBehavior } from "../useBehavior.ts";
import { Toast } from "../Toast.tsx";
import overlayStyles from "../Overlay.module.css";
import { Avatar, Size as AvatarSize } from "../Avatar";
import waitingStyles from "./WaitingForJoin.module.css";
import { prefetchSounds } from "../soundUtils";
import { useAudioContext } from "../useAudioContext";
import ringtoneMp3 from "../sound/ringtone.mp3?url";
import ringtoneOgg from "../sound/ringtone.ogg?url";
import { useTrackProcessorObservable$ } from "../livekit/TrackProcessorContext.tsx";
import { type Layout } from "../state/layout-types.ts";
import { ObservableScope } from "../state/ObservableScope.ts";
import { useKeyExchange } from "../e2ee/useKeyExchange";
import { KeyExchangeNotice } from "../e2ee/KeyExchangeNotice";

const logger = rootLogger.getChild("[InCallView]");

const maxTapDurationMs = 400;

// The notepad docks beside a group stage from this width (#112): 352px card
// plus margins still leave the stage most of a laptop screen.
const NOTES_DOCK_MIN_WIDTH = 900;
// The video 1:1 docks its narrower card (5a) from here: a sheet over the
// video stage would cover the person one is talking to.
const VIDEO_NOTES_DOCK_MIN_WIDTH = 720;
// The phone card, the same width at which the toolbar turns compact.
const NOTES_COMPACT_MAX_WIDTH = 400;
/*
 * A phone (S9, designs 5b/5d): at or below this width the call is the
 * mobile full screen — compact header with the ⋮, the wave band for groups,
 * a four-to-five button bar. The header's own breakpoint is the same.
 */
const MOBILE_MAX_WIDTH = 550;
// What the docked card takes from the stage: 352px plus 16px either side.
const NOTES_DOCK_INSET = 352 + 2 * 16;
const VIDEO_NOTES_GAP = 16;
// The card in the view ends just above the control bar; this keeps 12px of
// air between it and whatever the stage draws above it.
const NOTES_SHEET_CLEARANCE = 12;

export interface ActiveCallProps extends Omit<
  InCallViewProps,
  "vm" | "livekitRoom" | "connState"
> {
  e2eeSystem: EncryptionSystem;
  // TODO refactor those reasons into an enum
  onLeft: (
    reason: "user" | "timeout" | "decline" | "allOthersLeft" | "error",
  ) => void;
}

export const ActiveCall: FC<ActiveCallProps> = (props) => {
  const [vm, setVm] = useState<CallViewModel | null>(null);

  const urlParams = useUrlParams();
  const mediaDevices = useMediaDevices();
  const trackProcessorState$ = useTrackProcessorObservable$();
  useEffect(() => {
    logger.info("START CALL VIEW SCOPE");
    const scope = new ObservableScope();
    const reactionsReader = new ReactionsReader(scope, props.rtcSession);
    const {
      autoLeaveWhenOthersLeft,
      waitForCallPickup,
      sendNotificationType,
      orisoDesign,
      orisoCallType,
      callIntent,
    } = urlParams;
    const vm = createCallViewModel$(
      scope,
      props.rtcSession,
      props.matrixRoom,
      mediaDevices,
      props.muteStates,
      {
        encryptionSystem: props.e2eeSystem,
        autoLeaveWhenOthersLeft,
        waitForCallPickup: waitForCallPickup && sendNotificationType === "ring",
        // Which arrangement each window size gets; see `CallViewModelOptions`.
        orisoDesign,
        // A group conversation stays a group at two people (S6b), and a
        // video group is offered the video arrangements only (S7).
        orisoCallType,
        orisoCallIntent:
          callIntent === "audio" || callIntent === "video" ? callIntent : null,
        matrixRTCMode$: matrixRTCModeSetting.value$,
      },
      reactionsReader.raisedHands$,
      reactionsReader.reactions$,
      scope.behavior(trackProcessorState$),
    );
    // TODO move this somewhere else once we use the callViewModel in the lobby as well!
    vm.join();
    setVm(vm);

    vm.leave$.pipe(scope.bind()).subscribe(props.onLeft);

    return (): void => {
      logger.info("END CALL VIEW SCOPE");
      scope.end();
    };
  }, [
    props.rtcSession,
    props.matrixRoom,
    props.muteStates,
    props.e2eeSystem,
    props.onLeft,
    urlParams,
    mediaDevices,
    trackProcessorState$,
  ]);

  if (vm === null) return null;

  return (
    <ReactionsSenderProvider vm={vm} rtcSession={props.rtcSession}>
      <InCallView {...props} vm={vm} />
    </ReactionsSenderProvider>
  );
};

export interface InCallViewProps {
  client: MatrixClient;
  vm: CallViewModel;
  matrixInfo: MatrixInfo;
  rtcSession: MatrixRTCSession;
  matrixRoom: MatrixRoom;
  muteStates: MuteStates;
  header: HeaderStyle;
  otelGroupCallMembership?: OTelGroupCallMembership;
  onShareClick: (() => void) | null;
}

export const InCallView: FC<InCallViewProps> = ({
  client,
  vm,
  matrixInfo,
  matrixRoom,
  muteStates,
  rtcSession,

  header: headerStyle,
  onShareClick,
}) => {
  const { t } = useTranslation();
  const { supportsReactions, sendReaction, toggleRaisedHand } =
    useReactionsSender();

  useWakeLock();
  // TODO-MULTI-SFU This is unused now??
  // const connectionState = useObservableEagerState(vm.livekitConnectionState$);

  // annoyingly we don't get the disconnection reason this way,
  // only by listening for the emitted event
  // This needs to be done differential. with the vm connection state we start with Disconnected.
  // TODO-MULTI-SFU decide how to handle this properly
  // @BillCarsonFr
  // if (connectionState === ConnectionState.Disconnected)
  //   throw new ConnectionLostError();

  const containerRef1 = useRef<HTMLDivElement | null>(null);
  const [containerRef2, bounds] = useMeasure();
  // Merge the refs so they can attach to the same element
  const containerRef = useMergedRefs(containerRef1, containerRef2);

  const { showControls } = useUrlParams();

  const muteAllAudio = useBehavior(muteAllAudio$);
  // Call pickup state and display names are needed for waiting overlay/sounds
  const callPickupState = useBehavior(vm.callPickupState$);

  // Preload a waiting and decline sounds
  const pickupPhaseSoundCache = useInitial(async () => {
    return prefetchSounds({
      waiting: { mp3: ringtoneMp3, ogg: ringtoneOgg },
    });
  });

  const pickupPhaseAudio = useAudioContext({
    sounds: pickupPhaseSoundCache,
    latencyHint: "interactive",
    muted: muteAllAudio,
  });

  const audioEnabled = useBehavior(muteStates.audio.enabled$);
  const videoEnabled = useBehavior(muteStates.video.enabled$);
  const toggleAudio = useBehavior(muteStates.audio.toggle$);
  const toggleVideo = useBehavior(muteStates.video.toggle$);
  const audioSyncing = useBehavior(muteStates.audio.syncing$);
  const videoSyncing = useBehavior(muteStates.video.syncing$);
  const setAudioEnabled = useBehavior(muteStates.audio.setEnabled$);

  // This function incorrectly assumes that there is a camera and microphone, which is not always the case.
  // TODO: Make sure that this module is resilient when it comes to camera/microphone availability!
  useCallViewKeyboardShortcuts(
    containerRef1,
    toggleAudio,
    toggleVideo,
    setAudioEnabled,
    (reaction) => void sendReaction(reaction),
    () => void toggleRaisedHand(),
  );

  const audioParticipants = useBehavior(vm.audioParticipants$);
  const participantCount = useBehavior(vm.participantCount$);
  const participantUserIds = useBehavior(vm.participantUserIds$);
  const reconnecting = useBehavior(vm.reconnecting$);
  const windowMode = useBehavior(vm.windowMode$);
  const layout = useBehavior(vm.layout$);
  const tileStoreGeneration = useBehavior(vm.tileStoreGeneration$);
  const [debugTileLayout] = useSetting(debugTileLayoutSetting);
  const gridMode = useBehavior(vm.gridMode$);
  const showHeader = useBehavior(vm.showHeader$);
  const showFooter = useBehavior(vm.showFooter$);
  const earpieceMode = useBehavior(vm.earpieceMode$);
  const audioOutputSwitcher = useBehavior(vm.audioOutputSwitcher$);
  const sharingScreen = useBehavior(vm.sharingScreen$);
  const screenShareFailure = useBehavior(vm.screenShareFailure$);
  const localHandRaised = !!useBehavior(vm.handsRaised$)[
    `${client.getUserId()}:${client.getDeviceId()}`
  ];
  // One reaction at a time, as upstream's reaction menu (#234).
  const canReact = !useBehavior(vm.reactions$)[
    `${client.getUserId()}:${client.getDeviceId()}`
  ];

  const ringOverlay = useBehavior(vm.ringOverlay$);
  const fatalCallError = useBehavior(vm.fatalError$);
  const mediaError = useBehavior(vm.mediaError$);
  const isPopupMode = windowMode === "pip" || windowMode === "flat";
  // Stop the rendering and throw for the error boundary
  if (fatalCallError) {
    logger.debug("fatalCallError stop rendering", fatalCallError);
    throw fatalCallError;
  }

  // We need to set the proper timings on the animation based upon the sound length.
  const ringDuration = pickupPhaseAudio?.soundDuration["waiting"] ?? 1;
  useEffect((): (() => void) => {
    // The CSS animation includes the delay, so we must double the length of the sound.
    window.document.body.style.setProperty(
      "--call-ring-duration-s",
      `${ringDuration * 2}s`,
    );
    window.document.body.style.setProperty(
      "--call-ring-delay-s",
      `${ringDuration}s`,
    );
    // Remove properties when we unload.
    return () => {
      window.document.body.style.removeProperty("--call-ring-duration-s");
      window.document.body.style.removeProperty("--call-ring-delay-s");
    };
  }, [pickupPhaseAudio?.soundDuration, ringDuration]);

  // When waiting for pickup, loop a waiting sound
  useEffect((): void | (() => void) => {
    if (callPickupState !== "ringing" || !pickupPhaseAudio) return;
    const endSound = pickupPhaseAudio.playSoundLooping("waiting", ringDuration);
    return () => {
      void endSound().catch((e) => {
        logger.error("Failed to stop ringing sound", e);
      });
    };
  }, [callPickupState, pickupPhaseAudio, ringDuration]);

  // Waiting UI overlay
  const waitingOverlay: JSX.Element | null = useMemo(() => {
    return ringOverlay ? (
      <div className={classNames(overlayStyles.bg, waitingStyles.overlay)}>
        <div
          className={classNames(overlayStyles.content, waitingStyles.content)}
        >
          <div className={waitingStyles.pulse}>
            <Avatar
              id={ringOverlay.idForAvatar}
              name={ringOverlay.name}
              src={ringOverlay.avatarMxc}
              size={AvatarSize.XL}
            />
          </div>
          <Text size="md" className={waitingStyles.text}>
            {ringOverlay.text}
          </Text>
        </div>
      </div>
    ) : null;
  }, [ringOverlay]);

  // Ideally we could detect taps by listening for click events and checking
  // that the pointerType of the event is "touch", but this isn't yet supported
  // in Safari: https://developer.mozilla.org/en-US/docs/Web/API/Element/click_event#browser_compatibility
  // Instead we have to watch for sufficiently fast touch events.
  const touchStart = useRef<number | null>(null);
  const onTouchStart = useCallback(() => (touchStart.current = Date.now()), []);
  const onTouchEnd = useCallback(() => {
    const start = touchStart.current;
    if (start !== null && Date.now() - start <= maxTapDurationMs)
      vm.tapScreen();
    touchStart.current = null;
  }, [vm]);
  const onTouchCancel = useCallback(() => (touchStart.current = null), []);

  // We also need to tell the footer controls to prevent touch events from
  // bubbling up, or else the footer will be dismissed before a click/change
  // event can be registered on the control
  const onControlsTouchEnd = useCallback(
    (e: TouchEvent) => {
      // Somehow applying pointer-events: none to the controls when the footer
      // is hidden is not enough to stop clicks from happening as the footer
      // becomes visible, so we check manually whether the footer is shown
      if (showFooter) {
        e.stopPropagation();
        vm.tapControls();
      } else {
        e.preventDefault();
      }
    },
    [vm, showFooter],
  );

  // The ORISO header stays visible while the footer hides (flat windows,
  // inactivity), so its controls must not cancel their own click the way a
  // hidden footer does. A touch on it keeps the controls shown and does not
  // reach the stage's tap-to-toggle.
  const onHeaderTouchEnd = useCallback(
    (e: TouchEvent) => {
      e.stopPropagation();
      vm.tapControls();
    },
    [vm],
  );

  const onPointerMove = useCallback(
    (e: PointerEvent) => {
      if (e.pointerType === "mouse") vm.hoverScreen();
    },
    [vm],
  );
  const onPointerOut = useCallback(() => vm.unhoverScreen(), [vm]);

  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState(defaultSettingsTab);

  const openSettings = useCallback(
    () => setSettingsModalOpen(true),
    [setSettingsModalOpen],
  );
  const closeSettings = useCallback(
    () => setSettingsModalOpen(false),
    [setSettingsModalOpen],
  );

  const openSoundSettings = useCallback(() => {
    setSettingsTab("audio");
    setSettingsModalOpen(true);
  }, [setSettingsTab, setSettingsModalOpen]);

  /*
   * The Schmierzettel (#112, "Meine Gesprächsnotiz") lives in the call, for
   * everyone in it: the notes stay in this window and end with the call.
   */
  const [notesOpen, setNotesOpen] = useState(false);
  const toggleNotes = useCallback(() => setNotesOpen((was) => !was), []);
  const closeNotes = useCallback(() => setNotesOpen(false), []);

  // Who knocks on this call's link, from the host (#108): a count on ⋮.
  const orisoKnock = useOrisoKnock();

  const openProfile = useMemo(
    () =>
      // Profile settings are unavailable in widget mode
      widget === null
        ? (): void => {
            setSettingsTab("profile");
            setSettingsModalOpen(true);
          }
        : null,
    [setSettingsTab, setSettingsModalOpen],
  );

  /*
   * Read before the bounds below, because they depend on it: see the ORISO
   * section further down for what the gate means.
   */
  const {
    parentUrl,
    orisoAtmosphere,
    orisoDesign,
    orisoLogo,
    orisoHostChrome,
    orisoCallType,
    orisoKeyRotation,
    orisoKeyRotationJoinLimit,
    orisoTopic,
    orisoInvite,
    callIntent,
  } = useUrlParams();
  const orisoEnabled = orisoDesign;
  const exchangingKeys = useKeyExchange(
    rtcSession,
    client.getUserId(),
    client.getDeviceId(),
    orisoKeyRotation,
    orisoKeyRotationJoinLimit,
  );
  const orisoAudioOnly = orisoEnabled && callIntent === "audio";
  const orisoVideoCall = orisoEnabled && callIntent === "video";
  const alone = useBehavior(vm.orisoOneOnOne$);
  /*
   * #210: the person waiting for the other one. Their stage is the
   * Einzelgespräch's circle, whole, with the waiting line under it — not the
   * grove with one blob, which is what grid mode gives a grid of one. With
   * their own camera on in a video call it is the classic video stage
   * instead, their own picture over the whole stage; camera off, the circle
   * with their animal large (Frank, 3 Dec).
   */
  const waitingAlone = useBehavior(vm.orisoWaitingAlone$);
  const orisoAloneStage =
    orisoDesign &&
    waitingAlone &&
    layout.type === "grid" &&
    layout.grid.length === 1 &&
    layout.spotlight === undefined;
  const orisoAloneVideo =
    orisoAloneStage && videoEnabled && callIntent !== "audio";
  // Since when I am waiting: from the moment I am alone, again after the
  // other person left.
  const [waitingSince, setWaitingSince] = useState<number | null>(null);
  useEffect(() => {
    setWaitingSince(waitingAlone ? Date.now() : null);
  }, [waitingAlone]);
  /*
   * #2233 (D1/D5): the cameras decide what two people see, not the call's
   * intent — the split circle while both are off, the video stage with the
   * other person large once one is on. An audio call has no camera.
   */
  const cameraOn = useBehavior(vm.orisoCameraOn$);
  // ORISO-Frontend#2793: the host sizes its floating panel by this.
  const pictureShown = useBehavior(vm.orisoPictureShown$);
  useOrisoMediaState(orisoEnabled, pictureShown);
  const orisoCameraOneOnOne = orisoEnabled && cameraOn && !orisoAudioOnly;
  // The video stage: two people with a camera on, or me alone with mine.
  const orisoVideoOneOnOne =
    (orisoCameraOneOnOne && layout.type === "one-on-one") || orisoAloneVideo;
  const { scheme: callScheme, contrast } = useContext(CallAppearanceContext);
  // Every ORISO call follows the person's scheme and contrast — 1:1, Kreis
  // and group, audio and video (ORISO-Frontend#1134, Frank 30 Nov).
  const followsHostAppearance = followsHostAppearanceFor(orisoEnabled);
  const headerTone = orisoHeaderTone(
    followsHostAppearance,
    callScheme,
    orisoVideoOneOnOne,
  );
  /*
   * From the view model, which knows the head count, the conversation type
   * and whether this is a video call (S7). Read here, because the rail and
   * the atmosphere below follow it.
   */
  const orisoPlan = useBehavior(vm.orisoPlan$);
  /*
   * #2233 (D2): the view rail and the atmosphere come with a group, and a
   * group starts at three people (`stagePlan`, which counts people). Below
   * that the 1:1's rules apply — the person waiting alone for the other one
   * included (Frank, 1 Dec 2026), and a 1:1 with a shared screen, which is
   * still two people (live test 16 Nov): no rail, no atmosphere.
   */
  const orisoGroup = isGroupPlan(orisoPlan);
  const orisoGroupChrome = orisoEnabled && orisoGroup;
  // The window buttons in the header, when the host leaves them to the call.
  const orisoWindow = useOrisoWindow(orisoEnabled && orisoHostChrome);
  /*
   * Whether the host can make this call's link — `orisoInvite` at the start,
   * `org.oriso.call.invite_available` later. The call hands out no link of
   * its own any more: the host's share button over the call is the one
   * place for it (Frank, 8 Dec 2026, #233). This only decides whether the
   * call keeps that button's place free. Only inside a host (a widget):
   * standalone, nobody draws that button, so upstream's own stays.
   */
  const hostOwnsLink = useHostOwnsLink(orisoEnabled, orisoInvite);

  const [headerRef, headerBounds] = useMeasure();
  const [footerRef, footerBounds] = useMeasure();
  const [notesRef, notesBounds] = useMeasure();
  // The call's duration in the header of a 1:1 over the atmosphere (2b).
  const orisoMobile =
    orisoEnabled && bounds.width > 0 && bounds.width <= MOBILE_MAX_WIDTH;
  /*
   * The host's share button: right of the ⋮ in a compact header, else top
   * left. The host says whether it draws one; this tells it where, so the
   * button and the header's free place agree whatever the width (#211
   * review). A host that never says draws it top left whenever the call
   * offers its link.
   */
  const hostShareShown = useOrisoHostShare();
  /*
   * The link is the host's only while the host may draw its button: when it
   * says it draws none (`host_share: false`), the call offers upstream's own
   * invite again (#239 review, Frank 11 Dec 2026, option A). That invite
   * exists only where the call has a link of its own (`onShareClick`, public
   * rooms) and not on a phone; elsewhere the host must draw its button or
   * send `invite_available: false`.
   */
  const linkIsHosts = hostOwnsLink && hostShareShown !== false;
  const hostSharePlace: HostSharePlace = orisoMobile ? "header" : "corner";
  useOrisoHostSharePlace(
    orisoEnabled && hostShareShown === true,
    hostSharePlace,
  );
  const hostShare =
    hostShareShown === null
      ? hostOwnsLink
        ? "corner"
        : null
      : hostShareShown
        ? hostSharePlace
        : null;
  // 2b on a desktop; on a phone the video 1:1 shows it too (5d).
  // It ticks in its own component (`CallDuration`), not here: a timer in
  // this view re-rendered the whole call every second (#208).
  const callDuration =
    orisoEnabled &&
    showControls &&
    (!orisoVideoOneOnOne || orisoMobile) &&
    !orisoGroup;
  // The wave band names whoever speaks (5b). It subscribes itself
  // (`LiveWaveBand`): read here, every turn re-rendered the whole call (#208).

  /*
   * Where the notepad opens (#112), as in the design: beside the stage of a
   * group call when there is room for both (2a), otherwise inside the view
   * above the control bar (2b), compact on a phone. Either way the stage
   * gives the card its room — the circle steps back rather than being
   * covered.
   */
  /*
   * S5: on a desktop-wide window the card is docked fixed on the right in
   * every view — the 1:1 over the atmosphere too, where it used to open
   * inside the view. Narrower windows keep the sheet above the bar.
   */
  const notesDocked = orisoVideoOneOnOne
    ? bounds.width >= VIDEO_NOTES_DOCK_MIN_WIDTH
    : bounds.width >= NOTES_DOCK_MIN_WIDTH;
  const notesCompact = bounds.width <= NOTES_COMPACT_MAX_WIDTH;
  const notesShown = orisoEnabled && showControls && notesOpen;
  const videoStageGutter = orisoVideoOneOnOne
    ? bounds.width >= 640
      ? 20
      : 12
    : 0;
  const videoNotesDockWidth = videoNotesWidth(bounds.width);
  const dockInset = orisoVideoOneOnOne
    ? videoNotesDockWidth + VIDEO_NOTES_GAP
    : NOTES_DOCK_INSET;
  const notesWidth = notesShown && notesDocked ? dockInset : 0;
  // A phone: the notes are a full-screen sheet over the call, so the stage
  // keeps its size underneath (Frank, 3 Dec: a card between circle and bar
  // left no room to write).
  const notesFull = orisoMobile && !notesDocked;
  const notesHeight =
    notesShown && !notesDocked && !notesFull && notesBounds.height > 0
      ? notesBounds.height + NOTES_SHEET_CLEARANCE
      : 0;

  const gridBounds = useMemo(
    () => ({
      width: Math.max(0, bounds.width - notesWidth - 2 * videoStageGutter),
      /*
       * The footer's height comes off the stage — for ORISO even in `flat`.
       *
       * Upstream gives a flat window the whole height and floats the footer
       * over it, which suits a spotlight whose subject sits in the middle.
       * An ORISO arrangement puts people at the edges: a landscape phone,
       * where the footer takes two rows below 660px, had the controls and
       * the view rail sitting on top of the bottom of the circle, the outer
       * participants, or a bottom-aligned screen share.
       */
      height:
        bounds.height -
        headerBounds.height -
        (windowMode === "flat" && !orisoEnabled ? 0 : footerBounds.height) -
        notesHeight,
    }),
    [
      bounds.width,
      bounds.height,
      notesWidth,
      videoStageGutter,
      notesHeight,
      headerBounds.height,
      footerBounds.height,
      windowMode,
      orisoEnabled,
    ],
  );
  const gridBoundsObservable$ = useObservable(
    (inputs$) => inputs$.pipe(map(([gridBounds]) => gridBounds)),
    [gridBounds],
  );

  const spotlightAlignment$ = useInitial(
    () => new BehaviorSubject(defaultSpotlightAlignment),
  );
  const pipAlignment$ = useInitial(
    () =>
      new BehaviorSubject<Alignment>(
        // #2233 (D1): my own picture is a circle at the bottom left.
        orisoEnabled ? { inline: "start", block: "end" } : defaultPipAlignment,
      ),
  );

  const setGridMode = useCallback(
    (mode: GridMode) => vm.setGridMode(mode),
    [vm],
  );

  /* ---------------------------------------------------------------------- *
   * ORISO
   *
   * The design is on when the embedding host ASKED for it, which is what
   * `orisoDesign` says. Not `parentUrl`: that is the generic widget parameter
   * every embedded Element Call carries, so gating on it would have handed the
   * grove, the backdrop and the animals to any Element Web embedding of this
   * build. Standalone and every other host keep upstream's rectangles — one
   * tile implementation serving both, rather than a fork in the tree.
   *
   * `parentUrl` is still where the artwork is inherited FROM, which is a
   * different question and only asked once the design is on.
   * ---------------------------------------------------------------------- */
  const orisoIdentities = useOrisoIdentities(matrixRoom);
  // The laser pointer on a shared screen (#2233); only in an E2EE call.
  const sharePointer = useSharePointer(
    vm,
    matrixInfo.e2eeSystem.kind !== E2eeType.NONE,
    matrixRoom,
  );
  // Who the host says is a counsellor: the only source of "Beratung".
  const orisoCounsellors = useOrisoCounsellors();
  const orisoStage = useMemo(
    () => ({
      identities: orisoIdentities,
      counsellors: orisoCounsellors,
      parentUrl,
      enabled: orisoEnabled,
      audioOnly: orisoAudioOnly,
      // #2233: the spotlight draws people as rounded rectangles too.
      rectangular: rectangularStage(layout.type, orisoVideoOneOnOne),
      // A 1:1 beside a shared screen: both people as circles (#2233).
      round: roundStage(layout.type, alone),
      // #210: alone with my camera on, my picture is the stage.
      ownFull: orisoAloneVideo,
      pointer: sharePointer.context,
    }),
    [
      orisoIdentities,
      orisoCounsellors,
      parentUrl,
      orisoEnabled,
      orisoAudioOnly,
      orisoVideoOneOnOne,
      sharePointer.context,
      layout.type,
      alone,
      orisoAloneVideo,
    ],
  );
  const orisoShapes = useInitial(() => new OrisoShapeStore());

  /*
   * The backdrop world (S5, design 2a). The person chooses in the header's
   * popover; the default is "Motiv des Trägers", the motif the counselling
   * centre put on the URL. The choice is kept in this browser only.
   */
  const [storedAtmosphere, setStoredAtmosphere] = useLocalStorage(
    ATMOSPHERE_CHOICE_KEY,
  );
  const atmosphereChoice = readAtmosphereChoice(storedAtmosphere);
  const atmosphere = resolveAtmosphere(
    atmosphereChoice,
    orisoAtmosphere,
    // The call follows the person's own light or dark choice: in dark, the
    // carrier's light default gives way to its dark counterpart.
    followsHostAppearance ? callScheme : undefined,
  );
  const [atmosphereOpen, setAtmosphereOpen] = useState(false);
  const chooseAtmosphere = useCallback(
    (choice: AtmosphereChoice) => setStoredAtmosphere(choice),
    [setStoredAtmosphere],
  );
  const openAtmosphere = useCallback(() => setAtmosphereOpen(true), []);
  // Only where the atmosphere is the stage: the video 1:1 is a dark stage.
  const atmosphereShown = orisoGroupChrome && !orisoVideoOneOnOne;
  // On a desktop the group call grows in from the top left, where the button
  // that opened it sits, while its backdrop settles. Decided once, when the
  // call opens: a 1:1 that becomes a group later must not grow again.
  const [orisoIntro] = useState(atmosphereShown && !orisoMobile);

  // "Namen & Symbole" (S5): dezent or as a capsule, chosen in the settings
  // (#2233) and followed here while the call runs.
  const [nameStyle] = useNameStyle();
  const [nameSize] = useNameSize();

  /*
   * The view is remembered, because it is a preference about how somebody
   * likes to see a room rather than a property of this call — the spotlight
   * included (S6; it used to live in memory only).
   *
   * What the rail offers and what a stored choice means come from
   * `stagePlan`: below three people the stage is the Einzelgespräch
   * whichever arrangement is stored, so the rail names that and offers the
   * one real alternative, the spotlight. The machinery underneath holds two
   * orthogonal settings — the arrangement in grid mode, and spotlight mode;
   * see `useOrisoView.ts` for why they are not one enum.
   *
   * Two people are counted as the VIEW MODEL counts them, not as the stage
   * happens to look: in spotlight mode the layout is a spotlight, and a rail
   * that read the layout offered the grove again at two people.
   */
  // Kept per conversation type (S6b): `oriso-call-view-group` / `-single`.
  const [storedView, setStoredView] = useLocalStorage(
    viewStorageKey(orisoCallType),
  );
  // A stable array, so the rail can memoise its entries on it and its
  // keyboard handler cannot close over a list that has moved on.
  const orisoOffer = orisoPlan.offer;
  const orisoView: OrisoView = arrangementFor(
    resolveStageView(storedView, orisoPlan),
    orisoPlan,
  );
  const stageView: StageView =
    gridMode === "spotlight"
      ? "spotlight"
      : !orisoGroup
        ? "einzelgespraech"
        : orisoView;
  const setStageView = useCallback(
    (view: StageView) => {
      /*
       * The Einzelgespräch is what two people get, not an arrangement to
       * keep: picking it only replaces a stored spotlight, so the grove or
       * the fields come back when a third person arrives.
       */
      if (view !== "einzelgespraech" || storedView === "spotlight")
        setStoredView(view);
      setGridMode(view === "spotlight" ? "spotlight" : "grid");
    },
    [setGridMode, setStoredView, storedView],
  );
  // A call that was left in the spotlight starts in it again.
  const restoredView = useRef(false);
  useEffect(() => {
    if (restoredView.current || !orisoEnabled) return;
    restoredView.current = true;
    if (storedView === "spotlight") setGridMode("spotlight");
  }, [orisoEnabled, storedView, setGridMode]);
  /*
   * #2233 (D2): fewer than three people have no view rail, so nothing could
   * bring them back from a spotlight a group left behind. Two people with a
   * shared screen are still two: grid mode gives them the share beside the
   * two of them (`orisoOneOnOneStage$`), under the 1:1's rules.
   */
  useEffect(() => {
    if (orisoEnabled && !orisoGroup && gridMode === "spotlight")
      setGridMode("grid");
  }, [orisoEnabled, orisoGroup, gridMode, setGridMode]);

  // "Anheften — bleibt groß" (S6): mine alone, for this call.
  const [pinnedIds, setPinnedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const togglePin = useCallback(
    (mediaId: string) =>
      setPinnedIds((was) => {
        const next = new Set(was);
        if (next.has(mediaId)) next.delete(mediaId);
        else next.add(mediaId);
        return next;
      }),
    [],
  );
  const orisoPins: OrisoPins = useMemo(
    () => ({ pinned: pinnedIds, toggle: orisoEnabled ? togglePin : null }),
    [pinnedIds, orisoEnabled, togglePin],
  );

  useEffect(() => {
    widget?.api.transport
      .send(
        gridMode === "grid"
          ? ElementWidgetActions.TileLayout
          : ElementWidgetActions.SpotlightLayout,
        {},
      )
      .catch((e) => {
        logger.error("Failed to send layout change to widget API", e);
      });
  }, [gridMode]);

  useEffect(() => {
    if (widget) {
      const onTileLayout = (ev: CustomEvent<IWidgetApiRequest>): void => {
        setGridMode("grid");
        widget!.api.transport.reply(ev.detail, {});
      };
      const onSpotlightLayout = (ev: CustomEvent<IWidgetApiRequest>): void => {
        setGridMode("spotlight");
        widget!.api.transport.reply(ev.detail, {});
      };

      widget.lazyActions.on(ElementWidgetActions.TileLayout, onTileLayout);
      widget.lazyActions.on(
        ElementWidgetActions.SpotlightLayout,
        onSpotlightLayout,
      );

      return (): void => {
        widget!.lazyActions.off(ElementWidgetActions.TileLayout, onTileLayout);
        widget!.lazyActions.off(
          ElementWidgetActions.SpotlightLayout,
          onSpotlightLayout,
        );
      };
    }
  }, [setGridMode]);

  useAppBarSecondaryButton(
    useMemo(() => {
      if (audioOutputSwitcher === null) return null;
      const isEarpieceTarget = audioOutputSwitcher.targetOutput === "earpiece";
      const Icon = isEarpieceTarget ? VoiceCallSolidIcon : VolumeOnSolidIcon;
      const label = isEarpieceTarget
        ? t("settings.devices.handset")
        : t("settings.devices.loudspeaker");

      return (
        <Tooltip label={label}>
          <IconButton
            onClick={(e) => {
              e.preventDefault();
              audioOutputSwitcher.switch();
            }}
          >
            <Icon />
          </IconButton>
        </Tooltip>
      );
    }, [t, audioOutputSwitcher]),
  );

  useAppBarHidden(!showHeader);

  // Names as the room has them; the panel's rows turn them into what the
  // stage shows (the pseudonym, never a login name).
  // Read again whenever somebody joins or leaves.
  const callParticipants = useMemo(() => {
    const names = new Map(
      matrixRoom.getMembers().map((m) => [m.userId, m.name] as const),
    );
    return participantUserIds.map((userId) => ({
      userId,
      displayName: names.get(userId) ?? userId,
    }));
  }, [participantUserIds, matrixRoom]);

  /*
   * #210: the header counts the conversation, not the wait before it — from
   * the moment the second person is there. Once begun it stays, and so does
   * its start: the timer is mounted only while shown, and once the other
   * person left the memberships no longer say when they came.
   */
  const [conversationSince, setConversationSince] = useState<number | null>(
    null,
  );
  const conversationBegun = conversationSince !== null;
  /*
   * #210: the circle splitting is what tells a sighted person that the other
   * one arrived. A screen reader is told in words.
   */
  const [otherArrived, setOtherArrived] = useState(false);
  const wasWaitingAlone = useRef(waitingAlone);
  // People as the view model counts them: two for the 1:1, three and more
  // for a group.
  const twoOrMore = alone || orisoGroup;
  useEffect(() => {
    if (waitingAlone || !twoOrMore) {
      if (waitingAlone) wasWaitingAlone.current = true;
      return;
    }
    const start = conversationStartOf(rtcSession.memberships) ?? Date.now();
    setConversationSince((known) =>
      known === null || start < known ? start : known,
    );
    if (wasWaitingAlone.current) setOtherArrived(true);
    wasWaitingAlone.current = false;
  }, [waitingAlone, twoOrMore, rtcSession]);
  useEffect(() => {
    if (!otherArrived) return;
    const timer = setTimeout(() => setOtherArrived(false), 5000);
    return (): void => clearTimeout(timer);
  }, [otherArrived]);
  const orisoWaiting = useMemo(
    () => ({
      video: orisoAloneVideo,
      since: waitingSince,
    }),
    [orisoAloneVideo, waitingSince],
  );

  // The header and its overflow menu display the same room or topic title.
  const orisoTitle = orisoEnabled
    ? stageTitleText(
        stageTitle({
          roomName: matrixInfo.roomName,
          defaultRoomName: t("oriso_call_title"),
          callType: orisoCallType,
          topic: orisoTopic,
          group: participantCount > 2,
        }),
        t,
        orisoVideoCall,
      )
    : undefined;

  // The call menu's contents, in the bar's ⋮ or the phone header's (S9).
  const callMenu: CallMenuProps = {
    roomTitle: orisoTitle,
    onToggleNotes: toggleNotes,
    // Who knocks, as a badge on ⋮; they are let in from the host's notice.
    waitingCount: orisoKnock.waiting,
    onHangup: (): void => vm.hangup(),
    participantCount,
    // "Teilnehmende" lists them (#2233); the link is the host's (#233).
    participants: orisoEnabled ? callParticipants : undefined,
    // A phone's header has no room for the atmosphere popover (5b).
    backgroundLabel:
      atmosphereShown && !orisoMobile
        ? atmosphereLabel(atmosphereChoice, t)
        : null,
    onOpenBackground: atmosphereShown && !orisoMobile ? openAtmosphere : null,
    onToggleScreenShare: vm.toggleScreenSharing,
    sharingScreen,
    // The SettingsModal is not mounted in pip or flat mode.
    onOpenSoundSettings: isPopupMode ? null : openSoundSettings,
    onOpenSettings: isPopupMode ? null : openSettings,
    onTouchEnd: onControlsTouchEnd,
  };

  // B11: a shared screen takes the Kreis's own stage, and the grove draws no
  // centre beside it, so the header names the speaker then.
  const kreisSharing = layout.type === "grid" && layout.spotlight !== undefined;
  // R27: who speaks, in every view and in the minimised call.
  const speakerBand = speakerBandPlace({
    enabled: orisoEnabled,
    pip: layout.type === "pip",
    headerShown: orisoEnabled && showControls && windowMode !== "pip",
    mobile: orisoMobile,
    view: stageView,
    kreisNamesSpeaker: kreisNamesSpeakerBeside(gridBounds, kreisSharing),
    alone: waitingAlone,
  });
  // The Kacheln and the Felder scroll under the phone's header.
  const [stageScrolled, onStageScroll] = useStageScrolled();

  let header: ReactNode = null;
  if (orisoTitle !== undefined && showControls && windowMode !== "pip") {
    /*
     * The ORISO header, whatever header style the host asked for: the
     * design has one in every call (2a, 2b, 5a), and with `orisoHostChrome`
     * it is where the window buttons live — without it the call would have
     * none at all.
     */
    const orisoHeader = (
      <OrisoHeader
        ref={orisoMobile ? undefined : headerRef}
        className={classNames(
          orisoMobile ? undefined : styles.header,
          followsHostAppearance && styles.hostVideoHeader,
        )}
        compact={orisoMobile}
        tone={headerTone}
        logo={orisoLogo}
        title={orisoTitle}
        encrypted={
          matrixInfo.e2eeSystem.kind !== E2eeType.NONE &&
          !(mediaError instanceof LocalMediaEncryptionError)
        }
        meta={
          callDuration
            ? // Nothing while I wait for the other person: the waiting line
              // says how long (#210).
              conversationBegun && (
                <CallDuration
                  rtcSession={rtcSession}
                  conversation
                  since={conversationSince}
                />
              )
            : // 5b: "verschlüsselt · 6 Teilnehmende" on a phone. People, not
              // devices, as the ⋮'s "Teilnehmende" counts them (#2233 review).
              orisoMobile && (
                <span data-testid="oriso-header-participants">
                  {t("oriso.participants_count", {
                    count: callParticipants.length,
                  })}
                </span>
              )
        }
        onWindow={orisoWindow.send}
        hostShare={hostShare}
        fullscreen={orisoWindow.fullscreen}
        onTouchEnd={onHeaderTouchEnd}
        speaker={
          speakerBand === "header" ? (
            <LiveWaveBand
              variant="header"
              tone={headerTone}
              speaker$={vm.orisoSpeaker$}
            />
          ) : undefined
        }
        actions={
          <>
            {atmosphereShown && !orisoMobile && (
              <AtmospherePicker
                choice={atmosphereChoice}
                current={atmosphere}
                onChoose={chooseAtmosphere}
                open={atmosphereOpen}
                onOpenChange={setAtmosphereOpen}
                onTouchEnd={onHeaderTouchEnd}
              />
            )}
            {/* S5: the view rail is in the header (2a), inactive views as an
                icon, the active one with its word. */}
            {orisoGroupChrome && orisoOffer.length > 1 && !orisoMobile && (
              <ViewSwitcher
                tone={headerTone}
                active={stageView}
                offer={orisoOffer}
                onChange={setStageView}
                onTouchEnd={onHeaderTouchEnd}
              />
            )}
            {orisoVideoOneOnOne && !orisoMobile && (
              <button
                type="button"
                className={styles.videoNotesButton}
                onClick={toggleNotes}
                onTouchEnd={onHeaderTouchEnd}
                aria-pressed={notesOpen}
                data-testid="incall_video_header_notes"
              >
                <ListBulletedIcon aria-hidden />
                {t("oriso.video_stage_notes")}
              </button>
            )}
            {/* S9: the ⋮ moves from the bar into a phone's header. */}
            {orisoMobile && (
              <OrisoMobileMenu
                {...callMenu}
                onTouchEnd={onHeaderTouchEnd}
                views={
                  orisoGroupChrome
                    ? {
                        offer: orisoOffer,
                        active: stageView,
                        onChange: setStageView,
                      }
                    : undefined
                }
                onToggleWindow={
                  orisoWindow.send === null
                    ? null
                    : (): void => orisoWindow.send?.("toggle_fullscreen")
                }
                fullscreen={orisoWindow.fullscreen}
              />
            )}
            {!linkIsHosts &&
              !orisoMobile &&
              headerStyle === "standard" &&
              onShareClick !== null && (
                <InviteButton
                  className={styles.invite}
                  onClick={onShareClick}
                />
              )}
          </>
        }
      />
    );
    header = orisoMobile ? (
      // A phone: the header is measured here, so the stage starts below it.
      // No wave band under it any more (Frank, 3 Dec; `speakerBandPlace`).
      <div ref={headerRef} className={styles.orisoMobileHeader}>
        {orisoHeader}
      </div>
    ) : (
      orisoHeader
    );
  } else if (showHeader) {
    switch (headerStyle) {
      case "none":
        // Cosmetic header to fill out space while still affecting the bounds of
        // the grid
        header = (
          <div
            className={classNames(styles.header, styles.filler)}
            ref={headerRef}
          />
        );
        break;
      case "standard":
        header = (
          <Header
            className={styles.header}
            ref={headerRef}
            disconnectedBanner={false} // This screen has its own 'reconnecting' toast
          >
            <LeftNav>
              <RoomHeaderInfo
                id={matrixInfo.roomId}
                name={matrixInfo.roomName}
                avatarUrl={matrixInfo.roomAvatar}
                encrypted={matrixInfo.e2eeSystem.kind !== E2eeType.NONE}
                participantCount={participantCount}
              />
            </LeftNav>
            <RightNav>
              {showControls && onShareClick !== null && (
                <InviteButton
                  className={styles.invite}
                  onClick={onShareClick}
                />
              )}
            </RightNav>
          </Header>
        );
    }
  }

  // The reconnecting toast cannot be dismissed
  const onDismissReconnectingToast = useCallback(() => {}, []);
  /*
   * The scrim exists from the first reconnect on, not before (#237). Mounted
   * `closed`, it ran its fade-out (`Overlay.module.css`): a full-screen
   * scrim at full strength fading over 130 ms on every call start, a grey
   * flash over a light call the moment the call view appeared.
   */
  const [scrimMounted, setScrimMounted] = useState(reconnecting);
  if (reconnecting && !scrimMounted) setScrimMounted(true);
  // We need to use a non-modal toast to avoid trapping focus within the toast.
  // However, a non-modal toast will not render any background overlay on its
  // own, so we must render one manually.
  const reconnectingToast = (
    <>
      {scrimMounted && (
        <div
          className={classNames(overlayStyles.bg, overlayStyles.animate)}
          data-state={reconnecting ? "open" : "closed"}
        />
      )}
      <Toast
        onDismiss={onDismissReconnectingToast}
        open={reconnecting}
        modal={false}
      >
        {t("common.reconnecting")}
      </Toast>
    </>
  );

  /*
   * #2233 (R8): a share that did not start used to leave the button off
   * and say nothing. A closed picker stays silent (`screenShareFailure`).
   */
  const shareFailureToast = (
    <Toast
      onDismiss={vm.dismissScreenShareFailure}
      open={screenShareFailure !== null}
      autoDismiss={10000}
      modal={false}
    >
      {screenShareFailure === "system"
        ? t("oriso.share_failed_system")
        : screenShareFailure === "blocked"
          ? t("oriso.share_failed_blocked")
          : t("oriso.share_failed")}
    </Toast>
  );

  const earpieceOverlay = (
    <EarpieceOverlay
      show={earpieceMode && !reconnecting}
      onBackToVideoPressed={audioOutputSwitcher?.switch}
    />
  );

  // If the reconnecting toast or earpiece overlay obscures the media tiles, we
  // need to remove them from the accessibility tree and block focus.
  const contentObscured = reconnecting || earpieceMode;

  const Tile = useMemo(
    () =>
      function Tile({
        ref,
        className,
        style,
        targetWidth,
        targetHeight,
        model,
      }: TileProps<TileViewModel, HTMLDivElement>): ReactNode {
        const spotlightExpanded = useBehavior(vm.spotlightExpanded$);
        const onToggleExpanded = useBehavior(vm.toggleSpotlightExpanded$);
        const showSpeakingIndicatorsValue = useBehavior(
          vm.showSpeakingIndicators$,
        );
        const showSpotlightIndicatorsValue = useBehavior(
          vm.showSpotlightIndicators$,
        );

        return model instanceof GridTileViewModel ? (
          <GridTile
            ref={ref}
            vm={model}
            onOpenProfile={openProfile}
            targetWidth={targetWidth}
            targetHeight={targetHeight}
            className={classNames(className, styles.tile)}
            style={style}
            showSpeakingIndicators={showSpeakingIndicatorsValue}
            focusable={!contentObscured}
          />
        ) : (
          <SpotlightTile
            ref={ref}
            vm={model}
            expanded={spotlightExpanded}
            onToggleExpanded={onToggleExpanded}
            targetWidth={targetWidth}
            targetHeight={targetHeight}
            showIndicators={showSpotlightIndicatorsValue}
            focusable={!contentObscured}
            className={classNames(className, styles.tile)}
            style={style}
          />
        );
      },
    [vm, openProfile, contentObscured],
  );

  const layouts = useMemo(() => {
    const inputs = {
      minBounds$: gridBoundsObservable$,
      spotlightAlignment$,
      pipAlignment$,
    };
    // Made together, so the pair knows when the person waiting alone was
    // just on screen and splits the circle rather than appearing split.
    const einzelgespraech = makeEinzelgespraechLayouts(inputs);
    return {
      // Two entries swap for ORISO's; the other three are upstream's
      // unchanged, because a screen share and an expanded speaker are the
      // same thing in both designs.
      grid: orisoEnabled
        ? makeOrisoGroveLayout(inputs)
        : makeGridLayout(inputs),
      "spotlight-landscape": makeSpotlightLandscapeLayout(inputs),
      "spotlight-portrait": makeSpotlightPortraitLayout(inputs),
      "spotlight-expanded": makeSpotlightExpandedLayout(inputs),
      "one-on-one":
        orisoEnabled && !orisoCameraOneOnOne
          ? einzelgespraech.pair
          : makeOneOnOneLayout({ ...inputs, fillStage: orisoEnabled }),
      // Not a layout type: the stage of the person waiting alone (#210),
      // drawn for a grid of one.
      "oriso-alone": einzelgespraech.alone,
    };
  }, [
    gridBoundsObservable$,
    spotlightAlignment$,
    pipAlignment$,
    orisoEnabled,
    orisoCameraOneOnOne,
  ]);

  const renderContent = (): JSX.Element => {
    if (layout.type === "pip") {
      // The minimised call has no header: the speaker band (R27) is a slim
      // line above its one form, and the form takes the rest.
      // (Upstream hands the two sides over swapped; the band comes off the
      // height either way.)
      const band = speakerBand === "pip" ? PIP_BAND_BLOCK : 0;
      return (
        <>
          {band > 0 && (
            <LiveWaveBand variant="pip" speaker$={vm.orisoSpeaker$} />
          )}
          <SpotlightTile
            className={classNames(styles.tile, styles.maximised)}
            vm={layout.spotlight}
            expanded
            onToggleExpanded={null}
            targetWidth={gridBounds.height - band}
            targetHeight={gridBounds.width}
            showIndicators={false}
            focusable={!contentObscured}
            aria-hidden={contentObscured}
          />
        </>
      );
    }

    const layers = (
      orisoAloneStage ? layouts["oriso-alone"] : layouts[layout.type]
    ) as CallLayoutOutputs<Layout>;
    const fixedGrid = (
      <Grid
        key="fixed"
        className={styles.fixedGrid}
        style={{
          insetBlockStart:
            headerBounds.height > 0 ? headerBounds.bottom : bounds.top,
          height: gridBounds.height,
        }}
        model={layout}
        Layout={layers.fixed}
        Tile={Tile}
        aria-hidden={contentObscured}
      />
    );
    const scrollingGrid = (
      <Grid
        key="scrolling"
        className={styles.scrollingGrid}
        // The card in the view takes its height from the stage, so the
        // circle steps back above it (design 2b) instead of under it.
        style={notesHeight > 0 ? { marginBlockEnd: notesHeight } : undefined}
        model={layout}
        Layout={layers.scrolling}
        Tile={Tile}
        aria-hidden={contentObscured}
      />
    );
    // The grid tiles go *under* the spotlight in the portrait layout, but
    // *over* the spotlight in the expanded layout
    return layout.type === "spotlight-expanded" ? (
      <>
        {fixedGrid}
        {scrollingGrid}
      </>
    ) : (
      <>
        {scrollingGrid}
        {fixedGrid}
      </>
    );
  };

  const rageshakeRequestModalProps = useRageshakeRequestModal(
    matrixRoom.roomId,
  );

  const buttons: JSX.Element[] = [];

  buttons.push(
    <MicButton
      key="audio"
      muted={!audioEnabled || mediaError !== null}
      disableTooltip={isPopupMode}
      onClick={toggleAudio ?? undefined}
      onTouchEnd={onControlsTouchEnd}
      disabled={toggleAudio === null || mediaError !== null}
      aria-busy={audioSyncing || undefined}
      data-testid="incall_mute"
    />,
    <VideoButton
      key="video"
      muted={!videoEnabled || mediaError !== null}
      disableTooltip={isPopupMode}
      onClick={toggleVideo ?? undefined}
      onTouchEnd={onControlsTouchEnd}
      disabled={toggleVideo === null || mediaError !== null}
      aria-busy={videoSyncing || undefined}
      data-testid="incall_videomute"
    />,
  );
  if (vm.toggleScreenSharing !== null) {
    buttons.push(
      <ShareScreenButton
        key="share_screen"
        className={styles.shareScreen}
        enabled={sharingScreen}
        disableTooltip={isPopupMode}
        onClick={vm.toggleScreenSharing}
        onTouchEnd={onControlsTouchEnd}
        data-testid="incall_screenshare"
      />,
    );
  }
  if (supportsReactions && !isPopupMode) {
    buttons.push(
      <ReactionToggleButton
        vm={vm}
        key="raise_hand"
        className={styles.raiseHand}
        identifier={`${client.getUserId()}:${client.getDeviceId()}`}
        onTouchEnd={onControlsTouchEnd}
      />,
    );
  }
  if (!isPopupMode)
    buttons.push(
      <SettingsButton
        key="settings"
        onClick={openSettings}
        onTouchEnd={onControlsTouchEnd}
      />,
    );

  buttons.push(
    <EndCallButton
      key="end_call"
      disableTooltip={isPopupMode}
      onClick={function (): void {
        vm.hangup();
      }}
      onTouchEnd={onControlsTouchEnd}
      data-testid="incall_leave"
    />,
  );
  const notes = orisoEnabled && showControls && (
    <OrisoNotes
      ref={notesRef}
      open={notesOpen}
      onClose={closeNotes}
      layout={notesDocked ? "docked" : notesFull ? "full" : "sheet"}
      compact={!notesDocked && notesCompact}
      personalContrast={followsHostAppearance ? contrast : undefined}
      style={
        {
          "--oriso-notes-top": `${headerBounds.height + (orisoVideoOneOnOne && notesDocked ? 0 : 16)}px`,
          "--oriso-notes-dock-bottom": orisoVideoOneOnOne
            ? `${footerBounds.height}px`
            : undefined,
          "--oriso-footer-h": `${footerBounds.height}px`,
          // The phone's bar is one 72px pill (S9).
          "--oriso-toolbar-h": orisoMobile
            ? "72px"
            : notesCompact
              ? "56px"
              : "64px",
        } as CSSProperties
      }
    />
  );

  const footer = (
    <div
      ref={footerRef}
      className={classNames(styles.footer, {
        // Gives the view rail a row of its own on a phone; see the CSS.
        [styles.orisoFooter]: orisoEnabled,
        [styles.overlay]: windowMode === "flat",
        [styles.hidden]:
          !showFooter || (!showControls && headerStyle === "none"),
      })}
    >
      {headerStyle !== "none" && debugTileLayout
        ? `Tiles generation: ${tileStoreGeneration}`
        : undefined}
      {/* #2233 (T12): the Kacheln's pager rides on the bar, which stays
          put while the sheet scrolls. */}
      {showControls &&
        orisoEnabled &&
        stageView === "kacheln" &&
        layout.type === "grid" && <KachelnPager count={layout.grid.length} />}
      {showControls &&
        (orisoEnabled ? (
          <OrisoToolbar
            {...callMenu}
            className={styles.orisoToolbar}
            compact={orisoMobile}
            hidden={!showFooter}
            audioMuted={!audioEnabled || mediaError !== null}
            onToggleAudio={mediaError === null ? toggleAudio : null}
            audioBusy={audioSyncing}
            showVideo={!orisoAudioOnly}
            videoMuted={!videoEnabled || mediaError !== null}
            onToggleVideo={mediaError === null ? toggleVideo : null}
            videoBusy={videoSyncing}
            handRaised={localHandRaised}
            onToggleHand={
              supportsReactions && !isPopupMode
                ? (): void => void toggleRaisedHand()
                : null
            }
            // "Interagieren im Call", behind the hand (#234): the reactions
            // and the laser pointer, which left the ⋮.
            onReact={supportsReactions && !isPopupMode ? sendReaction : null}
            canReact={canReact}
            pointing={sharePointer.pointing}
            onPointingChange={sharePointer.onPointingChange}
            pointerFull={sharePointer.full}
            notesOpen={notesOpen}
            /*
             * Every call on a desktop, audio included (#2233, R8): an audio
             * call hid the share in the ⋮ menu, where nobody found it. The
             * phone's bar keeps it in the menu (`compact`).
             */
            screenShareInBar
          />
        ) : (
          <>
            <div className={styles.buttons}>{buttons}</div>
            <LayoutToggle
              className={styles.layout}
              layout={gridMode}
              setLayout={setGridMode}
              onTouchEnd={onControlsTouchEnd}
            />
          </>
        ))}
    </div>
  );

  return (
    // Three contexts rather than props threaded through Grid: the tiles need
    // to know who somebody is and what form they are standing in, and Grid
    // deliberately hands a tile nothing but its rectangle. Going through it
    // would have meant teaching every upstream layout about a field it does
    // not use.
    <OrisoStageContext value={orisoStage}>
      <OrisoShapesContext value={orisoShapes}>
        <OrisoViewContext value={orisoView}>
          <OrisoPinsContext value={orisoPins}>
            <OrisoWaitingContext value={orisoWaiting}>
              <div
                className={styles.inRoom}
                data-oriso-intro={orisoIntro ? "" : undefined}
                ref={containerRef}
                onTouchStart={onTouchStart}
                onTouchEnd={onTouchEnd}
                onTouchCancel={onTouchCancel}
                onPointerMove={onPointerMove}
                onPointerOut={onPointerOut}
                onScroll={orisoEnabled ? onStageScroll : undefined}
                data-stage-scrolled={
                  orisoEnabled && stageScrolled ? "true" : undefined
                }
                data-oriso={orisoEnabled ? "true" : undefined}
                data-oriso-follow-host={followsHostAppearance || undefined}
                data-oriso-video-stage={orisoVideoOneOnOne ? "true" : undefined}
                style={
                  orisoEnabled
                    ? ({
                        "--oriso-header-h": `${headerBounds.height}px`,
                        "--oriso-footer-h": `${footerBounds.height}px`,
                        ...(orisoVideoOneOnOne && {
                          "--oriso-stage-gutter": `${videoStageGutter}px`,
                          "--oriso-video-notes-width": `${videoNotesDockWidth}px`,
                          "--oriso-video-notes-inset": `${dockInset}px`,
                        }),
                      } as CSSProperties)
                    : undefined
                }
                data-notes-docked={
                  notesShown && notesDocked ? "true" : undefined
                }
                // Names over video are always capsules (S7): a video call offers
                // no "dezent".
                data-oriso-names={
                  orisoEnabled
                    ? orisoVideoCall
                      ? "popout"
                      : nameStyle
                    : undefined
                }
                // How big the names are (#245), video call or not.
                data-oriso-name-size={orisoEnabled ? nameSize : undefined}
              >
                {/* The living backdrop. Behind everything, announced to
                nobody: it carries no information, and reading it out would be
                noise between a counsellor and what they need. The preset is
                the person's own choice, the carrier's motif by default. */}
                {atmosphereShown && (
                  <div className={styles.orisoBackdrop} aria-hidden="true">
                    <Atmosphere
                      palette={atmosphere}
                      people={participantCount}
                      layout={stageView}
                      device={orisoMobile ? "phone" : "desktop"}
                    />
                  </div>
                )}
                {header}
                {mediaError !== null && (
                  <div className={styles.mediaError} role="alert">
                    <div>
                      <Text as="h2" size="sm" weight="semibold">
                        {mediaError.localisedTitle}
                      </Text>
                      {mediaError.localisedMessage && (
                        <Text size="sm">{mediaError.localisedMessage}</Text>
                      )}
                    </div>
                    <Button kind="secondary" size="sm" onClick={vm.retryMedia}>
                      {t("action.try_again")}
                    </Button>
                  </div>
                )}
                {audioParticipants.map(({ livekitRoom, url, participants }) => (
                  <LivekitRoomAudioRenderer
                    key={url}
                    url={url}
                    livekitRoom={livekitRoom}
                    validIdentities={participants}
                    muted={muteAllAudio}
                  />
                ))}
                {renderContent()}
                <CallEventAudioRenderer vm={vm} muted={muteAllAudio} />
                <ReactionsAudioRenderer vm={vm} muted={muteAllAudio} />
                {reconnectingToast}
                {orisoEnabled && <KeyExchangeNotice show={exchangingKeys} />}
                {orisoEnabled && shareFailureToast}
                <InitialDeviceNotice />
                {earpieceOverlay}
                <ReactionsOverlay vm={vm} />
                {waitingOverlay}
                {footer}
                {notes}
                {!isPopupMode && (
                  <>
                    <RageshakeRequestModal {...rageshakeRequestModalProps} />
                    <SettingsModal
                      client={client}
                      roomId={matrixRoom.roomId}
                      open={settingsModalOpen}
                      onDismiss={closeSettings}
                      tab={settingsTab}
                      onTabChange={setSettingsTab}
                      // TODO expose correct data to setttings modal
                      livekitRooms={[]}
                    />
                  </>
                )}
                {orisoEnabled && (
                  <div className={styles.visuallyHidden} role="status">
                    {otherArrived ? t("oriso.other_arrived") : ""}
                  </div>
                )}
              </div>
            </OrisoWaitingContext>
          </OrisoPinsContext>
        </OrisoViewContext>
      </OrisoShapesContext>
    </OrisoStageContext>
  );
};
