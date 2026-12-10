/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * How big a person is drawn because of what they said, and for how long.
 *
 * LiveKit's `IsSpeakingChanged` flips within a few hundred milliseconds of a
 * sound. The group views used to take it straight: a "mhm" made the form
 * jump to 1.3x and re-laid out the whole stage, twice, and in a group of six
 * that was a stage that never stood still. The product owner asked for the
 * emphasis to follow the conversation instead of the microphone (B15, 8 Dec
 * 2026):
 *
 *   - a short interjection lights up the outline and nothing grows;
 *   - a person grows after about a second of continuous speech;
 *   - people who spoke recently shrink back more slowly than listeners;
 *   - a third speaker makes the one from two turns ago smaller: the stage
 *     keeps a short memory of who has been talking to whom.
 *
 * This is that, as a pure step function over time, so the rules can be
 * tested with a clock in hand and the same code can drive the tuning
 * preview the product owner set the numbers with. Nothing here knows about
 * React, LiveKit or the layout; `speakerEmphasis$` wraps it for a call.
 *
 * Two kinds of output, on purpose:
 *
 *   - per person, how big (`scale`) and how fast to get there
 *     (`durationMs`) — a CSS transition on the form, which the compositor
 *     runs without a layout;
 *   - for the arrangements that DO re-pack around a speaker (the Hain, the
 *     Felder), the `turn`: who has the floor. It changes when the floor
 *     passes, not on every sound.
 */

export interface EmphasisParams {
  /** Continuous speech before somebody grows, in ms. */
  growDelayMs: number;
  /** How big somebody speaking is, as a scale of a listener's size. */
  growFactor: number;
  /** How long a recent speaker takes to settle back, in ms. */
  decayMs: number;
  /**
   * How much of `decayMs` is actual shrinking, in ms; the rest is holding
   * still. Equal to `decayMs`: one slow glide. Shorter: the form keeps its
   * size, then settles in `settleMs`.
   *
   * Without a GPU the compositor draws every frame of a running `scale`
   * transition on the CPU. With a six-second glide a remembered speaker was
   * shrinking most of the time, which cost about 12 % of a core in the B6
   * rig (B15); holding costs nothing, and looks much the same.
   */
  settleMs: number;
  /**
   * How many people the stage remembers, the one speaking included. With 2,
   * a third speaker pushes out whoever spoke two turns ago.
   */
  memoryDepth: number;
  /**
   * How much of the growth the most recent speaker keeps while remembered,
   * 0 to 1. Older memories keep a proportionally smaller share.
   */
  afterglow: number;
  /** Pauses shorter than this do not break a run of speech, in ms. */
  gapMs: number;
  /** How long growing takes, in ms. */
  growMs: number;
  /** How long somebody pushed out of the memory takes to shrink, in ms. */
  releaseMs: number;
  /**
   * The least time the floor stays with whoever has it before it passes
   * on, in ms. The Hain re-packs around the floor; two people taking quick
   * turns re-packed it every second and a half (#231 review).
   */
  floorHoldMs: number;
}

/**
 * The values the product owner chose in the tuning preview ("Version 1",
 * 8 Dec 2026, tuned on a group of six).
 *
 * A second and a half of speech before anybody grows, then nearly half
 * again in size; a recent speaker holds for about five seconds and takes
 * four more to settle to an afterglow of 30 %; the stage remembers the last
 * two speakers. Every one of them is a judgement about feel, made where it
 * can be seen (B15); change them there, not here.
 */
export const EMPHASIS_DEFAULTS: EmphasisParams = {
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
};

/** One person's emphasis at one moment. */
export interface Emphasis {
  /** The outline is lit: they are making sound, or paused only briefly. */
  lit: boolean;
  /** 0 a listener, 1 somebody speaking with the floor. */
  level: number;
  /** `1 + (growFactor - 1) * level`, for the form's `scale`. */
  scale: number;
  /** How long the form takes to reach `scale`, in ms. */
  durationMs: number;
}

/** Everybody's emphasis, and who has the floor. */
export interface EmphasisFrame {
  people: ReadonlyMap<string, Emphasis>;
  /**
   * Who has the floor: everybody speaking long enough right now, or, while
   * nobody does, whoever had it last. In the order they took it.
   */
  turn: readonly string[];
  /** The remembered speakers, most recent first. */
  memory: readonly string[];
}

interface Person {
  /** What the microphone says right now. */
  speaking: boolean;
  /** When the current run of speech began, null outside one. */
  runStart: number | null;
  /** When the last sound in the run stopped, null while it lasts. */
  silentSince: number | null;
  /** The level last handed out, to tell growing from shrinking. */
  level: number;
  durationMs: number;
  /** Since when a smaller size is wanted but held, null when none is. */
  shrinkSince: number | null;
}

export interface EmphasisState {
  people: ReadonlyMap<string, Person>;
  /** Remembered speakers, most recent first, at most `memoryDepth`. */
  memory: readonly string[];
  /** Who has qualified in the current run of speech, in that order. */
  holding: readonly string[];
  /** The floor as last handed out, and since when. */
  turn: readonly string[];
  turnSince: number;
}

export const INITIAL_EMPHASIS: EmphasisState = {
  people: new Map(),
  memory: [],
  holding: [],
  turn: [],
  turnSince: 0,
};

export interface EmphasisStep {
  state: EmphasisState;
  frame: EmphasisFrame;
  /** When to step again even if nothing is heard, or null. */
  nextAt: number | null;
}

/**
 * The emphasis at `now`, given who the microphones say is speaking.
 *
 * `speaking` lists everybody on the stage; somebody missing from it has
 * left and is forgotten. `pinned` people ("Anheften — bleibt groß") are
 * drawn at full size whatever they say and do not take up memory.
 *
 * Call it on every change of `speaking` and again at `nextAt`: that is when
 * a run of speech crosses the delay or a pause turns into an end.
 */
export function stepEmphasis(
  state: EmphasisState,
  now: number,
  speaking: ReadonlyMap<string, boolean>,
  pinned: ReadonlySet<string>,
  params: EmphasisParams,
): EmphasisStep {
  const depth = Math.max(1, Math.round(params.memoryDepth));
  let memory = state.memory.filter((id) => speaking.has(id));
  let holding = state.holding.filter((id) => speaking.has(id));
  const evicted = new Set<string>();
  const people = new Map<string, Person>();
  let nextAt: number | null = null;
  const wake = (at: number): void => {
    if (at > now && (nextAt === null || at < nextAt)) nextAt = at;
  };

  for (const [id, sound] of speaking) {
    const before = state.people.get(id);
    let { runStart, silentSince } = before ?? {
      runStart: null,
      silentSince: null,
    };
    if (sound) {
      // A new run, unless this sound only bridges a short pause.
      if (
        runStart === null ||
        (silentSince !== null && now - silentSince >= params.gapMs)
      )
        runStart = now;
      silentSince = null;
    } else if (before?.speaking) {
      silentSince = now;
    }
    // A pause long enough is the end of the run.
    if (silentSince !== null && now - silentSince >= params.gapMs) {
      runStart = null;
      silentSince = null;
    }
    if (silentSince !== null) wake(silentSince + params.gapMs);

    // How much was actually said, pauses inside the run included but not
    // the one at its end: 0.9 s and silence is not a second of speech.
    const spoken = runStart === null ? 0 : (silentSince ?? now) - runStart;
    const qualified = runStart !== null && spoken >= params.growDelayMs;
    if (runStart !== null && sound && !qualified)
      wake(runStart + params.growDelayMs);

    if (qualified && !holding.includes(id)) {
      holding = [...holding, id];
      memory = [id, ...memory.filter((m) => m !== id)];
      for (const gone of memory.slice(depth)) evicted.add(gone);
      memory = memory.slice(0, depth);
    } else if (runStart === null && holding.includes(id)) {
      holding = holding.filter((h) => h !== id);
    }

    people.set(id, {
      speaking: sound,
      runStart,
      silentSince,
      level: before?.level ?? 0,
      durationMs: before?.durationMs ?? params.growMs,
      shrinkSince: before?.shrinkSince ?? null,
    });
  }
  const hold = Math.max(0, params.decayMs - params.settleMs);
  const settle = Math.min(params.decayMs, params.settleMs);

  const out = new Map<string, Emphasis>();
  for (const [id, person] of people) {
    const rank = memory.indexOf(id);
    const target =
      pinned.has(id) || holding.includes(id)
        ? 1
        : rank < 0
          ? 0
          : (params.afterglow * (depth - rank)) / depth;
    let level = target;
    let durationMs = person.durationMs;
    let shrinkSince: number | null = null;
    if (target > person.level) durationMs = params.growMs;
    else if (target < person.level) {
      if (evicted.has(id)) {
        // Pushed out of the memory by a new speaker: no holding on.
        durationMs = params.releaseMs;
      } else {
        // A recent speaker settling back: hold, then shrink.
        shrinkSince = person.shrinkSince ?? now;
        if (now - shrinkSince < hold) {
          level = person.level;
          wake(shrinkSince + hold);
        } else {
          shrinkSince = null;
          durationMs = settle;
        }
      }
    }
    people.set(id, { ...person, level, durationMs, shrinkSince });
    out.set(id, {
      lit: person.runStart !== null,
      level,
      scale: 1 + (params.growFactor - 1) * level,
      durationMs,
    });
  }

  /*
   * The floor passes on at most once per `floorHoldMs`: a new holder waits
   * until the current one has had it that long. An empty floor, one whose
   * people have left, or somebody joining whoever has it is handed out at
   * once.
   */
  const wanted = holding.length > 0 ? holding : memory.slice(0, 1);
  const shown = state.turn.filter((id) => speaking.has(id));
  let turn = shown;
  let turnSince = state.turnSince;
  if (wanted.join() !== shown.join()) {
    const due = state.turnSince + params.floorHoldMs;
    // Joining whoever has it (two talking at once) is not passing it on.
    const joins = shown.every((id) => wanted.includes(id));
    if (shown.length === 0 || joins || now >= due) {
      turn = wanted;
      turnSince = now;
    } else wake(due);
  }

  return {
    state: { people, memory, holding, turn, turnSince },
    frame: { people: out, turn, memory },
    nextAt,
  };
}

/**
 * The state to carry on from after nobody was listening since `pausedAt`.
 *
 * While the page was hidden nothing was heard, so nothing that was going
 * on can still be going on: every run of speech ended when listening
 * stopped, nobody holds the floor, and a shrink that was due counts its
 * hold from then. Without this, the first step after showing again took
 * the whole hidden minute for the tail of a sentence (#231 review).
 */
export function resumeEmphasis(
  state: EmphasisState,
  pausedAt: number,
): EmphasisState {
  const people = new Map<string, Person>();
  for (const [id, person] of state.people)
    people.set(id, {
      ...person,
      speaking: false,
      runStart: null,
      silentSince: null,
      shrinkSince: person.level > 0 ? (person.shrinkSince ?? pausedAt) : null,
    });
  return { ...state, people, holding: [] };
}
