/*
Copyright 2024 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import { TooltipProvider } from "@vector-im/compound-web";

import { RoomHeaderInfo } from "./Header";

test("RoomHeaderInfo is accessible", async () => {
  const { container } = render(
    <TooltipProvider>
      <RoomHeaderInfo
        id="!a:example.org"
        name="Mission Control"
        avatarUrl=""
        encrypted
        participantCount={11}
      />
    </TooltipProvider>,
  );
  expect(await axe(container)).toHaveNoViolations();
  // Check that the room name acts as a heading
  screen.getByRole("heading", { name: "Mission Control" });
});

test("RoomHeaderInfo shows the full room name as a tooltip only when there is a name", () => {
  const renderWithName = (name: string): HTMLElement => {
    render(
      <TooltipProvider>
        <RoomHeaderInfo
          id="!a:example.org"
          name={name}
          avatarUrl=""
          encrypted
          participantCount={0}
        />
      </TooltipProvider>,
    );
    const heading = screen.getAllByTestId("roomHeader_roomName").at(-1)!;
    return heading;
  };

  expect(renderWithName("Mission Control")).toHaveAttribute(
    "title",
    "Mission Control",
  );
  expect(renderWithName("")).not.toHaveAttribute("title");
});
