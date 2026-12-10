/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import {
  EMPHASIS_DEFAULTS,
  type EmphasisFrame,
  type EmphasisParams,
  type EmphasisState,
  INITIAL_EMPHASIS,
  resumeEmphasis,
  stepEmphasis,
} from "./speakerEmphasis";
import {
  conversationScript,
  countRelayouts,
  replayEmphasis,
  scriptIds,
  type SpeechEvent,
} from "../utils/test-conversation";

const P: EmphasisParams = {
  ...EMPHASIS_DEFAULTS,
  growDelayMs: 1000,
  growFactor: 1.3,
  decayMs: 6000,
  // The slow glide: these tests pin the decay itself; holding has its own.
  settleMs: 6000,
  memoryDepth: 2,
  afterglow: 0.4,
  gapMs: 400,
  growMs: 700,
  releaseMs: 1500,
};

/**
 * Plays `events` and returns the frame in force at each of `at`, stepping
 * at every `nextAt` on the way like the call does.
 */
function playAt(
  events: SpeechEvent[],
  ids: string[],
  at: number[],
  params = P,
): EmphasisFrame[] {
  const frames = replayEmphasis(
    [...events].sort((a, b) => a.at - b.at),
    ids,
    params,
  );
  return at.map((t) => {
    const current = frames.filter((f) => f.at <= t).pop();
    if (!current) throw new Error(`nothing at ${t}`);
    return current.frame;
  });
}

const say = (id: string, from: number, to: number): SpeechEvent[] => [
  { at: from, id, speaking: true },
  { at: to, id, speaking: false },
];

const ABC = ["a", "b", "c"];

describe("EMPHASIS_DEFAULTS", () => {
  it("are the product owner's values (\"Version 1\", 8 Dec 2026) and the review's floor hold", () => {
    expect(EMPHASIS_DEFAULTS).toEqual({
      growDelayMs: 1400,
      growFactor: 1.46,
      decayMs: 9500,
      settleMs: 4200,
      memoryDepth: 2,
      afterglow: 0.3,
      gapMs: 400,
      growMs: 700,
      releaseMs: 2600,
      floorHoldMs: 3000,
    });
  });
});

describe("stepEmphasis", () => {
  it("lights only the outline for a short interjection", () => {
    const [during, after] = playAt(say("a", 0, 450), ABC, [300, 2000]);
    expect(during.people.get("a")).toMatchObject({ lit: true, scale: 1 });
    expect(after.people.get("a")).toMatchObject({ lit: false, scale: 1 });
    expect(after.turn).toEqual([]);
  });

  it("does not grow for 0.9 s of speech followed by silence", () => {
    const [f] = playAt(say("a", 0, 900), ABC, [1500]);
    expect(f.people.get("a")?.scale).toBe(1);
  });

  it("grows after a second of continuous speech, not before", () => {
    const [early, late] = playAt(say("a", 0, 5000), ABC, [999, 1000]);
    expect(early.people.get("a")?.scale).toBe(1);
    expect(late.people.get("a")).toMatchObject({
      level: 1,
      scale: 1.3,
      durationMs: P.growMs,
    });
    expect(late.turn).toEqual(["a"]);
  });

  it("bridges pauses between words, but a real pause restarts the count", () => {
    // 0.6 s, a 0.3 s pause, 0.6 s: one run of 1.5 s, grows.
    const bridged = [...say("a", 0, 600), ...say("a", 900, 1500)];
    expect(playAt(bridged, ABC, [1450])[0].people.get("a")?.scale).toBe(1.3);
    // The same with a 0.5 s pause: two runs of 0.6 s, never grows.
    const broken = [...say("a", 0, 600), ...say("a", 1100, 1700)];
    expect(playAt(broken, ABC, [1650])[0].people.get("a")?.scale).toBe(1);
  });

  it("lets a recent speaker settle slowly to an afterglow, not to nothing", () => {
    const [f] = playAt(say("a", 0, 3000), ABC, [5000]);
    expect(f.people.get("a")).toMatchObject({
      lit: false,
      level: P.afterglow,
      durationMs: P.decayMs,
    });
    expect(f.people.get("a")?.scale).toBeCloseTo(1 + 0.3 * P.afterglow);
    // Nobody speaks: the floor stays with the last speaker.
    expect(f.turn).toEqual(["a"]);
  });

  it("keeps a two-person dialogue big and lets a third speaker push out the first", () => {
    const events = [
      ...say("a", 0, 3000),
      ...say("b", 3500, 7000),
      ...say("c", 8000, 12000),
    ];
    const [dialogue, third] = playAt(events, ABC, [6000, 10000]);
    // While b speaks, a is still remembered, one turn back: half the
    // afterglow with a memory of two.
    expect(dialogue.memory).toEqual(["b", "a"]);
    expect(dialogue.people.get("a")?.level).toBeCloseTo(P.afterglow / 2);
    // c takes the floor: b is remembered at a smaller share, a is gone and
    // shrinks at the release speed rather than the slow decay.
    expect(third.memory).toEqual(["c", "b"]);
    expect(third.people.get("b")?.level).toBeCloseTo(P.afterglow / 2);
    expect(third.people.get("a")).toMatchObject({
      level: 0,
      scale: 1,
      durationMs: P.releaseMs,
    });
  });

  it("remembers more people with a deeper memory", () => {
    const events = [
      ...say("a", 0, 3000),
      ...say("b", 3500, 7000),
      ...say("c", 8000, 12000),
    ];
    const [f] = playAt(events, ABC, [10000], { ...P, memoryDepth: 3 });
    expect(f.memory).toEqual(["c", "b", "a"]);
    expect(f.people.get("a")?.level).toBeGreaterThan(0);
  });

  it("gives everybody speaking long enough the floor, in the order they took it", () => {
    const events = [...say("a", 0, 5000), ...say("b", 500, 5000)];
    const [f] = playAt(events, ABC, [2000]);
    expect(f.turn).toEqual(["a", "b"]);
    expect(f.people.get("a")?.scale).toBe(1.3);
    expect(f.people.get("b")?.scale).toBe(1.3);
  });

  it("does not move the stage when a remembered speaker only says mhm", () => {
    const events = [...say("a", 0, 3000), ...say("a", 5000, 5300)];
    const [before, during] = playAt(events, ABC, [4900, 5200]);
    expect(during.people.get("a")?.level).toBe(before.people.get("a")?.level);
    expect(during.people.get("a")?.lit).toBe(true);
    expect(during.turn).toEqual(before.turn);
  });

  it("keeps pinned people big without taking up memory", () => {
    const frames = replayEmphasis(say("b", 0, 3000), ABC, P, new Set(["a"]));
    const last = frames[frames.length - 1].frame;
    expect(last.people.get("a")?.scale).toBe(1.3);
    expect(last.memory).toEqual(["b"]);
  });

  it("forgets somebody who left", () => {
    let state: EmphasisState = INITIAL_EMPHASIS;
    const all = new Map([
      ["a", true],
      ["b", false],
    ]);
    state = stepEmphasis(state, 0, all, new Set(), P).state;
    state = stepEmphasis(state, 1200, all, new Set(), P).state;
    expect(state.memory).toEqual(["a"]);
    const { state: after, frame } = stepEmphasis(
      state,
      1300,
      new Map([["b", false]]),
      new Set(),
      P,
    );
    expect(after.memory).toEqual([]);
    expect(frame.people.has("a")).toBe(false);
  });

  it("asks to be woken when a run crosses the delay and when a pause ends it", () => {
    const on = new Map([["a", true]]);
    const first = stepEmphasis(INITIAL_EMPHASIS, 0, on, new Set(), P);
    expect(first.nextAt).toBe(P.growDelayMs);
    const off = stepEmphasis(
      first.state,
      300,
      new Map([["a", false]]),
      new Set(),
      P,
    );
    expect(off.nextAt).toBe(300 + P.gapMs);
  });
});

describe("stepEmphasis, holding before settling", () => {
  const HOLD: EmphasisParams = { ...P, decayMs: 6000, settleMs: 1000 };

  it("keeps a recent speaker's size, then settles in settleMs", () => {
    const [held, settled] = playAt(say("a", 0, 3000), ABC, [8300, 8500], HOLD);
    // The run ends at 3.4 s (3 s plus the gap); held for 6 - 1 = 5 s.
    expect(held.people.get("a")).toMatchObject({ level: 1, scale: 1.3 });
    expect(settled.people.get("a")).toMatchObject({
      level: HOLD.afterglow,
      durationMs: HOLD.settleMs,
    });
  });

  it("asks to be woken when the hold is over", () => {
    const frames = replayEmphasis(say("a", 0, 3000), ABC, HOLD);
    expect(frames.map((f) => f.at)).toContain(3400 + 5000);
  });

  it("does not hold somebody a third speaker pushes out", () => {
    const events = [
      ...say("a", 0, 3000),
      ...say("b", 3500, 7000),
      ...say("c", 8000, 12000),
    ];
    const [f] = playAt(events, ABC, [9100], HOLD);
    expect(f.people.get("a")).toMatchObject({
      level: 0,
      durationMs: HOLD.releaseMs,
    });
  });

  it("stops holding when the speaker speaks again", () => {
    const events = [...say("a", 0, 3000), ...say("a", 5000, 8000)];
    const [f] = playAt(events, ABC, [9000], HOLD);
    expect(f.people.get("a")?.level).toBe(1);
  });

  it("animates far less of the time than a slow glide", () => {
    const ids = scriptIds(4);
    const events = conversationScript(4, 5 * 60_000);
    const busy = (params: EmphasisParams): number => {
      let sum = 0;
      for (const { frame } of replayEmphasis(events, ids, params))
        for (const e of frame.people.values())
          if (e.level > 0 && e.durationMs === params.decayMs) sum++;
      return sum;
    };
    // With a hold, nothing ever runs for the whole decay.
    expect(busy(HOLD)).toBe(0);
    expect(busy({ ...HOLD, settleMs: HOLD.decayMs })).toBeGreaterThan(0);
  });
});

describe("resumeEmphasis", () => {
  const HOLD: EmphasisParams = { ...P, decayMs: 6000, settleMs: 1000 };

  it("ends every run and the floor at the pause, and lets due shrinks settle", () => {
    const all = (on: boolean): Map<string, boolean> =>
      new Map([
        ["a", on],
        ["b", false],
      ]);
    let state = stepEmphasis(
      INITIAL_EMPHASIS,
      0,
      all(true),
      new Set(),
      HOLD,
    ).state;
    state = stepEmphasis(state, 3000, all(true), new Set(), HOLD).state;
    expect(state.holding).toEqual(["a"]);
    // Hidden at 3 s, shown again at 63 s with "a" silent.
    const resumed = resumeEmphasis(state, 3000);
    expect(resumed.holding).toEqual([]);
    expect(resumed.memory).toEqual(["a"]);
    const { frame } = stepEmphasis(
      resumed,
      63_000,
      all(false),
      new Set(),
      HOLD,
    );
    expect(frame.people.get("a")).toMatchObject({
      lit: false,
      level: HOLD.afterglow,
    });
  });
});

describe("the floor's minimum hold (#231 review)", () => {
  it("passes the floor at most once per floorHoldMs when two alternate quickly", () => {
    // a and b take turns of 1.6 s each: both qualify every time.
    const events: SpeechEvent[] = [];
    for (let t = 0, who = 0; t < 30_000; t += 1700, who ^= 1)
      events.push(...say(who === 0 ? "a" : "b", t, t + 1600));
    const frames = replayEmphasis(
      events.sort((x, y) => x.at - y.at),
      ABC,
      EMPHASIS_DEFAULTS,
    );
    let last = "";
    let lastAt = -Infinity;
    let changes = 0;
    for (const { at, frame } of frames) {
      const key = [...frame.turn].sort().join();
      if (key !== last && last !== "") {
        expect(at - lastAt).toBeGreaterThanOrEqual(
          EMPHASIS_DEFAULTS.floorHoldMs,
        );
        changes++;
      }
      if (key !== last) lastAt = at;
      last = key;
    }
    expect(changes).toBeGreaterThan(0);
  });

  it("gives an empty floor to the first speaker at once", () => {
    const [f] = playAt(say("a", 0, 3000), ABC, [P.growDelayMs + 10]);
    expect(f.turn).toEqual(["a"]);
  });
});

describe("a scripted group conversation (B15 KPI)", () => {
  for (const count of [4, 6]) {
    it(`re-lays out far less often with ${count} people`, () => {
      const ids = scriptIds(count);
      const events = conversationScript(count, 5 * 60_000);
      const c = countRelayouts(events, ids, P);
      // The script is what it says: many changes a minute today.
      expect(c.before / c.minutes).toBeGreaterThan(30);
      // The floor passes a few times a minute; the old count was every sound.
      expect(c.turnChanges / c.minutes).toBeLessThan(c.before / c.minutes / 4);
      expect(c.layerChanges).toBeLessThan(c.before / 4);
    });
  }

  it("never grows anybody for an isolated sound shorter than the delay", () => {
    const ids = scriptIds(6);
    const events = conversationScript(6, 5 * 60_000, 3);
    const frames = replayEmphasis(events, ids, P);
    // Each person's sounds as intervals.
    let checked = 0;
    for (const id of ids) {
      const mine = events.filter((e) => e.id === id);
      for (let i = 0; i + 1 < mine.length; i += 2) {
        const from = mine[i].at;
        const to = mine[i + 1].at;
        const prevEnd = i > 0 ? mine[i - 1].at : -Infinity;
        const nextStart = i + 2 < mine.length ? mine[i + 2].at : Infinity;
        const isolated = from - prevEnd >= P.gapMs && nextStart - to >= P.gapMs;
        if (!isolated || to - from >= P.growDelayMs) continue;
        checked++;
        const levelAt = (t: number): number =>
          frames
            .filter((f) => f.at <= t)
            .pop()
            ?.frame.people.get(id)?.level ?? 0;
        const before = levelAt(from - 1);
        for (const f of frames)
          if (f.at >= from && f.at <= to + P.gapMs)
            expect(f.frame.people.get(id)?.level ?? 0).toBeLessThanOrEqual(
              before,
            );
      }
    }
    // The script does contain interjections to check.
    expect(checked).toBeGreaterThan(20);
  });
});
