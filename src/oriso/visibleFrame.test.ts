/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  VISIBLE_HEIGHT_PROPERTY,
  followVisibleFrame,
  visibleFrameHeight,
} from "./visibleFrame";

describe("the part of the call's frame a person can see (#208)", () => {
  it("is the visual viewport's height for an iPhone's 100vh frame", () => {
    // iPhone 15: the frame is the large viewport (852), Safari's bars leave
    // the small one (about 745) — the bar with hang-up was under them.
    expect(
      visibleFrameHeight(
        { top: 0, bottom: 852 },
        { offsetTop: 0, height: 745 },
      ),
    ).toBe(745);
  });

  it("counts from the frame's own top", () => {
    expect(
      visibleFrameHeight(
        { top: 40, bottom: 900 },
        { offsetTop: 0, height: 700.6 },
      ),
    ).toBe(660);
  });

  it("leaves a frame that is visible whole alone", () => {
    expect(
      visibleFrameHeight(
        { top: 0, bottom: 745 },
        { offsetTop: 0, height: 745 },
      ),
    ).toBeNull();
    // The floating call in the upper half (S10).
    expect(
      visibleFrameHeight(
        { top: 0, bottom: 372 },
        { offsetTop: 0, height: 745 },
      ),
    ).toBeNull();
  });

  it("leaves a frame alone whose top was scrolled away", () => {
    expect(
      visibleFrameHeight(
        { top: -120, bottom: 852 },
        { offsetTop: 0, height: 745 },
      ),
    ).toBeNull();
  });

  it("does not shrink the call to a sliver", () => {
    expect(
      visibleFrameHeight(
        { top: 600, bottom: 1400 },
        { offsetTop: 0, height: 745 },
      ),
    ).toBeNull();
  });

  describe("following the host", () => {
    afterEach(() => {
      document.documentElement.style.removeProperty(VISIBLE_HEIGHT_PROPERTY);
      vi.restoreAllMocks();
    });

    it("does nothing when the call is not in a frame", () => {
      const onChange = vi.fn();
      const stop = followVisibleFrame(window, onChange);
      expect(onChange).not.toHaveBeenCalled();
      expect(
        document.documentElement.style.getPropertyValue(
          VISIBLE_HEIGHT_PROPERTY,
        ),
      ).toBe("");
      stop();
    });

    it("clamps the call to the visible part of a same-origin frame", () => {
      const frame = document.createElement("iframe");
      frame.getBoundingClientRect = (): DOMRect =>
        ({ top: 0, bottom: 852 }) as DOMRect;
      const listeners = new Map<string, () => void>();
      const host = {
        innerHeight: 852,
        visualViewport: {
          offsetTop: 0,
          height: 745,
          addEventListener: (type: string, fn: () => void): void => {
            listeners.set(type, fn);
          },
          removeEventListener: vi.fn(),
        },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
      const win = {
        frameElement: frame,
        parent: host,
        document,
        requestAnimationFrame: (fn: () => void): number => {
          fn();
          return 1;
        },
        cancelAnimationFrame: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as Window;
      const onChange = vi.fn();

      const stop = followVisibleFrame(win, onChange);
      expect(onChange).toHaveBeenLastCalledWith(745);
      expect(
        document.documentElement.style.getPropertyValue(
          VISIBLE_HEIGHT_PROPERTY,
        ),
      ).toBe("745px");

      // Safari's bars slide away: the whole frame is visible again.
      host.visualViewport.height = 852;
      listeners.get("resize")!();
      expect(onChange).toHaveBeenLastCalledWith(null);
      expect(
        document.documentElement.style.getPropertyValue(
          VISIBLE_HEIGHT_PROPERTY,
        ),
      ).toBe("");

      // While somebody types the keyboard shrinks the viewport too; the
      // call keeps its height until the field lets go.
      const field = document.createElement("textarea");
      document.body.append(field);
      field.focus();
      host.visualViewport.height = 400;
      listeners.get("resize")!();
      expect(onChange).toHaveBeenLastCalledWith(null);
      field.remove();

      stop();
    });

    it("measures again when the host resizes the frame's box", () => {
      const frame = document.createElement("iframe");
      let bottom = 600;
      frame.getBoundingClientRect = (): DOMRect =>
        ({ top: 100, bottom }) as DOMRect;
      let resized: (() => void) | undefined;
      const observed: Element[] = [];
      const disconnect = vi.fn();
      class FakeResizeObserver {
        public constructor(fn: () => void) {
          resized = fn;
        }
        public observe(el: Element): void {
          observed.push(el);
        }
        public disconnect = disconnect;
      }
      const host = {
        innerHeight: 852,
        visualViewport: {
          offsetTop: 0,
          height: 745,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        },
        ResizeObserver: FakeResizeObserver,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
      const win = {
        frameElement: frame,
        parent: host,
        document,
        requestAnimationFrame: (fn: () => void): number => {
          fn();
          return 1;
        },
        cancelAnimationFrame: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as Window;
      const onChange = vi.fn();

      const stop = followVisibleFrame(win, onChange);
      expect(observed).toContain(frame);
      expect(onChange).toHaveBeenLastCalledWith(null);
      expect(host.addEventListener).toHaveBeenCalledWith(
        "scroll",
        expect.any(Function),
        true,
      );

      // The panel grows to full screen: the viewport stays, the frame's box
      // now runs under Safari's bar.
      bottom = 952;
      resized!();
      expect(onChange).toHaveBeenLastCalledWith(645);

      stop();
      expect(disconnect).toHaveBeenCalled();
    });
  });
});
