/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * Whether the last thing the person did was a tap or a click, rather than a
 * key (#209).
 *
 * A menu that opens moves focus into itself, so a screen reader and a
 * keyboard start inside it. Browsers decide on their own whether that
 * programmatic focus shows a ring, and iOS Safari draws one after a tap:
 * a hard rectangle around the menu's title, which looked like a rendering
 * error. The menu asks this before it focuses, and keeps the ring quiet
 * when a finger or a mouse opened it. A keyboard still gets its ring.
 */

let lastWasPointer = false;
const watched = new WeakSet<Document>();

/** Starts listening on a document, once. Capture, so nothing can hide it. */
export function trackInputModality(doc: Document = document): void {
  if (watched.has(doc)) return;
  watched.add(doc);
  doc.addEventListener(
    "pointerdown",
    () => {
      lastWasPointer = true;
    },
    true,
  );
  doc.addEventListener(
    "keydown",
    () => {
      lastWasPointer = false;
    },
    true,
  );
}

/** The attribute that keeps a programmatic focus ring quiet; see the CSS. */
export const QUIET_FOCUS = "data-focus-quiet";

/**
 * Focuses an element the way a menu opening should: with its ring when a
 * keyboard opened the menu, without it after a tap. The quiet mark goes
 * with the focus, so the next focus — by Tab — shows its ring as usual.
 */
export function focusOnOpen(element: HTMLElement): void {
  if (lastWasPointer) {
    element.setAttribute(QUIET_FOCUS, "");
    element.addEventListener(
      "blur",
      () => element.removeAttribute(QUIET_FOCUS),
      { once: true },
    );
  } else {
    element.removeAttribute(QUIET_FOCUS);
  }
  element.focus();
}
