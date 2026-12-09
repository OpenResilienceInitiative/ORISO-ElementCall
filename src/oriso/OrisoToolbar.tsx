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
import { logger } from "matrix-js-sdk/lib/logger";
import {
  ChevronDownIcon,
  ChevronUpIcon,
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
import {
  type ReactionOption,
  ReactionSet,
  ReactionsRowSize,
} from "../reactions";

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
  onTouchEnd?: (e: TouchEvent) => void;
}

interface Props extends CallMenuProps {
  audioMuted: boolean;
  /** Null while the microphone cannot be toggled. */
  onToggleAudio: (() => void) | null;
  showVideo?: boolean;
  videoMuted: boolean;
  onToggleVideo: (() => void) | null;
  /** Null hides the hand: reactions are not available in this call. */
  handRaised: boolean;
  onToggleHand: (() => void) | null;
  /**
   * "Interagieren im Call", behind the hand (press and hold, #234): the emoji
   * reactions, as upstream's `ReactionPopupMenu`. Null leaves them out.
   */
  onReact?: ((reaction: ReactionOption) => Promise<void>) | null;
  /** False while my last reaction is still on screen: one at a time. */
  canReact?: boolean;
  /**
   * "Laserpointer", also behind the hand: whether the others see where I
   * point on a shared screen. Null hides the switch — nobody else is
   * sharing, or the call is not end-to-end encrypted.
   */
  pointing?: boolean | null;
  onPointingChange?: ((pointing: boolean) => void) | null;
  /** `MAX_POINTERS` others point already: the switch waits, greyed out. */
  pointerFull?: boolean;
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
  showVideo = true,
  videoMuted,
  onToggleVideo,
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
  onReact = null,
  canReact = true,
  pointing = null,
  onPointingChange = null,
  pointerFull = false,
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
            onTouchEnd={onTouchEnd}
            testId="incall_videomute"
          >
            {videoMuted ? <VideoCallOffSolidIcon /> : <VideoCallSolidIcon />}
          </ToolbarButton>
        )}
        {onToggleHand !== null && (
          <HandButton
            label={handLabel}
            raised={handRaised}
            onToggleHand={onToggleHand}
            onReact={onReact}
            canReact={canReact}
            pointing={pointing}
            onPointingChange={onPointingChange}
            pointerFull={pointerFull}
            onOpen={() => {
              people.close(false);
              setMenuOpen(false);
            }}
            onTouchEnd={onTouchEnd}
          />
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

/** How long a press on the hand opens its interaction menu instead. */
export const LONG_PRESS_MS = 450;

/**
 * The hand, and behind it the call's interactions (#234).
 *
 * A tap raises or lowers the hand, as before. Pressing and holding — or a
 * right click, ↑, Shift+F10 or the context-menu key — opens "Interagieren
 * im Call" above it: the hand, the emoji reactions upstream Element Call
 * offers, and the laser pointer while somebody else shares a screen. A
 * small corner mark on the hand says that there is more; a red dot, that my
 * pointer is on.
 */
const HandButton: FC<{
  label: string;
  raised: boolean;
  onToggleHand: () => void;
  onReact: ((reaction: ReactionOption) => Promise<void>) | null;
  canReact: boolean;
  pointing: boolean | null;
  onPointingChange: ((pointing: boolean) => void) | null;
  pointerFull: boolean;
  /** The bar's other popovers close when this one opens. */
  onOpen: () => void;
  onTouchEnd?: (e: TouchEvent) => void;
}> = ({
  label,
  raised,
  onToggleHand,
  onReact,
  canReact,
  pointing,
  onPointingChange,
  pointerFull,
  onOpen,
  onTouchEnd,
}) => {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The press that opened the menu must not also raise the hand.
  const held = useRef(false);
  useMenuPopover(open, setOpen, triggerRef, panelRef);
  useEffect(() => (): void => clearTimeout(timer.current), []);

  const pointerOffered = pointing !== null && onPointingChange !== null;
  const hasMenu = onReact !== null || pointerOffered;
  const openMenu = (): void => {
    onOpen();
    setOpen(true);
  };
  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);
  const stop = (): void => clearTimeout(timer.current);

  return (
    <div className={styles.handWrap}>
      <button
        ref={triggerRef}
        type="button"
        className={styles.button}
        data-state={raised ? "raised" : open ? "open" : "off"}
        aria-label={label}
        aria-pressed={raised}
        // The hand's own state is aria-pressed (raised); the strip is
        // announced by aria-haspopup and named by aria-controls while open.
        aria-haspopup={hasMenu ? "dialog" : undefined}
        aria-controls={open ? id : undefined}
        aria-describedby={hasMenu ? `${id}-hint` : undefined}
        title={hasMenu ? `${label} · ${t("oriso.hand_hold_hint")}` : label}
        onPointerDown={(e) => {
          held.current = false;
          if (!hasMenu || e.button !== 0) return;
          stop();
          timer.current = setTimeout(() => {
            held.current = true;
            openMenu();
          }, LONG_PRESS_MS);
        }}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onContextMenu={(e) => {
          if (!hasMenu) return;
          // A right click, and the phone's own long-press menu.
          e.preventDefault();
          stop();
          openMenu();
        }}
        onKeyDown={(e) => {
          if (!hasMenu) return;
          if (
            e.key === "ArrowUp" ||
            e.key === "ContextMenu" ||
            (e.key === "F10" && e.shiftKey)
          ) {
            e.preventDefault();
            openMenu();
          }
        }}
        onClick={(e) => {
          // A key press (detail 0) always toggles; a held press does not.
          if (held.current && e.detail !== 0) {
            held.current = false;
            return;
          }
          onToggleHand();
        }}
        onTouchEnd={onTouchEnd}
        data-testid="incall_raise_hand"
      >
        <span className={styles.fill} aria-hidden="true">
          <RaisedHandSolidIcon />
          {hasMenu && <span className={styles.more} />}
          {pointing === true && (
            <span className={styles.pointerOn} data-testid="oriso-pointer-on" />
          )}
        </span>
      </button>
      {hasMenu && (
        <span id={`${id}-hint`} hidden>
          {t("oriso.hand_hold_hint")}
        </span>
      )}
      {open && (
        <InteractionPanel
          ref={panelRef}
          id={id}
          label={label}
          raised={raised}
          onToggleHand={onToggleHand}
          onReact={onReact}
          canReact={canReact}
          pointing={pointing}
          onPointingChange={onPointingChange}
          pointerFull={pointerFull}
          onClose={close}
          onTouchEnd={onTouchEnd}
        />
      )}
    </div>
  );
};

/**
 * The laser pointer as an icon: the drop the others see on the shared
 * screen, with its square tip at the top left. Outlined while off, filled
 * while on — a toggle like the hand beside it, not a switch row.
 */
const PointerIcon: FC = () => (
  <svg viewBox="0 0 24 24" width={22} height={22} aria-hidden="true">
    <path d="M4 4h8.5a7.5 7.5 0 1 1-8.5 7.4z" className={styles.pointerDrop} />
    <circle cx="12" cy="12" r="2.4" className={styles.pointerDot} />
  </svg>
);

/**
 * "Interagieren im Call": upstream Element Call's `ReactionPopupMenu`
 * (src/button/ReactionToggleButton.tsx) as one glass strip above the bar,
 * exactly as wide as its icons (Frank, 9 Dec 2026). The same behaviour: the
 * hand first, the first `ReactionsRowSize` reactions with "more" for the
 * rest, H and 1–5 as shortcuts (bound by `useCallViewKeyboardShortcuts`),
 * one reaction at a time, an error stays in view, a sent reaction closes
 * it. ORISO adds the laser pointer beside the hand — both are toggles —
 * while somebody else shares a screen.
 */
const InteractionPanel: FC<{
  ref?: Ref<HTMLDivElement>;
  id: string;
  label: string;
  raised: boolean;
  onToggleHand: () => void;
  onReact: ((reaction: ReactionOption) => Promise<void>) | null;
  canReact: boolean;
  pointing: boolean | null;
  onPointingChange: ((pointing: boolean) => void) | null;
  pointerFull: boolean;
  onClose: (refocus: boolean) => void;
  onTouchEnd?: (e: TouchEvent) => void;
}> = ({
  ref,
  id,
  label,
  raised,
  onToggleHand,
  onReact,
  canReact,
  pointing,
  onPointingChange,
  pointerFull,
  onClose,
  onTouchEnd,
}) => {
  const { t } = useTranslation();
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Every close gives focus back to the hand, which opened the strip.
  const pick = (action: () => void) => (): void => {
    onClose(true);
    action();
  };
  const react = (r: ReactionOption): void => {
    if (onReact === null) return;
    setBusy(true);
    onReact(r).then(
      () => {
        setBusy(false);
        onClose(true);
      },
      (e: unknown) => {
        setBusy(false);
        // Our words in the strip; the cause goes to the log.
        logger.warn("Reaction not sent", e);
        setError(t("oriso.reaction_failed"));
      },
    );
  };
  const reactionButton = (r: ReactionOption, i: number): ReactNode => {
    const key = i < ReactionsRowSize ? String(i + 1) : undefined;
    return (
      <button
        key={r.name}
        type="button"
        className={styles.reaction}
        title={key ? `${r.name} (${key})` : r.name}
        aria-label={r.name}
        aria-keyshortcuts={key}
        disabled={!canReact || busy}
        onClick={() => react(r)}
        data-testid={`oriso-reaction-${r.name}`}
      >
        {r.emoji}
      </button>
    );
  };
  const pointerOffered = pointing !== null && onPointingChange !== null;
  const pointerState = pointing
    ? t("oriso.pointer_on")
    : pointerFull
      ? t("oriso.pointer_full")
      : t("oriso.pointer_off");
  return (
    // A popover of toggles and one-shot buttons, as the call menu: the
    // reactions may not sit in role="menu" beside toggles.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={ref}
      id={id}
      className={classNames(styles.menu, styles.interactions)}
      // A non-modal dialog, as the hand's aria-haspopup announces.
      role="dialog"
      aria-label={t("oriso.interactions_label")}
      data-more={more ? "true" : undefined}
      data-testid="oriso-interactions"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose(true);
      }}
      onTouchEnd={onTouchEnd}
    >
      {error !== null && (
        <p className={styles.reactionError} role="alert">
          {error}
        </p>
      )}
      <div className={styles.strip}>
        <button
          type="button"
          className={styles.toggle}
          data-state={raised ? "raised" : "off"}
          aria-pressed={raised}
          aria-keyshortcuts="H"
          aria-label={label}
          title={`${label} (H)`}
          onClick={pick(onToggleHand)}
          data-testid="oriso-interactions-hand"
        >
          <RaisedHandSolidIcon aria-hidden width={22} height={22} />
        </button>
        {pointerOffered && (
          <>
            <button
              type="button"
              className={styles.toggle}
              data-state={pointing ? "live" : "off"}
              aria-pressed={pointing}
              aria-label={t("oriso.pointer_label")}
              aria-describedby={`${id}-pointer-state`}
              title={`${t("oriso.pointer_label")} · ${pointerState}`}
              disabled={pointerFull && !pointing}
              // Picking closes the strip: the next thing is to point.
              onClick={pick(() => onPointingChange(!pointing))}
              data-testid="oriso-pointer-toggle"
            >
              <PointerIcon />
            </button>
            <span id={`${id}-pointer-state`} hidden>
              {pointerState}
            </span>
          </>
        )}
        {onReact !== null && (
          <>
            <span className={styles.reactionSeparator} aria-hidden="true" />
            {ReactionSet.slice(0, ReactionsRowSize).map(reactionButton)}
            <button
              type="button"
              className={styles.reactionMore}
              aria-expanded={more}
              aria-controls={`${id}-more`}
              aria-label={more ? t("action.show_less") : t("action.show_more")}
              title={more ? t("action.show_less") : t("action.show_more")}
              onClick={() => setMore((m) => !m)}
              data-testid="oriso-reactions-more"
            >
              {more ? (
                <ChevronUpIcon aria-hidden width={20} height={20} />
              ) : (
                <ChevronDownIcon aria-hidden width={20} height={20} />
              )}
            </button>
          </>
        )}
      </div>
      {onReact !== null && more && (
        <div id={`${id}-more`} className={styles.moreReactions}>
          {ReactionSet.slice(ReactionsRowSize).map(
            (r, i): ReactNode => reactionButton(r, i + ReactionsRowSize),
          )}
        </div>
      )}
      {/* Why the pointer waits: a greyed icon alone says nothing on a
          phone, where there is no tooltip. */}
      {pointerOffered && pointerFull && !pointing && (
        <p className={styles.stripNote}>{pointerState}</p>
      )}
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
