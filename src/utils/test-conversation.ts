/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * A scripted group conversation, as a microphone would report it.
 *
 * Test-only. Used to count how often the stage re-lays out (the B15 KPI),
 * to test the emphasis over a whole conversation rather than one sound at a
 * time, and to play the same conversation in the tuning preview. Seeded, so
 * the same arguments always give the same conversation.
 *
 * What it contains, because that is what made the old behaviour restless:
 *
 *   - turns of a few seconds, spoken in bursts with short pauses between
 *     words and the odd breath;
 *   - mostly a dialogue between the counsellor and one or two others, with
 *     the floor passing to a third now and then;
 *   - "mhm", "ja", "genau" from listeners, a fifth of a second to half a
 *     second each, about ten a minute across the room;
 *   - short answers just under a second, and a little overlap at turn
 *     changes.
 */

import {
  type EmphasisFrame,
  type EmphasisParams,
  INITIAL_EMPHASIS,
  stepEmphasis,
} from "../oriso/speakerEmphasis";

/** One change of one microphone. */
export interface SpeechEvent {
  at: number;
  id: string;
  speaking: boolean;
}

/** A small, fast, seeded generator (mulberry32). */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The ids the script uses: `p0` is the counsellor. */
export function scriptIds(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `p${i}`);
}

/**
 * The conversation's microphone changes, sorted by time.
 *
 * Every `true` is followed by a `false` for the same person; overlapping
 * intervals of one person are merged, so the list reads like LiveKit's own
 * `IsSpeakingChanged`.
 */
export function conversationScript(
  count: number,
  durationMs: number,
  seed = 1,
  {
    core = count,
  }: {
    /**
     * How many people do most of the talking: the first `core` ids take
     * nine turns in ten, the rest only now and then (a big group where
     * three or four discuss and the others listen). All of them by default.
     */
    core?: number;
  } = {},
): SpeechEvent[] {
  const rnd = random(seed * 7919 + count);
  const between = (lo: number, hi: number): number => lo + rnd() * (hi - lo);
  const ids = scriptIds(count);
  const intervals: { id: string; from: number; to: number }[] = [];

  // The turns.
  let t = between(300, 1200);
  let current = ids[0];
  let previous = ids[Math.min(1, count - 1)];
  while (t < durationMs) {
    const shortAnswer = rnd() < 0.15;
    const length = shortAnswer ? between(500, 900) : between(2500, 11000);
    const end = Math.min(durationMs, t + length);
    let s = t;
    while (s < end) {
      const burst = Math.min(end - s, between(400, 2600));
      intervals.push({ id: current, from: s, to: s + burst });
      // Mostly a pause between words; now and then a breath.
      s += burst + (rnd() < 0.2 ? between(500, 1100) : between(80, 330));
    }
    // Who speaks next: back to the one before most of the time, otherwise
    // somebody new, and the counsellor more often than anybody else.
    const inCore = ids.slice(0, Math.max(1, core));
    const others = ids.filter(
      (id) =>
        id !== current &&
        (core >= count || inCore.includes(id) === rnd() < 0.9),
    );
    if (others.length === 0) others.push(ids.find((id) => id !== current)!);
    const next =
      rnd() < 0.6 && previous !== current
        ? previous
        : rnd() < 0.4 && current !== ids[0]
          ? ids[0]
          : others[Math.floor(rnd() * others.length)];
    previous = current;
    current = next;
    // A little overlap at one change in five, otherwise a short silence.
    t = rnd() < 0.2 ? end - between(150, 500) : end + between(200, 1500);
  }

  // The interjections, from whoever is not speaking at that moment.
  const perMinute = 10;
  let i = between(0, 60000 / perMinute);
  while (i < durationMs) {
    const at = i;
    const who = ids.filter(
      (id) => !intervals.some((v) => v.id === id && v.from <= at && at < v.to),
    );
    if (who.length > 0)
      intervals.push({
        id: who[Math.floor(rnd() * who.length)],
        from: at,
        to: Math.min(durationMs, at + between(150, 550)),
      });
    i += between(0.3, 1.7) * (60000 / perMinute);
  }

  // Merge each person's intervals and turn them into changes.
  const events: SpeechEvent[] = [];
  for (const id of ids) {
    const mine = intervals
      .filter((v) => v.id === id)
      .sort((a, b) => a.from - b.from);
    let open: { from: number; to: number } | null = null;
    for (const v of mine) {
      if (open && v.from <= open.to) open.to = Math.max(open.to, v.to);
      else {
        if (open) events.push(...edges(id, open));
        open = { from: v.from, to: v.to };
      }
    }
    if (open) events.push(...edges(id, open));
  }
  return events.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

function edges(
  id: string,
  { from, to }: { from: number; to: number },
): SpeechEvent[] {
  return [
    { at: Math.round(from), id, speaking: true },
    { at: Math.round(to), id, speaking: false },
  ];
}

/** One moment of a replayed conversation. */
export interface ReplayedFrame {
  at: number;
  frame: EmphasisFrame;
}

/**
 * The conversation run through `stepEmphasis`, with its timers honoured:
 * one frame per microphone change and one per `nextAt`.
 */
export function replayEmphasis(
  events: readonly SpeechEvent[],
  ids: readonly string[],
  params: EmphasisParams,
  pinned: ReadonlySet<string> = new Set(),
): ReplayedFrame[] {
  const speaking = new Map(ids.map((id) => [id, false]));
  let state = INITIAL_EMPHASIS;
  let nextAt: number | null = null;
  const frames: ReplayedFrame[] = [];
  const step = (at: number): void => {
    const r = stepEmphasis(state, at, speaking, pinned, params);
    state = r.state;
    nextAt = r.nextAt;
    frames.push({ at, frame: r.frame });
  };
  let i = 0;
  while (i < events.length || nextAt !== null) {
    const due = i < events.length ? events[i].at : Number.POSITIVE_INFINITY;
    if (nextAt !== null && nextAt < due) {
      step(nextAt);
      continue;
    }
    if (i >= events.length) break;
    // Everything that happens in the same millisecond is one change.
    while (i < events.length && events[i].at === due) {
      speaking.set(events[i].id, events[i].speaking);
      i++;
    }
    step(due);
  }
  return frames;
}

/** How often the stage changes over a conversation, before and after. */
export interface RelayoutCount {
  minutes: number;
  /**
   * Before: every microphone change re-ran the arrangement (`kreisPlan`,
   * the Hain's packing) with a new set of speakers and moved the slots.
   */
  before: number;
  /** After: the arrangement re-runs when the floor passes (Hain, Felder). */
  turnChanges: number;
  /**
   * After: the speaking layer changes when somebody enters or leaves the
   * remembered set (a re-render with the same slots, no new plan).
   */
  layerChanges: number;
  /** After: the forms' own size changes, each a compositor transition. */
  sizeChanges: number;
}

export function countRelayouts(
  events: readonly SpeechEvent[],
  ids: readonly string[],
  params: EmphasisParams,
): RelayoutCount {
  const at = events.map((e) => e.at);
  const minutes =
    at.length === 0 ? 1 : (Math.max(...at) - Math.min(0, ...at)) / 60000;
  // Before: the set of speakers, as the layout's signature saw it.
  const now = new Map(ids.map((id) => [id, false]));
  let before = 0;
  let last = "";
  for (let i = 0; i < events.length; ) {
    const t = events[i].at;
    while (i < events.length && events[i].at === t) {
      now.set(events[i].id, events[i].speaking);
      i++;
    }
    const key = ids.filter((id) => now.get(id)).join(",");
    if (key !== last) before++;
    last = key;
  }

  let turnChanges = 0;
  let layerChanges = 0;
  let sizeChanges = 0;
  let turn = "";
  let layer = "";
  const scales = new Map<string, number>();
  for (const { frame } of replayEmphasis(events, ids, params)) {
    const t = [...frame.turn].sort().join(",");
    if (t !== turn) turnChanges++;
    turn = t;
    const l = ids.filter((id) => (frame.people.get(id)?.level ?? 0) > 0).join();
    if (l !== layer) layerChanges++;
    layer = l;
    for (const [id, e] of frame.people) {
      if ((scales.get(id) ?? 1) !== e.scale) sizeChanges++;
      scales.set(id, e.scale);
    }
  }
  return { minutes, before, turnChanges, layerChanges, sizeChanges };
}
