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
  useEffect,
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
  /** The scrim was tapped: close and give focus back to the trigger. */
  onClose: () => void;
  children: ReactNode;
}

/**
 * The element an event targets, if it is one. Duck-typed: an `instanceof`
 * check fails across realms (an iframe's document, a test's DOM).
 */
function asElement(target: EventTarget | null): Element | null {
  return typeof (target as Element | null)?.closest === "function"
    ? (target as Element)
    : null;
}

/** Whether an event targets a sheet's scrim (see `SheetPortal`). */
export function isSheetScrim(target: EventTarget | null): boolean {
  return asElement(target)?.closest("[data-oriso-sheet-scrim]") != null;
}

/**
 * A phone's call menus come up from the bottom as a glass sheet (Frank,
 * 9 Dec 2026, #250): the panel itself is the sheet (it carries
 * `data-sheet`), this adds the light scrim behind it and mounts both at the
 * call's root. Escape stays the panel's.
 *
 * The scrim closes the sheet on `click`, not on `pointerdown`: removed on
 * `pointerdown`, the tap's `click` would be hit-tested again and land on the
 * call underneath (#253 review). `useMenuPopover` therefore ignores a
 * pointer that goes down on the scrim.
 *
 * Not modal (decided in #253): like the desktop popovers it is a group of
 * buttons that the call keeps running behind, so it has no `aria-modal` and
 * no focus trap. Instead focus never sits behind the scrim while it shows:
 * when focus moves anywhere outside the sheets and the trigger, the sheet
 * closes, as a tap outside does.
 */
export const SheetPortal: FC<Props> = ({ anchorRef, onClose, children }) => {
  // Resolved on the first render: the trigger is mounted by then (it was
  // just tapped), and the panel must exist in the same commit, so opening
  // can move focus into it as every call menu does.
  const [host] = useState(() => sheetHost(anchorRef.current));
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const onFocusIn = (e: FocusEvent): void => {
      const target = asElement(e.target);
      if (!target) return;
      if (
        target.closest('[data-sheet="true"]') ||
        anchorRef.current?.contains(target)
      )
        return;
      closeRef.current();
    };
    document.addEventListener("focusin", onFocusIn);
    return (): void => document.removeEventListener("focusin", onFocusIn);
  }, [anchorRef]);
  return createPortal(
    <>
      <div
        className={styles.scrim}
        aria-hidden="true"
        data-oriso-sheet-scrim=""
        data-testid="oriso-sheet-scrim"
        // The tap ends here: it must not reach the call under the scrim,
        // neither as a click nor as the touch the call counts as a tap on
        // the screen (which would hide or show its controls).
        onTouchStart={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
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
