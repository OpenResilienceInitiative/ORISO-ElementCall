/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * How much of this frame the person can actually see (#208).
 *
 * On a phone ORISO-Frontend puts the call in an iframe of `100vh`. On iOS
 * Safari that is the LARGE viewport — the height with the browser's bars
 * collapsed — while the page under it never scrolls, so the bars never
 * collapse. The bottom ~100px of the frame stay under Safari's bottom bar,
 * and that is exactly where the call keeps mute and hang-up. Inside the frame
 * nothing is wrong: `100%`, `100dvh` and `innerHeight` all report the frame,
 * not the part of it on screen.
 *
 * The host serves the call from its own origin, so the frame can ask the
 * host's visual viewport how much of it is visible and shrink the call to
 * that. Cross-origin (or not framed at all) there is nothing to ask and
 * nothing changes.
 */

/** Below this the frame is a sliver (scrolled away, a minimised dock), not a call. */
const MIN_VISIBLE = 200;

/** The CSS custom property the call's root is clamped to. */
export const VISIBLE_HEIGHT_PROPERTY = "--oriso-visible-h";

interface Span {
  top: number;
  bottom: number;
}

interface VisualViewportLike {
  offsetTop: number;
  height: number;
}

/**
 * The visible height of a frame whose top is on screen and whose bottom runs
 * past the host's visual viewport, or null when the whole frame is visible
 * (or when it is not a call cut at the bottom, e.g. scrolled off the top).
 */
export function visibleFrameHeight(
  frame: Span,
  viewport: VisualViewportLike,
): number | null {
  const viewTop = viewport.offsetTop;
  const viewBottom = viewport.offsetTop + viewport.height;
  // Only a frame cut at the bottom: one scrolled past at the top is a page
  // the person is scrolling, and shrinking the call would fight them.
  if (frame.top < viewTop - 1) return null;
  if (frame.bottom <= viewBottom + 1) return null;
  const visible = Math.floor(viewBottom - frame.top);
  return visible >= MIN_VISIBLE ? visible : null;
}

/**
 * Whether somebody is typing here. The on-screen keyboard shrinks the host's
 * visual viewport too, and iOS pans it to the field: following that would
 * move the field under the person's thumb while they type. The call keeps
 * its height until the field lets go.
 */
function typing(doc: Document): boolean {
  const active = doc.activeElement as HTMLElement | null;
  if (active === null) return false;
  return (
    active.isContentEditable ||
    active.tagName === "TEXTAREA" ||
    (active.tagName === "INPUT" &&
      !["button", "checkbox", "radio", "range", "submit"].includes(
        (active as HTMLInputElement).type,
      ))
  );
}

/** The parts of a host window this needs; null when it cannot be read. */
function hostOf(win: Window): {
  frame: Element;
  host: Window;
} | null {
  try {
    // Null when not framed, and null for a cross-origin parent.
    const frame = win.frameElement;
    if (frame === null || win.parent === win) return null;
    // Touching the parent throws when it is cross-origin after all.
    void win.parent.innerHeight;
    return { frame, host: win.parent };
  } catch {
    return null;
  }
}

/**
 * Keeps `--oriso-visible-h` on the document's root at the frame's visible
 * height while it is cut by the host's viewport, and removes it otherwise.
 * `onChange` hears the same number (null for "all of it"). Returns a stop
 * function; a no-op when the host cannot be read.
 */
export function followVisibleFrame(
  win: Window = window,
  onChange?: (height: number | null) => void,
): () => void {
  const found = hostOf(win);
  if (found === null) return (): void => {};
  const { frame, host } = found;
  const root = win.document.documentElement;
  let last: number | null | undefined;
  let scheduled = 0;

  const measure = (): void => {
    scheduled = 0;
    if (last !== undefined && typing(win.document)) return;
    let height: number | null = null;
    try {
      const rect = frame.getBoundingClientRect();
      const viewport = host.visualViewport ?? {
        offsetTop: 0,
        height: host.innerHeight,
      };
      height = visibleFrameHeight(rect, viewport);
    } catch {
      height = null;
    }
    if (height === last) return;
    last = height;
    if (height === null) root.style.removeProperty(VISIBLE_HEIGHT_PROPERTY);
    else root.style.setProperty(VISIBLE_HEIGHT_PROPERTY, `${height}px`);
    onChange?.(height);
  };
  // Once per frame at most: iOS fires visual viewport events while its bars
  // slide, and every change re-lays the whole stage.
  const schedule = (): void => {
    if (scheduled === 0) scheduled = win.requestAnimationFrame(measure);
  };

  measure();
  const viewport = host.visualViewport;
  viewport?.addEventListener("resize", schedule);
  viewport?.addEventListener("scroll", schedule);
  host.addEventListener("resize", schedule);
  // The host moves the frame without the viewport changing: a panel that
  // grows from half to full screen, a dock, a scroller inside the page. A
  // scroll anywhere in the host (captured) and the frame's own box changing
  // size both measure again.
  host.addEventListener("scroll", schedule, true);
  const Observer = (host as Window & { ResizeObserver?: typeof ResizeObserver })
    .ResizeObserver;
  const boxes = Observer ? new Observer(schedule) : null;
  boxes?.observe(frame);
  if (frame.parentElement) boxes?.observe(frame.parentElement);
  win.addEventListener("resize", schedule);
  win.document.addEventListener("focusout", schedule);
  return (): void => {
    if (scheduled !== 0) win.cancelAnimationFrame(scheduled);
    boxes?.disconnect();
    viewport?.removeEventListener("resize", schedule);
    viewport?.removeEventListener("scroll", schedule);
    host.removeEventListener("resize", schedule);
    host.removeEventListener("scroll", schedule, true);
    win.removeEventListener("resize", schedule);
    win.document.removeEventListener("focusout", schedule);
    root.style.removeProperty(VISIBLE_HEIGHT_PROPERTY);
  };
}
