/*
Copyright 2022-2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type ComponentProps,
  type FC,
  type ReactNode,
  type Ref,
  useCallback,
  useRef,
  useState,
} from "react";
import { type animated } from "@react-spring/web";
import classNames from "classnames";
import { useTranslation } from "react-i18next";
import {
  MicOnSolidIcon,
  MicOffSolidIcon,
  MicOffIcon,
  OverflowHorizontalIcon,
  OverflowVerticalIcon,
  VolumeOnIcon,
  VolumeOffIcon,
  VisibilityOnIcon,
  UserProfileIcon,
  ExpandIcon,
  VolumeOffSolidIcon,
  SwitchCameraSolidIcon,
  PinIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import {
  ContextMenu,
  MenuItem,
  ToggleMenuItem,
  Menu,
} from "@vector-im/compound-web";
import { useObservableEagerState } from "observable-hooks";

import styles from "./GridTile.module.css";
import {
  type UserMediaViewModel,
  LocalUserMediaViewModel,
  type RemoteUserMediaViewModel,
} from "../state/MediaViewModel";
import { Slider } from "../Slider";
import { MediaView } from "./MediaView";
import { useLatest } from "../useLatest";
import { type GridTileViewModel } from "../state/TileViewModel";
import { useMergedRefs } from "../useMergedRefs";
import { useReactionsSender } from "../reactions/useReactionsSender";
import { useBehavior } from "../useBehavior";
import {
  useOrisoIdentity,
  useOrisoStage,
  useShownName,
} from "../oriso/useOrisoIdentities";
import { useOrisoShape } from "../oriso/useOrisoShape";
import { useOrisoEmphasis } from "../oriso/useOrisoEmphasis";
import { useOrisoPins } from "../oriso/useOrisoView";

interface TileProps {
  ref?: Ref<HTMLDivElement>;
  className?: string;
  style?: ComponentProps<typeof animated.div>["style"];
  targetWidth: number;
  targetHeight: number;
  focusUrl: string | undefined;
  displayName: string;
  mxcAvatarUrl: string | undefined;
  showSpeakingIndicators: boolean;
  focusable: boolean;
}

interface UserMediaTileProps extends TileProps {
  vm: UserMediaViewModel;
  mirror: boolean;
  locallyMuted: boolean;
  waitingForMedia?: boolean;
  primaryButton?: ReactNode;
  menuStart?: ReactNode;
  menuEnd?: ReactNode;
  /**
   * What the `⋮` offers under the Einzelgespräch's circle (#209), where
   * pinning, the video fit and "always show" change nothing: the circle is
   * the whole stage and has no camera in it. Nothing here means no `⋮`.
   */
  menuInCircle?: ReactNode;
}

const UserMediaTile: FC<UserMediaTileProps> = ({
  ref,
  vm,
  showSpeakingIndicators,
  locallyMuted,
  waitingForMedia,
  primaryButton,
  menuStart,
  menuEnd,
  menuInCircle,
  className,
  focusUrl,
  displayName,
  mxcAvatarUrl,
  focusable,
  ...props
}) => {
  const { toggleRaisedHand } = useReactionsSender();
  const { t } = useTranslation();
  const video = useBehavior(vm.video$);
  const unencryptedWarning = useBehavior(vm.unencryptedWarning$);
  const encryptionStatus = useBehavior(vm.encryptionStatus$);
  const audioStreamStats = useObservableEagerState<
    RTCInboundRtpStreamStats | RTCOutboundRtpStreamStats | undefined
  >(vm.audioStreamStats$);
  const videoStreamStats = useObservableEagerState<
    RTCInboundRtpStreamStats | RTCOutboundRtpStreamStats | undefined
  >(vm.videoStreamStats$);
  const audioEnabled = useBehavior(vm.audioEnabled$);
  const videoEnabled = useBehavior(vm.videoEnabled$);
  const speaking = useBehavior(vm.speaking$);
  const cropVideo = useBehavior(vm.cropVideo$);
  const onSelectFitContain = useCallback(
    (e: Event) => {
      e.preventDefault();
      vm.toggleFitContain();
    },
    [vm],
  );
  const handRaised = useBehavior(vm.handRaised$);
  const reaction = useBehavior(vm.reaction$);

  const AudioIcon = locallyMuted
    ? VolumeOffSolidIcon
    : audioEnabled
      ? MicOnSolidIcon
      : MicOffSolidIcon;
  const audioIconLabel = locallyMuted
    ? t("video_tile.muted_for_me")
    : audioEnabled
      ? t("microphone_on")
      : t("microphone_off");

  // The ORISO form, when the call has an identity for this person. Undefined
  // means upstream's rectangle, which is still what the lobby and the
  // standalone build get.
  //
  // The identity is per PERSON and looked up by user id; the form is per TILE
  // and looked up by this media's own id. They differ when somebody is in the
  // call from two devices: one identity, two forms.
  const { parentUrl } = useOrisoStage();
  const orisoIdentity = useOrisoIdentity(vm.userId, displayName);
  const orisoShape = useOrisoShape(vm.id);
  const orisoEmphasis = useOrisoEmphasis(vm.id);
  /*
   * The name the ROOM uses, not the one the homeserver happens to hold.
   *
   * `displayName` comes from `RoomMember.name`, which matrix-js-sdk answers
   * with the user id for a profile that has none — the normal state of an
   * ORISO account, whose pseudonym lives in the userservice. So every tag,
   * every menu title and every accessible name here said
   * `@cyrus:oriso.org`. One substitution at the top rather than four at the
   * use sites: the id must not survive in the menu after being taken off
   * the tag, which is the half a reviewer would not see in a screenshot.
   */
  const shownName = useShownName(displayName, orisoIdentity, vm.userId);

  /*
   * The line under the name in a person's ⋮ (design 2a): "anonym ·
   * ratsuchend" for an advice seeker, "Beratung" for a counsellor. Only
   * from the role the host published; without it there is no line, never a
   * guessed one.
   */
  const role = orisoIdentity?.role;
  const roleLine =
    role === "asker"
      ? t("oriso.participant_role_asker")
      : role === "counsellor"
        ? t("oriso.participant_role_counsellor")
        : null;

  const [menuOpen, setMenuOpen] = useState(false);
  /*
   * "Anheften — bleibt groß" (S6, design 2a). Stummschalten and Entfernen,
   * which the design gives counsellors, are not here: Element Call and the
   * widget API offer no way to mute or remove another person without new
   * work in the host and the backend.
   */
  const pins = useOrisoPins();
  const pinned = pins.pinned.has(vm.id);
  const onSelectPin = useCallback(
    (e: Event) => {
      e.preventDefault();
      pins.toggle?.(vm.id);
    },
    [pins, vm.id],
  );
  // A half (or the whole) of the Einzelgespräch's circle (#209).
  const inCircle = orisoShape?.focusX !== undefined;
  const actions = inCircle ? (
    menuInCircle
  ) : (
    <>
      {pins.toggle !== null && (
        <ToggleMenuItem
          Icon={PinIcon}
          label={t("oriso.participant_pin")}
          checked={pinned}
          onSelect={onSelectPin}
        />
      )}
      {menuStart}
      <ToggleMenuItem
        Icon={ExpandIcon}
        label={t("video_tile.change_fit_contain")}
        checked={cropVideo}
        onSelect={onSelectFitContain}
      />
      {menuEnd}
    </>
  );
  /*
   * #209: under the circle the `⋮` used to offer only entries that did
   * nothing there — pin, video fit, "always show" — and so did nothing
   * useful. Without a real action for this viewer it is not drawn at all.
   */
  const hasMenu =
    actions !== null && actions !== undefined && actions !== false;
  const menu = (
    <>
      {roleLine !== null && (
        <div
          className={styles.menuHeader}
          data-testid="participant_menu_header"
        >
          <span className={styles.menuHeaderName}>{shownName}</span>
          <span className={styles.menuHeaderRole}>{roleLine}</span>
        </div>
      )}
      {actions}
    </>
  );

  const raisedHandOnClick = vm.local
    ? (): void => void toggleRaisedHand()
    : undefined;

  const showSpeaking = showSpeakingIndicators && speaking;

  const tile = (
    <MediaView
      ref={ref}
      video={video}
      userId={vm.userId}
      unencryptedWarning={unencryptedWarning}
      encryptionStatus={encryptionStatus}
      videoEnabled={videoEnabled}
      videoFit={cropVideo ? "cover" : "contain"}
      className={classNames(className, styles.tile, {
        // Upstream draws speaking and a raised hand as a black gradient ring
        // around the tile. ORISO draws speaking as the person's own colour
        // brightening, which `OrisoFace` does, so the ring must not also
        // appear — two indicators for one state, one of them the exact
        // treatment the handoff rejects.
        [styles.speaking]: orisoIdentity === undefined && showSpeaking,
        [styles.handRaised]:
          orisoIdentity === undefined && !showSpeaking && handRaised,
      })}
      nameTagLeadingIcon={
        <AudioIcon
          width={20}
          height={20}
          aria-label={audioIconLabel}
          data-muted={locallyMuted || !audioEnabled}
          className={styles.muteIcon}
        />
      }
      displayName={shownName}
      mxcAvatarUrl={mxcAvatarUrl}
      focusable={focusable}
      primaryButton={
        primaryButton ??
        (hasMenu && (
          <Menu
            open={menuOpen}
            onOpenChange={setMenuOpen}
            title={shownName}
            // With a role line the header above draws name and role
            // together, as the design does; the title stays as the label.
            showTitle={roleLine === null}
            trigger={
              <button
                aria-label={t("common.options")}
                tabIndex={focusable ? undefined : -1}
              >
                {/* Under the Einzelgespräch's circle the design draws a
                    vertical `⋮` beside each name. */}
                {orisoShape?.focusX === undefined ? (
                  <OverflowHorizontalIcon aria-hidden width={20} height={20} />
                ) : (
                  <OverflowVerticalIcon aria-hidden width={20} height={20} />
                )}
              </button>
            }
            side="left"
            align="start"
          >
            {menu}
          </Menu>
        ))
      }
      raisedHandTime={handRaised ?? undefined}
      currentReaction={reaction ?? undefined}
      raisedHandOnClick={raisedHandOnClick}
      waitingForMedia={waitingForMedia}
      focusUrl={focusUrl}
      audioStreamStats={audioStreamStats}
      videoStreamStats={videoStreamStats}
      orisoIdentity={orisoIdentity}
      orisoShape={orisoShape}
      orisoOwn={vm.local}
      /*
       * The raw speaking state, not the filtered `showSpeaking`.
       *
       * Upstream turns its indicator off in the one-on-one layout because
       * "there's no question as to who is speaking" — but ORISO's
       * Einzelgespräch answers exactly that question with the seam and the
       * rim light, and feeding it the filtered flag meant the rim never
       * appeared at all. Whether and how speaking is drawn is the shape's
       * `speakingAs`, which the layout sets; it is not upstream's indicator
       * policy. The ring that policy governs is still gated above.
       */
      orisoSpeaking={speaking}
      orisoEmphasis={orisoEmphasis}
      orisoParentUrl={parentUrl}
      {...props}
    />
  );

  if (!hasMenu) return tile;
  return (
    <ContextMenu
      title={shownName}
      showTitle={roleLine === null}
      trigger={tile}
      hasAccessibleAlternative
    >
      {menu}
    </ContextMenu>
  );
};

UserMediaTile.displayName = "UserMediaTile";

interface LocalUserMediaTileProps extends TileProps {
  vm: LocalUserMediaViewModel;
  onOpenProfile: (() => void) | null;
}

const LocalUserMediaTile: FC<LocalUserMediaTileProps> = ({
  ref,
  vm,
  onOpenProfile,
  focusable,
  ...props
}) => {
  const { t } = useTranslation();
  const mirror = useBehavior(vm.mirror$);
  const alwaysShow = useBehavior(vm.alwaysShow$);
  const switchCamera = useBehavior(vm.switchCamera$);

  const latestAlwaysShow = useLatest(alwaysShow);
  const onSelectAlwaysShow = useCallback(
    (e: Event) => {
      e.preventDefault();
      vm.setAlwaysShow(!latestAlwaysShow.current);
    },
    [vm, latestAlwaysShow],
  );

  const profile = onOpenProfile && (
    <MenuItem
      Icon={UserProfileIcon}
      label={t("common.profile")}
      onSelect={onOpenProfile}
    />
  );

  return (
    <UserMediaTile
      ref={ref}
      vm={vm}
      locallyMuted={false}
      mirror={mirror}
      primaryButton={
        switchCamera === null ? undefined : (
          <button
            className={styles.switchCamera}
            aria-label={t("switch_camera")}
            onClick={switchCamera}
            tabIndex={focusable ? undefined : -1}
          >
            <SwitchCameraSolidIcon aria-hidden width={20} height={20} />
          </button>
        )
      }
      menuStart={
        <ToggleMenuItem
          Icon={VisibilityOnIcon}
          label={t("video_tile.always_show")}
          checked={alwaysShow}
          onSelect={onSelectAlwaysShow}
        />
      }
      menuEnd={profile}
      // Under the circle: my profile, if the call can open it — the rest
      // changes nothing there (#209).
      menuInCircle={profile}
      focusable={focusable}
      {...props}
    />
  );
};

LocalUserMediaTile.displayName = "LocalUserMediaTile";

interface RemoteUserMediaTileProps extends TileProps {
  vm: RemoteUserMediaViewModel;
}

const RemoteUserMediaTile: FC<RemoteUserMediaTileProps> = ({
  ref,
  vm,
  ...props
}) => {
  const { t } = useTranslation();
  const waitingForMedia = useBehavior(vm.waitingForMedia$);
  const locallyMuted = useBehavior(vm.locallyMuted$);
  const localVolume = useBehavior(vm.localVolume$);
  const onSelectMute = useCallback(
    (e: Event) => {
      e.preventDefault();
      vm.toggleLocallyMuted();
    },
    [vm],
  );
  const onChangeLocalVolume = useCallback(
    (v: number) => vm.setLocalVolume(v),
    [vm],
  );
  const onCommitLocalVolume = useCallback(() => vm.commitLocalVolume(), [vm]);

  const VolumeIcon = locallyMuted ? VolumeOffIcon : VolumeOnIcon;
  /*
   * #209: under the Einzelgespräch's circle anybody can mute the other
   * person, or turn them down — for themselves. That is what Element Call can
   * do without the server; muting somebody for everybody would be moderation
   * the platform does not have, so the `⋮` holds only these.
   */
  const listening = (
    <>
      <ToggleMenuItem
        Icon={MicOffIcon}
        label={t("video_tile.mute_for_me")}
        checked={locallyMuted}
        onSelect={onSelectMute}
      />
      {/* TODO: Figure out how to make this slider keyboard accessible */}
      <MenuItem as="div" Icon={VolumeIcon} label={null} onSelect={null}>
        <Slider
          className={styles.volumeSlider}
          label={t("video_tile.volume")}
          value={localVolume}
          onValueChange={onChangeLocalVolume}
          onValueCommit={onCommitLocalVolume}
          min={0}
          max={1}
          step={0.01}
        />
      </MenuItem>
    </>
  );

  return (
    <UserMediaTile
      ref={ref}
      vm={vm}
      waitingForMedia={waitingForMedia}
      locallyMuted={locallyMuted}
      mirror={false}
      menuStart={listening}
      menuInCircle={listening}
      {...props}
    />
  );
};

RemoteUserMediaTile.displayName = "RemoteUserMediaTile";

interface GridTileProps {
  ref?: Ref<HTMLDivElement>;
  vm: GridTileViewModel;
  onOpenProfile: (() => void) | null;
  targetWidth: number;
  targetHeight: number;
  className?: string;
  style?: ComponentProps<typeof animated.div>["style"];
  showSpeakingIndicators: boolean;
  focusable: boolean;
}

export const GridTile: FC<GridTileProps> = ({
  ref: theirRef,
  vm,
  onOpenProfile,
  ...props
}) => {
  const ourRef = useRef<HTMLDivElement | null>(null);
  const ref = useMergedRefs(ourRef, theirRef);
  const media = useBehavior(vm.media$);
  const focusUrl = useBehavior(media.focusUrl$);
  const displayName = useBehavior(media.displayName$);
  const mxcAvatarUrl = useBehavior(media.mxcAvatarUrl$);

  if (media instanceof LocalUserMediaViewModel) {
    return (
      <LocalUserMediaTile
        ref={ref}
        vm={media}
        onOpenProfile={onOpenProfile}
        focusUrl={focusUrl}
        displayName={displayName}
        mxcAvatarUrl={mxcAvatarUrl}
        {...props}
      />
    );
  } else {
    return (
      <RemoteUserMediaTile
        ref={ref}
        vm={media}
        focusUrl={focusUrl}
        displayName={displayName}
        mxcAvatarUrl={mxcAvatarUrl}
        {...props}
      />
    );
  }
};

GridTile.displayName = "GridTile";
