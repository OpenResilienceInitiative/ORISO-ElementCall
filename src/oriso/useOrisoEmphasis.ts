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
  stepEmphasis,
} from "./speakerEmphasis";
import { type FormEmphasis } from "./emphasisStore";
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
    };
  });
}
