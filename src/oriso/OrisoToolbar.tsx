/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type FC,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  type TouchEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import classNames from "classnames";
import {
  EndCallIcon,
  GroupIcon,
  CollapseIcon,
  LinkIcon,
  FullScreenIcon,
  ImageIcon,
  ListBulletedIcon,
  MicOffSolidIcon,
  MicOnSolidIcon,
  OverflowVerticalIcon,
  RaisedHandSolidIcon,
  SettingsSolidIcon,
  ShareScreenSolidIcon,
  VideoCallOffSolidIcon,
  VideoCallSolidIcon,
  VolumeOnSolidIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";

import { focusOnOpen, trackInputModality } from "./inputModality";
import styles from "./OrisoToolbar.module.css";
import { type InviteLinkReply } from "./inviteLink";
import {
  type CallParticipant,
  OrisoParticipantsPanel,
} from "./OrisoParticipantsPanel";
import { type StageView, ViewSwitcher } from "./ViewSwitcher";

/** What the call menu (⋮) holds; shared by the bar and the mobile header. */
export interface CallMenuProps {
  /** Full title when the call header has to truncate it. */
  roomTitle?: string;
  /** Null hides the notes entry. */
  onToggleNotes: (() => void) | null;
  onHangup: () => void;
  participantCount: number;
  /**
   * Who is in the call, for "Teilnehmende" (#2233). Absent keeps the entry a
   * plain count, as before.
   */
  participants?: readonly CallParticipant[];
  /**
   * Asks the host for the call's link: "Einladelink senden" in the menu and
   * "Person einladen" in the participants panel. Null hides both.
   */
  inviteRequest?: (() => Promise<InviteLinkReply>) | null;
  /**
   * "Hintergrund": opens the atmosphere popover in the header. The label is
   * the motif that is on; null hides the entry (no atmosphere on this stage).
   */
  backgroundLabel?: string | null;
  onOpenBackground?: (() => void) | null;
  /** Null hides it: screen sharing is not available here. */
  onToggleScreenShare: (() => void) | null;
  sharingScreen: boolean;
  /** Null hides both: this window mode mounts no settings dialog. */
  onOpenSoundSettings: (() => void) | null;
  onOpenSettings: (() => void) | null;
  /** People knocking on this call's link, from the host (#108). */
  waitingCount?: number;
  /**
   * "Laserpointer": whether the others see where I point on a shared screen.
   * Null hides the switch — nobody else is sharing, or the call is not
   * end-to-end encrypted.
   */
  pointing?: boolean | null;
  onPointingChange?: ((pointing: boolean) => void) | null;
  onTouchEnd?: (e: TouchEvent) => void;
}

interface Props extends CallMenuProps {
  audioMuted: boolean;
  /** Null while the microphone cannot be toggled. */
  onToggleAudio: (() => void) | null;
  /** The microphone is being switched on or off; the button waits for it. */
  audioBusy?: boolean;
  showVideo?: boolean;
  videoMuted: boolean;
  onToggleVideo: (() => void) | null;
  /** The camera is being switched on or off; the button waits for it. */
  videoBusy?: boolean;
  /** Null hides the hand: reactions are not available in this call. */
  handRaised: boolean;
  onToggleHand: (() => void) | null;
  /** "Meine Gesprächsnotiz" is open (#112). */
  notesOpen?: boolean;
  /**
   * "Bildschirm teilen" in the bar itself, not only in the menu: the video
   * call's bar in design 5a. An audio call keeps it in the menu.
   */
  screenShareInBar?: boolean;
  /**
   * The phone's full-screen bar (5b/5d, S9): one white bar with the
   * microphone, the camera (video only), the hand, the notes and a round
   * hang-up at its end. No `⋮` — the call menu is in the header there.
   */
  compact?: boolean;
  className?: string;
}

/**
 * The ORISO control bar, section 1c of the handoff.
 *
 * One white bar with the microphone, the camera, the hand, the notes and a
 * `⋮`, and the hang-up beside it as a round button of its own. Upstream's
 * black buttons and the view rail are gone from the footer; the rail lives
 * in the call header (S5), the `⋮` menu holds "Hintergrund" as in design 2a;
 * "Namen & Symbole" moved into the settings (#2233).
 *
 * The menu is rendered INSIDE the toolbar rather than in a portal, so the
 * toolbar's own z-index is the menu's too. That is the stacking order's rule
 * for the toolbar: z 20 on the toolbar itself, never only on its menu.
 */
export const OrisoToolbar: FC<Props> = ({
  audioMuted,
  onToggleAudio,
  audioBusy = false,
  showVideo = true,
  videoMuted,
  onToggleVideo,
  videoBusy = false,
  handRaised,
  onToggleHand,
  onToggleNotes,
  notesOpen = false,
  roomTitle,
  onHangup,
  participantCount,
  participants,
  inviteRequest = null,
  backgroundLabel = null,
  onOpenBackground = null,
  onToggleScreenShare,
  sharingScreen,
  screenShareInBar = false,
  onOpenSoundSettings,
  onOpenSettings,
  waitingCount = 0,
  pointing = null,
  onPointingChange = null,
  onTouchEnd,
  compact = false,
  className,
}) => {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = useCallback((refocus: boolean) => {
    setMenuOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  useMenuPopover(menuOpen, setMenuOpen, triggerRef, menuRef);
  const people = usePeoplePanel(triggerRef);

  const micLabel = audioMuted
    ? t("unmute_microphone_button_label")
    : t("mute_microphone_button_label");
  const videoLabel = videoMuted
    ? t("start_video_button_label")
    : t("stop_video_button_label");
  const waiting =
    waitingCount > 0 ? t("oriso.waiting_count", { count: waitingCount }) : null;
  const menuLabel = waiting
    ? `${t("oriso.call_menu_label")}, ${waiting}`
    : t("oriso.call_menu_label");
  const shareLabel = sharingScreen
    ? t("stop_screenshare_button_label")
    : t("screenshare_button_label");
  const handLabel = handRaised
    ? t("action.lower_hand")
    : t("action.raise_hand");

  /* Round with the receiver only (Frank, 12 Nov, #2233): the word stays as
     the button's name for a screen reader and its tooltip. */
  const hangup = (
    <button
      type="button"
      className={styles.hangup}
      title={t("hangup_button_label")}
      onClick={onHangup}
      onTouchEnd={onTouchEnd}
      data-testid="incall_leave"
    >
      <EndCallIcon aria-hidden width={24} height={24} />
      <span className={styles.hangupLabel}>{t("oriso.hangup")}</span>
    </button>
  );

  return (
    <div
      className={classNames(styles.toolbar, className)}
      data-compact={compact || undefined}
      data-testid="oriso-toolbar"
    >
      <div
        className={styles.bar}
        role="toolbar"
        aria-label={t("oriso.controls_label")}
      >
        <ToolbarButton
          label={micLabel}
          state={audioMuted ? "off" : "live"}
          onClick={onToggleAudio}
          busy={audioBusy}
          onTouchEnd={onTouchEnd}
          testId="incall_mute"
        >
          {audioMuted ? <MicOffSolidIcon /> : <MicOnSolidIcon />}
        </ToolbarButton>
        {showVideo && (
          <ToolbarButton
            label={videoLabel}
            state={videoMuted ? "off" : "live"}
            onClick={onToggleVideo}
            busy={videoBusy}
            onTouchEnd={onTouchEnd}
            testId="incall_videomute"
          >
            {videoMuted ? <VideoCallOffSolidIcon /> : <VideoCallSolidIcon />}
          </ToolbarButton>
        )}
        {onToggleHand !== null && (
          <ToolbarButton
            label={handLabel}
            state={handRaised ? "raised" : "off"}
            pressed={handRaised}
            onClick={onToggleHand}
            onTouchEnd={onTouchEnd}
            testId="incall_raise_hand"
          >
            <RaisedHandSolidIcon />
          </ToolbarButton>
        )}
        {screenShareInBar && !compact && onToggleScreenShare !== null && (
          <ToolbarButton
            label={shareLabel}
            state={sharingScreen ? "live" : "off"}
            pressed={sharingScreen}
            onClick={onToggleScreenShare}
            onTouchEnd={onTouchEnd}
            testId="incall_screenshare"
          >
            <ShareScreenSolidIcon />
          </ToolbarButton>
        )}
        {onToggleNotes !== null && (
          <ToolbarButton
            label={t("oriso.notes_label")}
            state={notesOpen ? "open" : "off"}
            pressed={notesOpen}
            onClick={onToggleNotes}
            onTouchEnd={onTouchEnd}
            testId="incall_notes"
          >
            <ListBulletedIcon />
          </ToolbarButton>
        )}
        {!compact && (
          <ToolbarButton
            ref={triggerRef}
            label={menuLabel}
            state={menuOpen ? "open" : "off"}
            expanded={menuOpen}
            controls={menuId}
            onClick={() => {
              people.close(false);
              setMenuOpen((open) => !open);
            }}
            onTouchEnd={onTouchEnd}
            testId="incall_menu"
          >
            <OverflowVerticalIcon />
            {waiting && (
              <span className={styles.badge} data-testid="oriso-waiting-badge">
                {waitingCount > 99 ? "99+" : waitingCount}
              </span>
            )}
          </ToolbarButton>
        )}
        {/* On a phone the hang-up is round and inside the one bar (5b/5d). */}
        {compact && hangup}
      </div>
      {!compact && hangup}
      {menuOpen && !compact && (
        <CallMenuPanel
          ref={menuRef}
          id={menuId}
          onClose={closeMenu}
          roomTitle={roomTitle}
          participantCount={participantCount}
          participants={participants}
          inviteRequest={inviteRequest}
          onOpenParticipants={participants ? people.open : null}
          backgroundLabel={backgroundLabel}
          onOpenBackground={onOpenBackground}
          onToggleScreenShare={onToggleScreenShare}
          sharingScreen={sharingScreen}
          pointing={pointing}
          onPointingChange={onPointingChange}
          onToggleNotes={onToggleNotes}
          onOpenSoundSettings={onOpenSoundSettings}
          onOpenSettings={onOpenSettings}
          onHangup={onHangup}
          waitingCount={waitingCount}
          onTouchEnd={onTouchEnd}
        />
      )}
      {people.inviting !== null && participants && !compact && (
        <OrisoParticipantsPanel
          ref={people.panelRef}
          participants={participants}
          inviteRequest={inviteRequest}
          inviting={people.inviting}
          onClose={people.close}
          onTouchEnd={onTouchEnd}
        />
      )}
    </div>
  );
};

/**
 * The participants panel's state, beside the menu that opens it: null while
 * closed, else whether it was opened to invite somebody (#2233).
 */
function usePeoplePanel(triggerRef: RefObject<HTMLElement | null>): {
  inviting: boolean | null;
  open: (inviting: boolean) => void;
  close: (refocus: boolean) => void;
  panelRef: RefObject<HTMLDivElement | null>;
} {
  const [inviting, setInviting] = useState<boolean | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const close = useCallback(
    (refocus: boolean) => {
      setInviting(null);
      if (refocus) triggerRef.current?.focus();
    },
    [triggerRef],
  );
  const setOpen = useCallback((open: boolean) => {
    if (!open) setInviting(null);
  }, []);
  useMenuPopover(inviting !== null, setOpen, triggerRef, panelRef);
  return { inviting, open: setInviting, close, panelRef };
}

/**
 * A popover's own housekeeping: a click anywhere else closes it, and
 * opening moves focus to the title or first button so a keyboard user lands in it.
 */
export function useMenuPopover(
  open: boolean,
  setOpen: (open: boolean) => void,
  triggerRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent): void => {
      const target = e.target as Node;
      if (
        panelRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      )
        return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return (): void =>
      document.removeEventListener("pointerdown", onPointerDown);
  }, [open, setOpen, triggerRef, panelRef]);

  // Before any menu opens: how it was opened decides the ring (#209).
  useEffect(() => trackInputModality(), []);

  useEffect(() => {
    if (!open) return;
    const target = panelRef.current?.querySelector<HTMLElement>(
      "[data-popover-title], button",
    );
    if (target) focusOnOpen(target);
  }, [open, panelRef]);
}

/** Anchors the phone panel to the call viewport while its trigger stays in the header. */
function useFitHeaderPanel(
  open: boolean,
  triggerRef: RefObject<HTMLElement | null>,
  panelRef: RefObject<HTMLElement | null>,
): void {
  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!panel || !trigger) return;

    const header = trigger.closest("header");
    const fit = (): void => {
      const anchor = trigger.getBoundingClientRect();
      const width = window.innerWidth;
      const headerBottom =
        header?.getBoundingClientRect().bottom ?? anchor.bottom;
      const gutter = 16;
      const offset =
        getComputedStyle(trigger).direction === "rtl"
          ? gutter - anchor.left
          : anchor.right - (width - gutter);
      panel.style.setProperty("--oriso-menu-inline-offset", `${offset}px`);
      panel.style.setProperty(
        "--oriso-menu-anchor-bottom",
        `${headerBottom}px`,
      );
      panel.style.setProperty(
        "--oriso-menu-block-gap",
        `${Math.max(0, headerBottom - anchor.bottom)}px`,
      );
    };

    fit();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    observer?.observe(header ?? trigger);
    window.addEventListener("resize", fit);
    return (): void => {
      observer?.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [open, triggerRef, panelRef]);
}

interface CallMenuPanelProps extends CallMenuProps {
  ref?: Ref<HTMLDivElement>;
  id: string;
  /** Up from the bar (desktop), or down from the header's ⋮ (phone, S9). */
  placement?: "bar" | "header";
  /** Closes the menu; `refocus` puts focus back on its trigger. */
  onClose: (refocus: boolean) => void;
  /** Sections above the usual ones: on a phone the view rail and the window. */
  extra?: ReactNode;
  /**
   * Opens the participants panel, to invite somebody or just to look. Null
   * keeps "Teilnehmende" a plain count.
   */
  onOpenParticipants?: ((inviting: boolean) => void) | null;
  className?: string;
}

/**
 * The call menu's panel (1c), wherever its `⋮` is: in the bar on a desktop,
 * in the header on a phone (S9). The owner positions it and closes it on an
 * outside click; Escape and picking an entry close it from inside.
 */
export const CallMenuPanel: FC<CallMenuPanelProps> = ({
  ref,
  id,
  placement = "bar",
  onClose,
  extra,
  className,
  roomTitle,
  participantCount,
  participants,
  inviteRequest = null,
  onOpenParticipants = null,
  backgroundLabel = null,
  onOpenBackground = null,
  onToggleScreenShare,
  sharingScreen,
  onToggleNotes,
  onOpenSoundSettings,
  onOpenSettings,
  onHangup,
  waitingCount = 0,
  pointing = null,
  onPointingChange = null,
  onTouchEnd,
}) => {
  const { t } = useTranslation();
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    onClose(true);
  };
  /** Runs a menu entry and closes the menu behind it. */
  const pick =
    (action: () => void, refocus = false) =>
    (): void => {
      onClose(refocus);
      action();
    };
  const waiting =
    waitingCount > 0 ? t("oriso.waiting_count", { count: waitingCount }) : null;
  const shareLabel = sharingScreen
    ? t("stop_screenshare_button_label")
    : t("screenshare_button_label");
  // People, not devices: somebody on a laptop and a phone is one person, as
  // in the "Teilnehmende" list this row opens (#2233 review).
  const peopleCount = participants?.length ?? participantCount;
  const participantsRow = (
    <>
      <span className={styles.rowLabel}>{t("oriso.menu_participants")}</span>
      <span className={styles.rowHint}>
        {peopleCount}
        {waiting && <span className={styles.waiting}> · {waiting}</span>}
      </span>
      <GroupIcon aria-hidden width={21} height={21} />
    </>
  );

  return (
    // A popover of buttons rather than an ARIA menu: it holds the view
    // rail, which is a radio group and may not sit inside role="menu".
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={ref}
      id={id}
      className={classNames(styles.menu, className)}
      data-placement={placement}
      aria-label={t("oriso.call_menu_label")}
      role="group"
      data-testid="oriso-call-menu"
      onKeyDown={onKeyDown}
      // Its entries and its scroll area, or a tap reaches the call and
      // hides the footer, menu and all.
      onTouchEnd={onTouchEnd}
    >
      {roomTitle && (
        <p
          className={styles.roomTitle}
          tabIndex={-1}
          title={roomTitle}
          data-popover-title
        >
          {roomTitle}
        </p>
      )}
      {extra}
      <div className={styles.section}>
        {onOpenParticipants === null ? (
          <div className={styles.row} data-entry="participants">
            {participantsRow}
          </div>
        ) : (
          // Opens who is in the call, with inviting somebody (#2233).
          <button
            type="button"
            className={classNames(styles.row, styles.entry)}
            data-entry="participants"
            aria-haspopup="dialog"
            onClick={pick(() => onOpenParticipants(false))}
          >
            {participantsRow}
          </button>
        )}
        {inviteRequest !== null && onOpenParticipants !== null && (
          <MenuEntry
            entry="invite"
            label={t("oriso.menu_invite")}
            onClick={pick(() => onOpenParticipants(true))}
          >
            <LinkIcon aria-hidden width={21} height={21} />
          </MenuEntry>
        )}
      </div>
      <div className={styles.section}>
        {pointing !== null && onPointingChange !== null && (
          <div className={styles.row} data-entry="pointer">
            <span className={styles.rowLabel}>
              <span id={`${id}-pointer`}>{t("oriso.pointer_label")}</span>
              <span
                id={`${id}-pointer-state`}
                className={styles.rowDescription}
              >
                {pointing ? t("oriso.pointer_on") : t("oriso.pointer_off")}
              </span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={pointing}
              aria-labelledby={`${id}-pointer`}
              aria-describedby={`${id}-pointer-state`}
              className={styles.switch}
              data-state={pointing ? "on" : "off"}
              // Picking closes the menu: the next thing is to point.
              onClick={pick(() => onPointingChange(!pointing))}
              onTouchEnd={onTouchEnd}
              data-testid="oriso-pointer-switch"
            >
              <span className={styles.switchThumb} aria-hidden="true" />
            </button>
          </div>
        )}
        {onToggleScreenShare !== null && (
          <MenuEntry
            entry="share_screen"
            label={shareLabel}
            onClick={pick(onToggleScreenShare)}
          >
            <ShareScreenSolidIcon aria-hidden width={21} height={21} />
          </MenuEntry>
        )}
        {onOpenBackground !== null && (
          <MenuEntry
            entry="background"
            label={t("oriso.menu_background")}
            hint={backgroundLabel ?? undefined}
            onClick={pick(onOpenBackground)}
          >
            <ImageIcon aria-hidden width={21} height={21} />
          </MenuEntry>
        )}
        {onToggleNotes !== null && (
          <MenuEntry
            entry="notes"
            label={t("oriso.notes_label")}
            onClick={pick(onToggleNotes)}
          >
            <ListBulletedIcon aria-hidden width={21} height={21} />
          </MenuEntry>
        )}
        {onOpenSoundSettings !== null && (
          <MenuEntry
            entry="sound"
            label={t("oriso.menu_sound_devices")}
            onClick={pick(onOpenSoundSettings, true)}
          >
            <VolumeOnSolidIcon aria-hidden width={21} height={21} />
          </MenuEntry>
        )}
        {onOpenSettings !== null && (
          <MenuEntry
            entry="settings"
            label={t("common.settings")}
            onClick={pick(onOpenSettings, true)}
          >
            <SettingsSolidIcon aria-hidden width={21} height={21} />
          </MenuEntry>
        )}
      </div>
      <div className={styles.section}>
        <MenuEntry
          entry="leave"
          label={t("oriso.menu_leave")}
          onClick={pick(onHangup)}
          danger
        >
          <EndCallIcon aria-hidden width={21} height={21} />
        </MenuEntry>
      </div>
    </div>
  );
};

interface ToolbarButtonProps {
  ref?: Ref<HTMLButtonElement>;
  label: string;
  /**
   * What the round fill says: `live` is a device that is on, `raised` the
   * hand, `open` a panel this button opened; `off` is no fill at all.
   */
  state: "off" | "live" | "raised" | "open";
  onClick: (() => void) | null;
  /**
   * Waiting for the last click to take effect. Announced to assistive
   * technology only: the button stays enabled (and keeps focus), because a
   * second click is queued and undoes the first.
   */
  busy?: boolean;
  pressed?: boolean;
  expanded?: boolean;
  controls?: string;
  onTouchEnd?: (e: TouchEvent) => void;
  testId: string;
  children: ReactNode;
}

const ToolbarButton: FC<ToolbarButtonProps> = ({
  ref,
  label,
  state,
  onClick,
  busy = false,
  pressed,
  expanded,
  controls,
  onTouchEnd,
  testId,
  children,
}) => (
  <button
    ref={ref}
    type="button"
    className={styles.button}
    data-state={state}
    aria-label={label}
    title={label}
    aria-pressed={pressed}
    aria-expanded={expanded}
    aria-controls={expanded ? controls : undefined}
    aria-busy={busy || undefined}
    disabled={onClick === null}
    onClick={onClick ?? undefined}
    onTouchEnd={onTouchEnd}
    data-testid={testId}
  >
    <span className={styles.fill} aria-hidden="true">
      {children}
    </span>
  </button>
);

export const MenuEntry: FC<{
  entry: string;
  label: string;
  /** Grey, at the row's end: what is on ("Lichtung"). */
  hint?: string;
  onClick: () => void;
  danger?: boolean;
  children: ReactNode;
}> = ({ entry, label, hint, onClick, danger, children }) => (
  <button
    type="button"
    className={classNames(styles.row, styles.entry, {
      [styles.danger]: danger,
    })}
    data-entry={entry}
    onClick={onClick}
  >
    <span className={styles.rowLabel}>{label}</span>
    {hint !== undefined && <span className={styles.rowHint}>{hint}</span>}
    {children}
  </button>
);

interface MobileMenuProps extends CallMenuProps {
  /** "Ansicht": the view rail, which has no room in a phone's header. */
  views?: {
    offer: readonly StageView[];
    active: StageView;
    onChange: (view: StageView) => void;
  } | null;
  /**
   * "Schweben" / "Vollbild": the host shows the call full screen or floating
   * in the upper half (5c). Null when the host keeps its own window buttons.
   */
  onToggleWindow?: (() => void) | null;
  /** Whether the host shows the call full screen right now. */
  fullscreen?: boolean;
}

/**
 * The call menu behind the header's ⋮ on a phone (5b, S9).
 *
 * Everything the bar has no room for: the view rail, the window ("Schweben"
 * while full screen, "Vollbild" while floating) and the usual call menu.
 */
export const OrisoMobileMenu: FC<MobileMenuProps> = ({
  views = null,
  onToggleWindow = null,
  fullscreen = true,
  onTouchEnd,
  ...menu
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);
  useMenuPopover(open, setOpen, triggerRef, panelRef);
  const people = usePeoplePanel(triggerRef);
  useFitHeaderPanel(open, triggerRef, panelRef);
  useFitHeaderPanel(people.inviting !== null, triggerRef, people.panelRef);

  const waitingCount = menu.waitingCount ?? 0;
  const waiting =
    waitingCount > 0 ? t("oriso.waiting_count", { count: waitingCount }) : null;
  const label = waiting
    ? `${t("oriso.call_menu_label")}, ${waiting}`
    : t("oriso.call_menu_label");
  const windowLabel = fullscreen
    ? t("oriso.window_float")
    : t("oriso.window_fullscreen");

  const extra = (views !== null || onToggleWindow !== null) && (
    <>
      {views !== null && views.offer.length > 1 && (
        <div className={styles.menuSection} data-entry="views">
          <span className={styles.sectionTitle}>{t("oriso.menu_view")}</span>
          <ViewSwitcher
            tone="light"
            active={views.active}
            offer={views.offer}
            onChange={views.onChange}
            onTouchEnd={onTouchEnd}
          />
        </div>
      )}
      {onToggleWindow !== null && (
        <div className={styles.section}>
          <MenuEntry
            entry="window"
            label={windowLabel}
            onClick={() => {
              close(false);
              onToggleWindow();
            }}
          >
            {fullscreen ? (
              <CollapseIcon aria-hidden width={21} height={21} />
            ) : (
              <FullScreenIcon aria-hidden width={21} height={21} />
            )}
          </MenuEntry>
        </div>
      )}
    </>
  );

  return (
    <div className={styles.mobileMenu}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.mobileTrigger}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          people.close(false);
          setOpen((was) => !was);
        }}
        onTouchEnd={onTouchEnd}
        data-testid="oriso-mobile-menu"
      >
        <OverflowVerticalIcon aria-hidden width={22} height={22} />
        {waiting && (
          <span className={styles.badge} data-testid="oriso-waiting-badge">
            {waitingCount > 99 ? "99+" : waitingCount}
          </span>
        )}
      </button>
      {open && (
        <CallMenuPanel
          {...menu}
          ref={panelRef}
          id={id}
          placement="header"
          onClose={close}
          extra={extra}
          onOpenParticipants={menu.participants ? people.open : null}
          onTouchEnd={onTouchEnd}
        />
      )}
      {people.inviting !== null && menu.participants && (
        <OrisoParticipantsPanel
          ref={people.panelRef}
          participants={menu.participants}
          inviteRequest={menu.inviteRequest ?? null}
          inviting={people.inviting}
          placement="header"
          onClose={people.close}
          onTouchEnd={onTouchEnd}
        />
      )}
    </div>
  );
};
