/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * "Teilnehmende" as a panel: who is in the call, and inviting somebody else
 * from the same place (Frank, 12 Nov, ORISO-Frontend#2233).
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";

import { OrisoToolbar } from "./OrisoToolbar";
import { OrisoParticipantsPanel } from "./OrisoParticipantsPanel";
import { OrisoStageContext } from "./useOrisoIdentities";

const people = [
  { userId: "@cyrus:oriso.org", displayName: "Susanne P." },
  { userId: "@hugo:oriso.org", displayName: "@hugo:oriso.org" },
];

const identities = new Map([
  [
    "@hugo:oriso.org",
    {
      kind: "animal" as const,
      file: "fox.svg",
      bg: "#62937A",
      ink: "#FBF4D3",
      name: "ruhiger Fuchs 432",
      role: "asker" as const,
    },
  ],
]);

const inStage = (ui: React.ReactNode): ReturnType<typeof render> =>
  render(
    <OrisoStageContext
      value={{
        identities,
        counsellors: new Set(["@cyrus:oriso.org"]),
        parentUrl: null,
        enabled: true,
      }}
    >
      {ui}
    </OrisoStageContext>,
  );

describe("the participants panel", () => {
  it("lists everybody by the name the stage shows, never a login name", () => {
    inStage(<OrisoParticipantsPanel participants={people} onClose={vi.fn()} />);
    const rows = screen.getAllByTestId("oriso-participant");
    expect(rows).toHaveLength(2);
    // The host's list makes the counsellor; the record names the asker.
    expect(rows[0]).toHaveTextContent("Susanne P.");
    expect(rows[0]).toHaveTextContent("Counselling");
    expect(rows[1]).toHaveTextContent("ruhiger Fuchs 432");
    expect(rows[1]).toHaveTextContent("anonymous · seeking advice");
    expect(screen.queryByText("@hugo:oriso.org")).toBeNull();
  });

  it("invites nobody: the host's share button has the link (#233)", () => {
    inStage(<OrisoParticipantsPanel participants={people} onClose={vi.fn()} />);
    expect(screen.queryByTestId("oriso-participants-invite")).toBeNull();
    const panel = screen.getByTestId("oriso-participants-panel");
    // Its only button closes it.
    expect(within(panel).getAllByRole("button")).toHaveLength(1);
  });

  it("closes on Escape and with its close button", () => {
    const onClose = vi.fn();
    inStage(<OrisoParticipantsPanel participants={people} onClose={onClose} />);
    const panel = screen.getByTestId("oriso-participants-panel");
    fireEvent.keyDown(panel, { key: "Escape" });
    fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("has no accessibility violations", async () => {
    const { container } = inStage(
      <OrisoParticipantsPanel participants={people} onClose={vi.fn()} />,
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe("the call menu's people entries", () => {
  const bar = (participantCount = 2): ReturnType<typeof render> =>
    inStage(
      <OrisoToolbar
        audioMuted={false}
        onToggleAudio={vi.fn()}
        videoMuted
        onToggleVideo={vi.fn()}
        handRaised={false}
        onToggleHand={vi.fn()}
        onToggleNotes={vi.fn()}
        onHangup={vi.fn()}
        participantCount={participantCount}
        participants={people}
        onToggleScreenShare={vi.fn()}
        sharingScreen={false}
        onOpenSoundSettings={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );
  const entry = (name: string): HTMLElement =>
    screen
      .getByTestId("oriso-call-menu")
      .querySelector<HTMLElement>(`[data-entry="${name}"]`)!;

  it("opens the list from Teilnehmende, in the menu's place", () => {
    bar();
    fireEvent.click(screen.getByTestId("incall_menu"));
    fireEvent.click(entry("participants"));
    expect(screen.queryByTestId("oriso-call-menu")).toBeNull();
    expect(screen.getAllByTestId("oriso-participant")).toHaveLength(2);
  });

  it("counts people as the list does, not their devices (#2233 review)", () => {
    // Two people, one of them on a laptop and a phone: three devices.
    bar(3);
    fireEvent.click(screen.getByTestId("incall_menu"));
    // The menu row's label and its count, then the panel's title and its.
    expect(entry("participants")).toHaveTextContent(/^Participants2$/);
    fireEvent.click(entry("participants"));
    expect(screen.getByRole("dialog")).toHaveTextContent(/^Participants2/);
  });

  it("offers no invite entry: the link is the host's (#233)", () => {
    bar();
    fireEvent.click(screen.getByTestId("incall_menu"));
    const entries = [
      ...screen
        .getByTestId("oriso-call-menu")
        .querySelectorAll<HTMLElement>("[data-entry]"),
    ].map((el) => el.dataset.entry);
    expect(entries[0]).toBe("participants");
    expect(entries).not.toContain("invite");
  });
});
