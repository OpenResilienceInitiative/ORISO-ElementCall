/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useObservable, useObservableEagerState } from "observable-hooks";
import {
  type Observable,
  combineLatest,
  map,
  of,
  shareReplay,
  switchMap,
} from "rxjs";

import { type GridTileViewModel } from "../state/TileViewModel.ts";
import { useInitial } from "../useInitial";
import { splitsInto } from "../oriso/felder";
import { OrisoShapesContext } from "../oriso/useOrisoShape";
import {
  EMPHASIS_DEFAULTS,
  type EmphasisFrame,
  INITIAL_EMPHASIS,
} from "../oriso/speakerEmphasis";
import {
  type EmphasisMemory,
  type GroupMemory,
  conversationGroup$,
  speakerEmphasis$,
} from "../oriso/useOrisoEmphasis";
import {
  GROUP_DEFAULTS,
  INITIAL_GROUP,
  memberWeights,
  settleWeights,
} from "../oriso/conversationGroup";
import {
  pageEmphasisLevel$,
  pageVisible$,
  paramsForLevel,
} from "../oriso/emphasisLoad";

/**
 * Decimals a form's scale is published with: finer than a pixel on any
 * stage, coarse enough that the same size compares equal.
 */
const SCALE_DECIMALS = 4;

/**
 * The part of the emphasis this layer itself depends on: who has the floor
 * (the Hain and the Felder re-pack around them) and who is drawn bigger
 * (their tiles go on the speaking layer). It changes when the floor passes,
 * not on every sound; `key` lets a re-emission with the same people be
 * dropped before it renders anything.
 */
export interface Stress {
  floorKey: string;
  raisedKey: string;
  floor: ReadonlySet<string>;
  raised: ReadonlySet<string>;
}

/** The Felder's speaking wall as drawn: who, how big, as one key. */
export interface FieldGroup {
  key: string;
  members: readonly string[];
  weights: ReadonlyMap<string, number>;
}

const NO_GROUP: FieldGroup = { key: "", members: [], weights: new Map() };

const NO_STRESS: Stress = {
  floorKey: "",
  raisedKey: "",
  floor: new Set(),
  raised: new Set(),
};

function stressOf(frame: EmphasisFrame): Stress {
  const floor = [...frame.turn].sort();
  const raised = [...frame.people]
    .flatMap(([id, e]) => (e.level > 0 ? [id] : []))
    .sort();
  return {
    floorKey: floor.join(","),
    raisedKey: raised.join(","),
    floor: new Set(floor),
    raised: new Set(raised),
  };
}

/**
 * Whether a new stress changes anything this view draws. The Kreis reads
 * only who is raised (their layer); the Hain and the Felder only who has
 * the floor (their packing, their order, their layer).
 */
function sameStressFor(view: string, a: Stress, b: Stress): boolean {
  // The subdivided Felder follow the conversation group, not the floor.
  if (view === "felder-split") return true;
  return view === "kreis"
    ? a.raisedKey === b.raisedKey
    : a.floorKey === b.floorKey;
}

/**
 * The speaker emphasis of one stage (B15): who is drawn bigger, from the
 * conversation rather than the microphone.
 *
 * `speaking$` used to be part of every seat, so each sound re-rendered the
 * layer, bumped the grid's generation and re-planned the stage — about 90
 * times a minute in a scripted group conversation. It is read here instead,
 * run through `speakerEmphasis$`, and split two ways: every form's size goes
 * straight to the tiles through the emphasis store, and the layer gets back
 * only what it arranges by — the floor and the raised forms (`stress`), and
 * the Felder's conversation group (`fieldGroup`) — which change when the
 * floor passes, not on every sound.
 */
export function useStageEmphasis(
  tiles: readonly GridTileViewModel[],
  {
    view,
    sharing,
    pinned,
    growCap,
  }: {
    view: string;
    sharing: boolean;
    pinned: ReadonlySet<string>;
    /** How far a form may grow where the arrangement stands now. */
    growCap: number;
  },
): {
  /** Every tile's microphone, shared: one subscription per microphone. */
  speaking$: Observable<ReadonlyMap<string, boolean>>;
  stress: Stress;
  fieldGroup: FieldGroup;
} {
  /*
   * Keyed by the tiles' ids, not by the array: upstream hands over a new
   * `grid` array whenever its own speaker sorting re-bins somebody, with
   * the same tiles in the same places (`TileStore` keeps them stationary).
   */
  const tileIds = tiles.map((tile) => tile.id).join("\n");
  const speaking$ = useMemo(
    (): Observable<ReadonlyMap<string, boolean>> =>
      tiles.length === 0
        ? of(new Map())
        : combineLatest(
            tiles.map((tile) =>
              tile.media$.pipe(
                switchMap((media) =>
                  media.speaking$.pipe(
                    map((speaking) => [media.id, speaking] as const),
                  ),
                ),
              ),
            ),
          ).pipe(
            map((entries) => new Map(entries)),
            // The emphasis, the group and the Kreis's centre listen to the
            // same microphones: one subscription each, not one per reader.
            shareReplay({ bufferSize: 1, refCount: true }),
          ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tileIds],
  );
  const pinned$ = useObservable(
    (inputs$) => inputs$.pipe(map(([p]) => p)),
    [pinned],
  );
  const emphasisStore = use(OrisoShapesContext).emphasis;
  /*
   * As much emphasis as this device can afford (`emphasisLoad.ts`): none
   * at all while nobody can see the page, and simpler, down to the
   * outline alone, when the page keeps blocking.
   */
  const level = useObservableEagerState(useInitial(() => pageEmphasisLevel$()));
  const visible = useObservableEagerState(useInitial(() => pageVisible$()));
  const emphasisParams = useMemo(
    () => paramsForLevel(level, EMPHASIS_DEFAULTS),
    [level],
  );
  const [stress, setStress] = useState<Stress>(NO_STRESS);
  /** The arrangement's room for growth, read when publishing. */
  const growCapNow = useRef(growCap);
  const emphasisMemory = useRef<EmphasisMemory>({ state: INITIAL_EMPHASIS });
  const lastFrame = useRef<EmphasisFrame | null>(null);
  const growFactor = useRef(emphasisParams.growFactor);
  growFactor.current = emphasisParams.growFactor;
  const publishForms = useCallback(
    (frame: EmphasisFrame, instant = false): void => {
      const grow = Math.min(growFactor.current, growCapNow.current);
      emphasisStore.publish(
        new Map(
          [...frame.people].map(([id, e]) => [
            id,
            {
              scale: Number((1 + (grow - 1) * e.level).toFixed(SCALE_DECIMALS)),
              durationMs: instant ? 0 : e.durationMs,
            },
          ]),
        ),
      );
    },
    [emphasisStore],
  );
  /*
   * Compared here rather than in a `setStress` updater: an updater that
   * returns the old state still runs this layer once before React bails
   * out, and that is every sound again.
   */
  const viewNow = useRef<string>(view);
  viewNow.current = sharing
    ? "share"
    : view === "felder" && splitsInto(tiles.length)
      ? "felder-split"
      : view;
  const stressNow = useRef(stress);
  /** Back from hidden: the first frame jumps rather than animating. */
  const resumed = useRef(false);
  useEffect(() => {
    if (!visible) {
      resumed.current = true;
      return;
    }
    const sub = speakerEmphasis$(speaking$, pinned$, {
      params: emphasisParams,
      memory: emphasisMemory.current,
    }).subscribe((frame) => {
      lastFrame.current = frame;
      publishForms(frame, resumed.current);
      resumed.current = false;
      const next = stressOf(frame);
      if (sameStressFor(viewNow.current, stressNow.current, next)) return;
      stressNow.current = next;
      setStress(next);
    });
    return (): void => sub.unsubscribe();
  }, [speaking$, pinned$, publishForms, emphasisParams, visible]);
  /*
   * The Felder's conversation group (`conversationGroup.ts`): who stands
   * in the speaking wall, and how big. Only while the subdivided Felder
   * are shown, the page is visible and the device is not straining
   * (`outline` gives everybody an equal field); the layer re-renders
   * when the group or a drawn weight changes, not when a share drifts.
   */
  const subdividedFelder =
    view === "felder" && !sharing && splitsInto(tiles.length);
  const groupMemory = useRef<GroupMemory>({ state: INITIAL_GROUP });
  const [fieldGroup, setFieldGroup] = useState<FieldGroup>(NO_GROUP);
  const fieldGroupNow = useRef(fieldGroup);
  useEffect(() => {
    if (!subdividedFelder || !visible || level === "outline") {
      if (fieldGroupNow.current !== NO_GROUP) {
        fieldGroupNow.current = NO_GROUP;
        setFieldGroup(NO_GROUP);
      }
      return;
    }
    const sub = conversationGroup$(speaking$, {
      memory: groupMemory.current,
    }).subscribe((state) => {
      const prev = fieldGroupNow.current;
      const weights = settleWeights(
        prev.weights,
        memberWeights(state, GROUP_DEFAULTS),
        GROUP_DEFAULTS,
      );
      const key = state.members
        .map((id) => `${id}:${weights.get(id)}`)
        .join(",");
      if (key === prev.key) return;
      const next = { key, members: state.members, weights };
      fieldGroupNow.current = next;
      setFieldGroup(next);
    });
    return (): void => sub.unsubscribe();
  }, [subdividedFelder, visible, level, speaking$]);

  // A view that reads the other half starts from the latest frame.
  useEffect(() => {
    if (!lastFrame.current) return;
    stressNow.current = stressOf(lastFrame.current);
    setStress(stressNow.current);
  }, [view]);
  useEffect(
    () => (): void => emphasisStore.publish(new Map()),
    [emphasisStore],
  );
  useEffect(() => {
    if (growCapNow.current === growCap) return;
    growCapNow.current = growCap;
    if (lastFrame.current) publishForms(lastFrame.current);
  }, [growCap, publishForms]);

  return { speaking$, stress, fieldGroup };
}
