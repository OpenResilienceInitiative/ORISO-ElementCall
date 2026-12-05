/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import { oneOnOnePeople, peopleCount, waitingAlone } from "./oneOnOnePeople";
import { isGroupPlan, stagePlan } from "./stageViews";

const me = { id: "me", local: true };
const other = { id: "other", local: false };
const third = { id: "third", local: false };
const meAt = { id: "me", local: true, userId: "@me:oriso" };
const myPhone = { id: "my-phone", local: false, userId: "@me:oriso" };
const otherAt = { id: "other", local: false, userId: "@other:oriso" };

describe("oneOnOnePeople (#2233, D7)", () => {
  it("is the pair for two people, one of them me", () => {
    expect(oneOnOnePeople([other, me])).toEqual({ local: me, remote: other });
  });

  it("is no 1:1 for three people", () => {
    expect(oneOnOnePeople([me, other, third])).toBeNull();
  });

  it("is no 1:1 for somebody alone in the call", () => {
    expect(oneOnOnePeople([me])).toBeNull();
  });

  it("is the pair when I am in with a second device too", () => {
    expect(oneOnOnePeople([meAt, myPhone, otherAt])).toEqual({
      local: meAt,
      remote: otherAt,
    });
  });

  it("is no 1:1 for two remote people without me", () => {
    expect(oneOnOnePeople([other, third])).toBeNull();
  });
});

describe("peopleCount (live circle, 4 Dec 2026)", () => {
  it("counts my second device as me", () => {
    expect(peopleCount([meAt, myPhone, otherAt])).toBe(2);
  });

  it("counts three people as three", () => {
    expect(peopleCount([me, other, third])).toBe(3);
  });

  /*
   * The view rail comes from the plan, the stage from the 1:1 pair. When
   * they disagreed, the rail offered the group's views over a 1:1 stage and
   * no click changed anything.
   */
  it.each([
    [[meAt, myPhone, otherAt]],
    [[me, other]],
    [[me, other, third]],
    [[meAt, myPhone, otherAt, { id: "third", local: false, userId: "@t:o" }]],
  ])("gives the rail a group exactly when the stage has no 1:1 (%#)", (all) => {
    const group = isGroupPlan(stagePlan({ people: peopleCount(all) }));
    expect(group).toBe(oneOnOnePeople(all) === null);
  });
});

describe("waitingAlone (#210)", () => {
  it("is me, alone in the call", () => {
    expect(waitingAlone([me])).toBe(true);
  });

  it("is not a call with somebody else in it", () => {
    expect(waitingAlone([me, other])).toBe(false);
    expect(waitingAlone([me, other, third])).toBe(false);
  });

  it("is me alone with my own second device", () => {
    expect(waitingAlone([meAt, myPhone])).toBe(true);
    expect(waitingAlone([meAt, myPhone, otherAt])).toBe(false);
  });

  it("is not a call without me yet, nor a lone remote person", () => {
    expect(waitingAlone([])).toBe(false);
    expect(waitingAlone([other])).toBe(false);
  });
});
