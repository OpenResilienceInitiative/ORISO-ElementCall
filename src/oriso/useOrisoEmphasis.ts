/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { use, useSyncExternalStore } from "react";
import {
  asyncScheduler,
  combineLatest,
  Observable,
  type SchedulerLike,
  type Subscription,
} from "rxjs";

import {
  EMPHASIS_DEFAULTS,
  type EmphasisFrame,
  type EmphasisParams,
  type EmphasisState,
  INITIAL_EMPHASIS,
  resumeEmphasis,
  stepEmphasis,
} from "./speakerEmphasis";
import { type FormEmphasis } from "./emphasisStore";
import {
  GROUP_DEFAULTS,
  type GroupParams,
  type GroupState,
  INITIAL_GROUP,
  stepGroup,
} from "./conversationGroup";
import { OrisoShapesContext } from "./useOrisoShape";

/** How big this tile's form is drawn, if a layout said. */
export function useOrisoEmphasis(mediaId: string): FormEmphasis | undefined {
  const store = use(OrisoShapesContext).emphasis;
  return useSyncExternalStore(
    store.subscribe,
    () => store.get(mediaId),
    () => undefined,
  );
}

/** Where the emphasis keeps its memory between two subscriptions. */
export interface EmphasisMemory {
  state: EmphasisState;
  /** When the last subscription ended, if it did. */
  pausedAt?: number;
}

/**
 * `stepEmphasis` over a call: stepped on every change of who the
 * microphones say is speaking, and again whenever it asks to be (a run
 * crossing the delay, a pause turning into an end).
 *
 * `memory` outlives the subscription. The layout subscribes again whenever
 * the set of tiles changes, and upstream rebuilds the grid every time its
 * own speaker sorting moves somebody between bins — a second into every
 * turn. Starting from nothing there forgot who had been speaking, dropped
 * the floor and gave it back a second later: two re-layouts where there
 * should be none (seen in the B6 rig, not in jsdom, whose grid is stable).
 */
export function speakerEmphasis$(
  speaking$: Observable<ReadonlyMap<string, boolean>>,
  pinned$: Observable<ReadonlySet<string>>,
  {
    params = EMPHASIS_DEFAULTS,
    scheduler = asyncScheduler,
    memory = { state: INITIAL_EMPHASIS },
  }: {
    params?: EmphasisParams;
    scheduler?: SchedulerLike;
    memory?: EmphasisMemory;
  } = {},
): Observable<EmphasisFrame> {
  return new Observable<EmphasisFrame>((subscriber) => {
    let speaking: ReadonlyMap<string, boolean> = new Map();
    let pinned: ReadonlySet<string> = new Set();
    let timer: Subscription | undefined;
    /*
     * Picking up after a pause longer than a breath (a hidden page): what
     * was going on then is over. A resubscription in the same moment (new
     * tiles, a new level) keeps everything: dropping the floor there was
     * the re-bin bug.
     */
    if (
      memory.pausedAt !== undefined &&
      scheduler.now() - memory.pausedAt > params.gapMs
    )
      memory.state = resumeEmphasis(memory.state, memory.pausedAt);
    memory.pausedAt = undefined;
    const run = (): void => {
      const now = scheduler.now();
      const step = stepEmphasis(memory.state, now, speaking, pinned, params);
      memory.state = step.state;
      subscriber.next(step.frame);
      timer?.unsubscribe();
      timer =
        step.nextAt === null
          ? undefined
          : scheduler.schedule(run, Math.max(0, step.nextAt - now));
    };
    const input = combineLatest([speaking$, pinned$]).subscribe({
      next: ([s, p]) => {
        speaking = s;
        pinned = p;
        run();
      },
      error: (e: unknown) => subscriber.error(e),
    });
    return (): void => {
      input.unsubscribe();
      timer?.unsubscribe();
      memory.pausedAt = scheduler.now();
    };
  });
}

/** Where the conversation group keeps its shares between subscriptions. */
export interface GroupMemory {
  state: GroupState;
}

/**
 * How often the conversation group is stepped while nobody's microphone
 * changes. Shares fade with a 20 s half-life (`GROUP_DEFAULTS`), so one
 * step moves a share by about 3 %.
 */
const GROUP_TICK_MS = 1000;

/**
 * `stepGroup` over a call: on every change of who is speaking, and every
 * `GROUP_TICK_MS` besides, because shares fade with time and not only with
 * sounds.
 * The memory outlives the subscription for the same reason as the
 * emphasis's (`speakerEmphasis$`).
 */
export function conversationGroup$(
  speaking$: Observable<ReadonlyMap<string, boolean>>,
  {
    params = GROUP_DEFAULTS,
    scheduler = asyncScheduler,
    memory = { state: INITIAL_GROUP },
    tickMs = GROUP_TICK_MS,
  }: {
    params?: GroupParams;
    scheduler?: SchedulerLike;
    memory?: GroupMemory;
    tickMs?: number;
  } = {},
): Observable<GroupState> {
  return new Observable<GroupState>((subscriber) => {
    let speaking: ReadonlyMap<string, boolean> = new Map();
    let started = false;
    // Nothing heard between two subscriptions counts as speech.
    memory.state = { ...memory.state, speaking: new Map() };
    const step = (next: ReadonlyMap<string, boolean>): void => {
      // Speech up to now counts for whoever was speaking until now.
      const now = scheduler.now();
      const from =
        memory.state.at === 0 || now < memory.state.at
          ? { ...memory.state, at: now }
          : memory.state;
      memory.state = stepGroup(from, now, next, params);
      subscriber.next(memory.state);
    };
    const input = speaking$.subscribe({
      next: (s) => {
        speaking = s;
        started = true;
        step(s);
      },
      error: (e: unknown) => subscriber.error(e),
    });
    const tick = scheduler.schedule(function (this: {
      schedule: (s?: unknown, delay?: number) => void;
    }) {
      if (started) step(speaking);
      this.schedule(undefined, tickMs);
    }, tickMs);
    return (): void => {
      input.unsubscribe();
      tick.unsubscribe();
    };
  });
}
