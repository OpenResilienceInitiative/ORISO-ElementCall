/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { NEUTRAL_NAME, type OrisoIdentity, readIdentity } from "./identity";
import { shownNameOnStage } from "./useOrisoIdentities";

/*
 * The names on the stage are laid out as their capsules show them
 * (`nameLabels`, #245): the published name of a pseudonymous account, not
 * its Matrix id, which is far shorter and would leave too little room.
 */
describe("the name a capsule shows (pseudonymous accounts)", () => {
  const record = (name?: string): OrisoIdentity => {
    const read = readIdentity({
      kind: "animal",
      file: "fox.svg",
      bg: "#F7CAC9",
      ink: "#1A1A1A",
      ...(name === undefined ? {} : { name }),
    });
    if (read === null) throw new Error("the fixture itself was rejected");
    return read;
  };
  const idOf = (i: number): string => `@p${i}:o.test`;

  it("resolves the published name, the neutral label, or upstream's", () => {
    const identities = new Map([[idOf(1), record("ruhiger Fuchs 432")]]);
    const on = { identities, enabled: true };
    expect(shownNameOnStage(on, idOf(1), idOf(1), NEUTRAL_NAME)).toBe(
      "ruhiger Fuchs 432",
    );
    expect(shownNameOnStage(on, idOf(2), idOf(2), NEUTRAL_NAME)).toBe(
      NEUTRAL_NAME,
    );
    // A real room name wins over the published one.
    expect(shownNameOnStage(on, idOf(1), "Alice", NEUTRAL_NAME)).toBe("Alice");
    expect(
      shownNameOnStage(
        { identities, enabled: false },
        idOf(1),
        idOf(1),
        NEUTRAL_NAME,
      ),
    ).toBe(idOf(1));
  });
});
