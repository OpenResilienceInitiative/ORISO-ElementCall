/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type ComponentProps } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";

import { LONG_PRESS_MS, OrisoMobileMenu, OrisoToolbar } from "./OrisoToolbar";
import { ReactionSet, ReactionsRowSize } from "../reactions";

const props = (
  overrides: Partial<ComponentProps<typeof OrisoToolbar>> = {},
): ComponentProps<typeof OrisoToolbar> => ({
  audioMuted: false,
  onToggleAudio: vi.fn(),
  videoMuted: true,
  onToggleVideo: vi.fn(),
  handRaised: false,
  onToggleHand: vi.fn(),
  onToggleNotes: vi.fn(),
  onHangup: vi.fn(),
  participantCount: 2,
  backgroundLabel: "Fluss von oben",
  onOpenBackground: vi.fn(),
  onToggleScreenShare: vi.fn(),
  sharingScreen: false,
  onOpenSoundSettings: vi.fn(),
  onOpenSettings: vi.fn(),
  ...overrides,
});

const barButtons = (): string[] =>
  within(screen.getByRole("toolbar"))
    .getAllByRole("button")
    .map((button) => button.dataset.testid ?? "");

describe("the ORISO control bar", () => {
  // Upstream element-hq/element-call#4013: while the mute handler runs, a
  // second click must not reach it.
  it("announces busy microphone and camera buttons but keeps them usable", () => {
    const onToggleAudio = vi.fn();
    const onToggleVideo = vi.fn();
    render(
      <OrisoToolbar
        {...props({
          onToggleAudio,
          audioBusy: true,
          onToggleVideo,
          videoBusy: true,
        })}
      />,
    );
    const mic = screen.getByTestId("incall_mute");
    const camera = screen.getByTestId("incall_videomute");
    for (const button of [mic, camera]) {
      // Enabled, so a keyboard user keeps focus; a second click is queued by
      // MuteStates and undoes the first.
      expect(button).toBeEnabled();
      expect(button).toHaveAttribute("aria-busy", "true");
    }
    fireEvent.click(mic);
    fireEvent.click(camera);
    expect(onToggleAudio).toHaveBeenCalledOnce();
    expect(onToggleVideo).toHaveBeenCalledOnce();
  });

  it("does not mark idle microphone and camera buttons busy", () => {
    render(<OrisoToolbar {...props()} />);
    for (const id of ["incall_mute", "incall_videomute"]) {
      expect(screen.getByTestId(id)).toBeEnabled();
      expect(screen.getByTestId(id)).not.toHaveAttribute("aria-busy");
    }
  });

  it("holds microphone, camera, hand, notes and ⋮, in that order", () => {
    render(<OrisoToolbar {...props()} />);
    expect(barButtons()).toEqual([
      "incall_mute",
      "incall_videomute",
      "incall_raise_hand",
      "incall_notes",
      "incall_menu",
    ]);
  });

  it("keeps the hang-up out of the bar, as its own round button", () => {
    const onHangup = vi.fn();
    render(<OrisoToolbar {...props({ onHangup })} />);
    const hangup = screen.getByTestId("incall_leave");
    expect(screen.getByRole("toolbar").contains(hangup)).toBe(false);
    fireEvent.click(hangup);
    expect(onHangup).toHaveBeenCalledOnce();
  });

  /*
   * S3, design 2b: an audio call shows only what an audio call can use —
   * no camera at all, not a crossed-out one — and the hang-up is wide and
   * spelled out.
   */
  it("holds only the audio controls in an audio call", () => {
    render(<OrisoToolbar {...props({ showVideo: false })} />);
    expect(barButtons()).toEqual([
      "incall_mute",
      "incall_raise_hand",
      "incall_notes",
      "incall_menu",
    ]);
  });

  it("names the hang-up for a screen reader", () => {
    render(<OrisoToolbar {...props()} />);
    const hangup = screen.getByTestId("incall_leave");
    expect(hangup).toHaveTextContent("Hang up");
    expect(hangup).toHaveAccessibleName("Hang up");
  });

  /* S4, design 5a: the video call shares the screen from the bar itself. */
  it("puts screen sharing in the bar of a video call", () => {
    const onToggleScreenShare = vi.fn();
    render(
      <OrisoToolbar
        {...props({ screenShareInBar: true, onToggleScreenShare })}
      />,
    );
    expect(barButtons()).toEqual([
      "incall_mute",
      "incall_videomute",
      "incall_raise_hand",
      "incall_screenshare",
      "incall_notes",
      "incall_menu",
    ]);
    const share = screen.getByTestId("incall_screenshare");
    expect(share).toHaveAccessibleName("Share screen");
    fireEvent.click(share);
    expect(onToggleScreenShare).toHaveBeenCalledOnce();
  });

  it("leaves screen sharing out of the bar where it is not available", () => {
    render(
      <OrisoToolbar
        {...props({ screenShareInBar: true, onToggleScreenShare: null })}
      />,
    );
    expect(barButtons()).not.toContain("incall_screenshare");
  });

  it("leaves out what the call cannot do", () => {
    render(
      <OrisoToolbar {...props({ onToggleHand: null, onToggleNotes: null })} />,
    );
    expect(barButtons()).toEqual([
      "incall_mute",
      "incall_videomute",
      "incall_menu",
    ]);
  });

  it("says which devices are on, and toggles them", () => {
    const onToggleAudio = vi.fn();
    const onToggleVideo = vi.fn();
    render(<OrisoToolbar {...props({ onToggleAudio, onToggleVideo })} />);
    const mic = screen.getByTestId("incall_mute");
    const camera = screen.getByTestId("incall_videomute");
    expect(mic.dataset.state).toBe("live");
    expect(camera.dataset.state).toBe("off");
    fireEvent.click(mic);
    fireEvent.click(camera);
    expect(onToggleAudio).toHaveBeenCalledOnce();
    expect(onToggleVideo).toHaveBeenCalledOnce();
  });

  it("disables a device the call cannot toggle", () => {
    render(<OrisoToolbar {...props({ onToggleAudio: null })} />);
    expect(screen.getByTestId("incall_mute")).toHaveProperty("disabled", true);
  });

  it("shows a raised hand as pressed", () => {
    render(<OrisoToolbar {...props({ handRaised: true })} />);
    const hand = screen.getByTestId("incall_raise_hand");
    expect(hand.getAttribute("aria-pressed")).toBe("true");
    expect(hand.dataset.state).toBe("raised");
  });

  it("opens and folds the call note, and shows when it is open", () => {
    const onToggleNotes = vi.fn();
    const { rerender } = render(<OrisoToolbar {...props({ onToggleNotes })} />);
    const notes = screen.getByTestId("incall_notes");
    fireEvent.click(notes);
    expect(onToggleNotes).toHaveBeenCalledOnce();
    expect(notes.getAttribute("aria-pressed")).toBe("false");
    rerender(<OrisoToolbar {...props({ onToggleNotes, notesOpen: true })} />);
    expect(notes.getAttribute("aria-pressed")).toBe("true");
    expect(notes.dataset.state).toBe("open");
  });

  it("has no accessibility violations, open or closed", async () => {
    const { container } = render(<OrisoToolbar {...props()} />);
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(screen.getByTestId("incall_menu"));
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("the call menu behind ⋮", () => {
  const open = (overrides = {}): ReturnType<typeof props> => {
    const p = props(overrides);
    render(<OrisoToolbar {...p} />);
    fireEvent.click(screen.getByTestId("incall_menu"));
    return p;
  };

  it("lists the design's entries, in the design's order", () => {
    open();
    const menu = screen.getByTestId("oriso-call-menu");
    const entries = [...menu.querySelectorAll("[data-entry]")].map(
      (el) => (el as HTMLElement).dataset.entry,
    );
    expect(entries).toEqual([
      "participants",
      "share_screen",
      "background",
      "notes",
      "sound",
      "settings",
      "leave",
    ]);
    expect(
      menu.querySelector('[data-entry="participants"]')?.textContent,
    ).toContain("2");
  });

  it("is rendered inside the toolbar, so it shares the toolbar's z-index", () => {
    open();
    expect(
      screen
        .getByTestId("oriso-toolbar")
        .contains(screen.getByTestId("oriso-call-menu")),
    ).toBe(true);
  });

  it("reports itself as open on its trigger", () => {
    open();
    const trigger = screen.getByTestId("incall_menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("aria-controls")).toBe(
      screen.getByTestId("oriso-call-menu").id,
    );
  });

  // S5: the rail moved into the call header; the menu no longer holds it.
  it("no longer holds the view rail", () => {
    open();
    expect(screen.queryByTestId("view-switcher")).toBeNull();
  });

  // Moved into the settings (Frank, 12 Nov, #2233).
  it("no longer holds Namen & Symbole", () => {
    open();
    expect(
      screen
        .getByTestId("oriso-call-menu")
        .querySelector('[data-entry="names"]'),
    ).toBeNull();
  });

  it("opens the background from the menu, naming the motif that is on", () => {
    const p = open();
    const entry = screen
      .getByTestId("oriso-call-menu")
      .querySelector('[data-entry="background"]')!;
    expect(entry.textContent).toContain("Fluss von oben");
    fireEvent.click(entry);
    expect(p.onOpenBackground).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("oriso-call-menu")).toBeNull();
  });

  it("leaves Hintergrund out where there is no atmosphere", () => {
    open({ onOpenBackground: null });
    expect(
      screen
        .getByTestId("oriso-call-menu")
        .querySelector('[data-entry="background"]'),
    ).toBeNull();
  });

  it("opens the sound settings and the settings, and closes behind them", () => {
    const p = open();
    fireEvent.click(screen.getByText("Sound & devices"));
    expect(p.onOpenSoundSettings).toHaveBeenCalledOnce();
    expect(screen.queryByTestId("oriso-call-menu")).toBeNull();

    fireEvent.click(screen.getByTestId("incall_menu"));
    fireEvent.click(screen.getByText("Settings"));
    expect(p.onOpenSettings).toHaveBeenCalledOnce();
  });

  it("keeps a touch on the menu from reaching the call, as the bar does", () => {
    // Codex on #107: in flat mode a tap bubbling up to InCallView calls
    // vm.tapScreen() and hides the footer, the open menu with it.
    const onTouchEnd = vi.fn();
    open({ onTouchEnd });
    const menu = screen.getByTestId("oriso-call-menu");
    fireEvent.touchEnd(menu.querySelector('[data-entry="settings"]')!);
    fireEvent.touchEnd(menu);
    expect(onTouchEnd).toHaveBeenCalledTimes(2);
  });

  it("leaves out the settings where there is no dialog to open", () => {
    // Codex on #107: a call 600px high or less runs in flat mode, where
    // InCallView renders no SettingsModal, so the entries would open nothing.
    open({ onOpenSoundSettings: null, onOpenSettings: null });
    const menu = screen.getByTestId("oriso-call-menu");
    expect(menu.querySelector('[data-entry="sound"]')).toBeNull();
    expect(menu.querySelector('[data-entry="settings"]')).toBeNull();
  });

  it("leaves out screen sharing where there is none", () => {
    open({ onToggleScreenShare: null });
    expect(
      screen
        .getByTestId("oriso-call-menu")
        .querySelector('[data-entry="share_screen"]'),
    ).toBeNull();
  });

  it("closes on Escape and gives focus back to ⋮", () => {
    open();
    fireEvent.keyDown(screen.getByTestId("oriso-call-menu"), {
      key: "Escape",
    });
    expect(screen.queryByTestId("oriso-call-menu")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("incall_menu"));
  });

  it("closes on a click anywhere else", () => {
    open();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId("oriso-call-menu")).toBeNull();
  });
});

describe("knocking in the call (#108)", () => {
  it("shows no waiting count and no switch when the host sends nothing", () => {
    render(<OrisoToolbar {...props()} />);
    expect(screen.queryByTestId("oriso-waiting-badge")).toBeNull();
    fireEvent.click(screen.getByTestId("incall_menu"));
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("counts the people waiting on the ⋮ and in the participants row", () => {
    render(<OrisoToolbar {...props({ waitingCount: 2 })} />);
    expect(screen.getByTestId("oriso-waiting-badge").textContent).toBe("2");
    expect(screen.getByTestId("incall_menu").getAttribute("aria-label")).toBe(
      "Call menu, 2 waiting",
    );
    fireEvent.click(screen.getByTestId("incall_menu"));
    const row = screen
      .getByTestId("oriso-call-menu")
      .querySelector('[data-entry="participants"]');
    expect(row?.textContent).toContain("2 waiting");
  });

  it("keeps Anklopfen out of the menu: it lives on the guest button (#170)", () => {
    render(<OrisoToolbar {...props({ waitingCount: 1 })} />);
    fireEvent.click(screen.getByTestId("incall_menu"));
    expect(screen.queryByRole("switch", { name: "Knock first" })).toBeNull();
    expect(
      screen
        .getByTestId("oriso-call-menu")
        .querySelector('[data-entry="knock"]'),
    ).toBeNull();
  });

  it("has no accessibility violations with the badge", async () => {
    const { container } = render(
      <OrisoToolbar {...props({ waitingCount: 1 })} />,
    );
    fireEvent.click(screen.getByTestId("incall_menu"));
    expect(await axe(container)).toHaveNoViolations();
  });
});

/** Opens "Interagieren im Call" the way a mouse does: a right click. */
const openInteractions = (): HTMLElement => {
  fireEvent.contextMenu(screen.getByTestId("incall_raise_hand"));
  return screen.getByTestId("oriso-interactions");
};

/*
 * #234 (Frank, 8 Dec 2026): the hand is "Interagieren im Call". A tap raises
 * it as before; press and hold (or a right click) opens upstream's reactions
 * and the laser pointer, which left the ⋮.
 */
describe("Interagieren im Call, behind the hand (#234)", () => {
  const react = (): ReturnType<typeof vi.fn> =>
    vi.fn(async () => Promise.resolve());

  it("raises the hand on a tap, as before", () => {
    const onToggleHand = vi.fn();
    render(<OrisoToolbar {...props({ onToggleHand, onReact: react() })} />);
    fireEvent.click(screen.getByTestId("incall_raise_hand"));
    expect(onToggleHand).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("oriso-interactions")).toBeNull();
  });

  it("opens on press and hold, and the press does not also raise the hand", () => {
    vi.useFakeTimers();
    try {
      const onToggleHand = vi.fn();
      render(<OrisoToolbar {...props({ onToggleHand, onReact: react() })} />);
      const hand = screen.getByTestId("incall_raise_hand");
      // jsdom has no PointerEvent; a MouseEvent of that type carries the button.
      fireEvent(
        hand,
        new MouseEvent("pointerdown", { bubbles: true, button: 0 }),
      );
      act(() => {
        vi.advanceTimersByTime(LONG_PRESS_MS);
      });
      fireEvent.pointerUp(hand);
      fireEvent.click(hand, { detail: 1 });
      expect(screen.getByTestId("oriso-interactions")).toBeTruthy();
      expect(onToggleHand).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens from the keyboard with ↑, a dialog as the hand announces", () => {
    render(<OrisoToolbar {...props({ onReact: react() })} />);
    const hand = screen.getByTestId("incall_raise_hand");
    expect(hand.getAttribute("aria-haspopup")).toBe("dialog");
    // The hand's state is "pressed" (raised); it carries no second state.
    expect(hand.hasAttribute("aria-expanded")).toBe(false);
    fireEvent.keyDown(hand, { key: "ArrowUp" });
    const panel = screen.getByRole("dialog", { name: "Interact in the call" });
    expect(hand.getAttribute("aria-controls")).toBe(panel.id);
  });

  it("holds upstream's reactions: a row with shortcuts, the rest behind more", () => {
    render(<OrisoToolbar {...props({ onReact: react() })} />);
    const panel = openInteractions();
    const row = within(panel).getAllByRole("button", {
      name: (n) => ReactionSet.some((r) => r.name === n),
    });
    expect(row).toHaveLength(ReactionsRowSize);
    expect(row[0].getAttribute("aria-keyshortcuts")).toBe("1");
    fireEvent.click(within(panel).getByTestId("oriso-reactions-more"));
    // Upstream's bell (element-hq/element-call#4274) is among them.
    expect(within(panel).getByTestId("oriso-reaction-bell").textContent).toBe(
      "🛎️",
    );
  });

  it("sends a reaction and closes; keeps an error in view", async () => {
    const onReact = react();
    render(<OrisoToolbar {...props({ onReact })} />);
    fireEvent.click(
      within(openInteractions()).getByTestId(
        `oriso-reaction-${ReactionSet[0].name}`,
      ),
    );
    expect(onReact).toHaveBeenCalledWith(ReactionSet[0]);
    await act(async () => Promise.resolve());
    expect(screen.queryByTestId("oriso-interactions")).toBeNull();

    onReact.mockRejectedValueOnce(new Error("Not sent"));
    fireEvent.click(
      within(openInteractions()).getByTestId(
        `oriso-reaction-${ReactionSet[1].name}`,
      ),
    );
    await act(async () => Promise.resolve());
    // Our words, not the error's (#240 review).
    expect(screen.getByRole("alert").textContent).toBe(
      "The reaction could not be sent. Please try again.",
    );
  });

  it("gives focus back to the hand however it closes (#240 review)", async () => {
    const onReact = react();
    render(
      <OrisoToolbar
        {...props({ onReact, pointing: false, onPointingChange: vi.fn() })}
      />,
    );
    const hand = screen.getByTestId("incall_raise_hand");
    // A reaction sent.
    fireEvent.click(
      within(openInteractions()).getByTestId(
        `oriso-reaction-${ReactionSet[0].name}`,
      ),
    );
    await act(async () => Promise.resolve());
    expect(document.activeElement).toBe(hand);
    // The hand raised from the strip.
    fireEvent.click(
      within(openInteractions()).getByTestId("oriso-interactions-hand"),
    );
    expect(document.activeElement).toBe(hand);
    // The pointer switched on.
    fireEvent.click(
      within(openInteractions()).getByTestId("oriso-pointer-toggle"),
    );
    expect(document.activeElement).toBe(hand);
  });

  it("allows one reaction at a time", () => {
    render(<OrisoToolbar {...props({ onReact: react(), canReact: false })} />);
    const first = within(openInteractions()).getByTestId(
      `oriso-reaction-${ReactionSet[0].name}`,
    );
    expect((first as HTMLButtonElement).disabled).toBe(true);
  });

  it("has no laser pointer while nobody else shares a screen", () => {
    render(<OrisoToolbar {...props({ onReact: react() })} />);
    expect(
      within(openInteractions()).queryByTestId("oriso-pointer-toggle"),
    ).toBeNull();
  });

  it("turns pointing on, says what it does, and closes", () => {
    const onPointingChange = vi.fn();
    render(<OrisoToolbar {...props({ pointing: false, onPointingChange })} />);
    // An icon toggle beside the hand, not a switch row (Frank, 9 Dec 2026).
    const pointer = within(openInteractions()).getByRole("button", {
      name: "Laser pointer",
    });
    expect(pointer.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(pointer);
    expect(onPointingChange).toHaveBeenCalledWith(true);
    // Closed: the next thing the person does is point at the screen.
    expect(screen.queryByTestId("oriso-interactions")).toBeNull();
  });

  it("says that nothing can be clicked, and marks the hand, while it is on", () => {
    render(
      <OrisoToolbar
        {...props({ pointing: true, onPointingChange: vi.fn() })}
      />,
    );
    expect(screen.getByTestId("oriso-pointer-on")).toBeTruthy();
    expect(openInteractions().textContent).toContain("Nothing can be clicked.");
  });

  it("waits, greyed out, while three others point", () => {
    render(
      <OrisoToolbar
        {...props({
          pointing: false,
          onPointingChange: vi.fn(),
          pointerFull: true,
        })}
      />,
    );
    const panel = openInteractions();
    const pointer = within(panel).getByRole("button", {
      name: "Laser pointer",
    }) as HTMLButtonElement;
    expect(pointer.disabled).toBe(true);
    expect(panel.textContent).toContain("3 people are pointing already.");
  });

  it("no longer puts the laser pointer in the ⋮", () => {
    render(
      <OrisoToolbar
        {...props({ pointing: false, onPointingChange: vi.fn() })}
      />,
    );
    fireEvent.click(screen.getByTestId("incall_menu"));
    expect(
      within(screen.getByTestId("oriso-call-menu")).queryByTestId(
        "oriso-pointer-toggle",
      ),
    ).toBeNull();
  });

  it("closes on Escape and gives focus back to the hand", () => {
    render(<OrisoToolbar {...props({ onReact: react() })} />);
    fireEvent.keyDown(openInteractions(), { key: "Escape" });
    expect(screen.queryByTestId("oriso-interactions")).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByTestId("incall_raise_hand"),
    );
  });

  it("is one strip: the hand and the pointer first, then the reactions", () => {
    render(
      <OrisoToolbar
        {...props({
          onReact: react(),
          pointing: false,
          onPointingChange: vi.fn(),
        })}
      />,
    );
    const ids = within(openInteractions())
      .getAllByRole("button")
      .map((b) => b.dataset.testid);
    expect(ids.slice(0, 3)).toEqual([
      "oriso-interactions-hand",
      "oriso-pointer-toggle",
      `oriso-reaction-${ReactionSet[0].name}`,
    ]);
    expect(ids.at(-1)).toBe("oriso-reactions-more");
  });

  it("has no accessibility violations, open", async () => {
    const { container } = render(
      <OrisoToolbar
        {...props({
          onReact: react(),
          pointing: false,
          onPointingChange: vi.fn(),
        })}
      />,
    );
    openInteractions();
    expect(await axe(container)).toHaveNoViolations();
  });
});

/*
 * S9, designs 5b/5d: the phone's bar holds four or five buttons — the
 * microphone, the camera only in a video call, the hand, the notes and the
 * hang-up at its end. The ⋮ lives in the header there.
 */
describe("the phone's control bar (S9)", () => {
  it("holds microphone, camera, hand, notes and the hang-up in a video call", () => {
    render(
      <OrisoToolbar {...props({ compact: true, screenShareInBar: true })} />,
    );
    expect(barButtons()).toEqual([
      "incall_mute",
      "incall_videomute",
      "incall_raise_hand",
      "incall_notes",
      "incall_leave",
    ]);
  });

  it("holds four in an audio call: no camera, no ⋮", () => {
    render(<OrisoToolbar {...props({ compact: true, showVideo: false })} />);
    expect(barButtons()).toEqual([
      "incall_mute",
      "incall_raise_hand",
      "incall_notes",
      "incall_leave",
    ]);
  });

  it("keeps the hang-up's word as its name", () => {
    render(<OrisoToolbar {...props({ compact: true })} />);
    expect(screen.getByTestId("incall_leave")).toHaveAccessibleName(/hang up/i);
  });
});

describe("the call menu in a phone's header (S9)", () => {
  const menuProps = (
    overrides: Partial<ComponentProps<typeof OrisoMobileMenu>> = {},
  ): ComponentProps<typeof OrisoMobileMenu> => {
    const {
      audioMuted: _a,
      onToggleAudio: _b,
      videoMuted: _c,
      onToggleVideo: _d,
      handRaised: _e,
      onToggleHand: _f,
      ...menu
    } = props();
    return { ...menu, ...overrides };
  };

  it.each(["header", "bar"] as const)(
    "retains and focuses the full room title in the %s menu",
    (placement) => {
      const roomTitle = "Einzelgespräch · Beratung zur sozialen Unterstützung";
      const mobile = placement === "header";
      render(
        mobile ? (
          <OrisoMobileMenu {...menuProps({ roomTitle })} />
        ) : (
          <OrisoToolbar {...props({ roomTitle })} />
        ),
      );
      const trigger = screen.getByTestId(
        mobile ? "oriso-mobile-menu" : "incall_menu",
      );
      fireEvent.click(trigger);
      const menu = screen.getByTestId("oriso-call-menu");
      const title = within(menu).getByText(roomTitle);
      expect(title).toHaveFocus();
      expect(within(menu).getAllByRole("button").length).toBeGreaterThan(0);

      fireEvent.keyDown(title, { key: "Escape" });
      expect(trigger).toHaveFocus();
      expect(screen.queryByTestId("oriso-call-menu")).toBeNull();
    },
  );

  it("holds the view rail and the usual entries", () => {
    const onChange = vi.fn();
    render(
      <OrisoMobileMenu
        {...menuProps({
          views: {
            offer: ["kreis", "hain", "felder", "kacheln", "spotlight"],
            active: "kreis",
            onChange,
          },
        })}
      />,
    );
    fireEvent.click(screen.getByTestId("oriso-mobile-menu"));
    const menu = screen.getByTestId("oriso-call-menu");
    expect(menu.dataset.placement).toBe("header");
    const rail = within(menu).getByTestId("view-switcher");
    fireEvent.click(within(rail).getAllByRole("radio")[1]);
    expect(onChange).toHaveBeenCalledWith("hain");
    expect(menu.querySelector('[data-entry="leave"]')).not.toBeNull();
  });

  it("stays on a narrow phone's screen beside the host's buttons (#145 review)", () => {
    // jsdom lays nothing out: a 320px phone, the ⋮ ending 112px in from the
    // right edge, a 288px panel. Hung from the ⋮ it would start at -80px.
    const width = window.innerWidth;
    window.innerWidth = 320;
    try {
      render(<OrisoMobileMenu {...menuProps()} />);
      const trigger = screen.getByTestId("oriso-mobile-menu");
      fireEvent.click(trigger);
      const menu = screen.getByTestId("oriso-call-menu");
      let triggerRight = 208;
      trigger.getBoundingClientRect = (): DOMRect =>
        ({ right: triggerRight, bottom: 60 }) as DOMRect;
      fireEvent(window, new Event("resize"));
      // The panel ends 16px from the same edge while the header holds the trigger.
      expect(menu.style.getPropertyValue("--oriso-menu-inline-offset")).toBe(
        "-96px",
      );
      expect(menu.style.getPropertyValue("--oriso-menu-anchor-bottom")).toBe(
        "60px",
      );
      triggerRight = 390 - 112;
      window.innerWidth = 390;
      fireEvent(window, new Event("resize"));
      expect(menu.style.getPropertyValue("--oriso-menu-inline-offset")).toBe(
        "-96px",
      );
    } finally {
      window.innerWidth = width;
    }
  });

  it("slides Teilnehmende back on screen as it does the menu (#2233 review)", () => {
    // The same phone as above: the panel hangs from the same ⋮ with the
    // same width, so it would start at -80px just the same.
    const width = window.innerWidth;
    window.innerWidth = 320;
    try {
      render(
        <OrisoMobileMenu
          {...menuProps({
            participants: [{ userId: "@a:oriso.org", displayName: "Anna" }],
          })}
        />,
      );
      const trigger = screen.getByTestId("oriso-mobile-menu");
      fireEvent.click(trigger);
      fireEvent.click(
        screen
          .getByTestId("oriso-call-menu")
          .querySelector<HTMLElement>('[data-entry="participants"]')!,
      );
      const panel = screen.getByTestId("oriso-participants-panel");
      expect(panel.dataset.placement).toBe("header");
      let triggerRight = 208;
      trigger.getBoundingClientRect = (): DOMRect =>
        ({ right: triggerRight, bottom: 60 }) as DOMRect;
      fireEvent(window, new Event("resize"));
      // The panel ends 16px from the same edge while the header holds the trigger.
      expect(panel.style.getPropertyValue("--oriso-menu-inline-offset")).toBe(
        "-96px",
      );
      expect(panel.style.getPropertyValue("--oriso-menu-anchor-bottom")).toBe(
        "60px",
      );
      triggerRight = 390 - 112;
      window.innerWidth = 390;
      fireEvent(window, new Event("resize"));
      expect(panel.style.getPropertyValue("--oriso-menu-inline-offset")).toBe(
        "-96px",
      );
    } finally {
      window.innerWidth = width;
    }
  });

  it("sends Schweben while full screen and Vollbild while floating", () => {
    const onToggleWindow = vi.fn();
    const { rerender } = render(
      <OrisoMobileMenu {...menuProps({ onToggleWindow, fullscreen: true })} />,
    );
    fireEvent.click(screen.getByTestId("oriso-mobile-menu"));
    fireEvent.click(screen.getByRole("button", { name: "Float" }));
    expect(onToggleWindow).toHaveBeenCalledOnce();
    rerender(
      <OrisoMobileMenu {...menuProps({ onToggleWindow, fullscreen: false })} />,
    );
    fireEvent.click(screen.getByTestId("oriso-mobile-menu"));
    expect(
      screen.getByRole("button", { name: "Full screen" }),
    ).toBeInTheDocument();
  });

  it("shows who is waiting on the ⋮", () => {
    render(<OrisoMobileMenu {...menuProps({ waitingCount: 2 })} />);
    expect(screen.getByTestId("oriso-waiting-badge")).toHaveTextContent("2");
  });
});
