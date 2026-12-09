/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type FC,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import "./glass.css";
import styles from "./Sheet.module.css";

/** How far the grip must be pulled down to close the sheet. */
export const SHEET_SWIPE_CLOSE_PX = 64;

/**
 * Where a phone sheet lives: the call's own root, so the host's look and
 * the contrast level reach it and no header or bar with a backdrop filter
 * becomes its containing block (a fixed sheet inside them would be placed
 * relative to them, not to the screen).
 */
function sheetHost(anchor: HTMLElement | null): HTMLElement {
  return (
    anchor?.closest<HTMLElement>("[data-oriso-follow-host]") ??
    anchor?.closest<HTMLElement>('[data-oriso="true"]') ??
    document.body
  );
}

interface Props {
  /** Anything inside the call; decides where the sheet is mounted. */
  anchorRef: RefObject<HTMLElement | null>;
  /** The grip was pulled down: close, as a tap outside does. */
  onClose: () => void;
  children: ReactNode;
}

/**
 * A phone's call menus come up from the bottom as a glass sheet (Frank,
 * 9 Dec 2026, #250): the panel itself is the sheet (it carries
 * `data-sheet`), this adds the light scrim behind it and mounts both at the
 * call's root. Tapping the scrim is a tap outside, which `useMenuPopover`
 * already turns into closing; Escape stays the panel's.
 */
export const SheetPortal: FC<Props> = ({ anchorRef, onClose, children }) => {
  // Resolved on the first render: the trigger is mounted by then (it was
  // just tapped), and the panel must exist in the same commit, so opening
  // can move focus into it as every call menu does.
  const [host] = useState(() => sheetHost(anchorRef.current));
  return createPortal(
    <>
      <div
        className={styles.scrim}
        aria-hidden="true"
        data-testid="oriso-sheet-scrim"
        // A tap on the scrim must not reach the call under it.
        onClick={onClose}
      />
      {children}
    </>,
    host,
  );
};

/**
 * The grip at the top of a sheet: says it can be pulled away, and pulling
 * it down by `SHEET_SWIPE_CLOSE_PX` closes it. Decorative for assistive
 * tech, which closes with Escape or the sheet's own entries.
 */
export const SheetGrip: FC<{ onClose: () => void }> = ({ onClose }) => {
  const start = useRef<number | null>(null);
  const down = (e: ReactPointerEvent<HTMLSpanElement>): void => {
    start.current = e.clientY;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLSpanElement>): void => {
    if (start.current === null) return;
    if (e.clientY - start.current >= SHEET_SWIPE_CLOSE_PX) {
      start.current = null;
      onClose();
    }
  };
  const up = (): void => {
    start.current = null;
  };
  return (
    <span
      className={styles.grip}
      aria-hidden="true"
      data-testid="oriso-sheet-grip"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    />
  );
};

export { styles as sheetStyles };
