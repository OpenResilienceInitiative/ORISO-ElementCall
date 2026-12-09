/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type FC,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useObservable, useObservableEagerState } from "observable-hooks";
import { useTranslation } from "react-i18next";
import {
  type Observable,
  combineLatest,
  distinctUntilChanged,
  map,
  of,
  switchMap,
} from "rxjs";

import { type GridLayout as GridLayoutModel } from "../state/layout-types.ts";
import { type GridTileViewModel } from "../state/TileViewModel.ts";
import styles from "./OrisoGroveLayout.module.css";
import { useInitial } from "../useInitial";
import { type CallLayout } from "./CallLayout";
import {
  type DragCallback,
  SPEAKING_LAYER,
  useUpdateLayout,
  useVisibleTiles,
} from "./Grid";
import {
  groveBox,
  haloRoomFor,
  ownShape,
  packShapes,
  pairShapes,
} from "../oriso/layout";
import { orderForFelder, splitsInto } from "../oriso/felder";
import {
  OrisoShapesContext,
  usePublishOrisoShapes,
} from "../oriso/useOrisoShape";
import { useOrisoPins, useOrisoView } from "../oriso/useOrisoView";
import { type KreisPlan, kreisNames, kreisPlan } from "../oriso/kreis";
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
  groupFields,
  memberWeights,
  settleWeights,
} from "../oriso/conversationGroup";
import {
  emphasisLevel$,
  pageVisible$,
  paramsForLevel,
} from "../oriso/emphasisLoad";
import { shownNameOnStage, useOrisoStage } from "../oriso/useOrisoIdentities";
import { trioShapes } from "../oriso/trio";
import { useMediaQuery } from "../useMediaQuery";
import { kachelSize, orderForKacheln } from "../oriso/kacheln";
import { KreisCentre } from "../oriso/KreisCentre";
import {
  FIELD_RADIUS,
  NAME_MAX,
  NAME_MAX_PHONE,
  nameSideFor,
  type TileShape,
} from "../oriso/shape";
import {
  type SpotlightSide,
  stageBesideSpotlight,
} from "../oriso/spotlightRoom";

/** A speaker's share of the grove, relative to a quiet participant's 1. */
export const SPEAKING_WEIGHT = 1.6;

/** The handoff's gutter between fields. */
export const FIELD_GUTTER = 6;

/**
 * How much of a field the animal fills.
 *
 * The handoff's 0.56 of the field's smaller side. A field is a rectangle and
 * can be very wide; sizing the animal off the whole cell filled it corner to
 * corner and left no room for the name capsule under it.
 */
export const FIELD_FACE_SHARE = 0.56;

/** The fixed field beyond eight people, when the surface starts scrolling. */
export const FIELD_MIN_WIDTH = 220;
export const FIELD_ASPECT = 4 / 3;

interface Placed {
  id: string;
  mediaId: string;
  model: GridTileViewModel;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: TileShape;
  /*
   * Carried through to the slot, because a speaking form paints OUTSIDE its
   * own tile: the halo reaches `HALO_ROOM_PX` past it and the rise moves it
   * four pixels further. The grove packs its shapes until they abut, so with
   * every tile on one layer a later quiet neighbour painted over the lit-up
   * one — exactly where the two forms touch, which is where the halo is
   * doing its work.
   */
  speaking: boolean;
}

/** What the engine needs to know about one person, and nothing more. */
interface Seat {
  model: GridTileViewModel;
  /**
   * The media's own id, which is what a shape is published under.
   *
   * Not the user id: a Matrix user can be in the same call from two devices,
   * and then two tiles share a user id. Keying the shape channel by user
   * handed both of them whichever form was written last — duplicate geometry
   * in the grove, and in the Einzelgespräch both halves taking the second
   * half's clip path. The inherited IDENTITY is still looked up by user id,
   * because that is per person; the FORM is per tile.
   */
  mediaId: string;
  /**
   * What the silhouette is seeded from.
   *
   * The displayed name, as the prototype does it, so "ruhiger Fuchs 432"
   * arrives as the same slightly lopsided form on every client and in the
   * handoff's own screenshots. The user id is the fallback for a member whose
   * name has not arrived yet — without it everybody nameless would share one
   * shape, and the packer would stack them.
   */
  seed: string;
  /**
   * Has the floor (`EmphasisFrame.turn`): speaking for longer than the
   * delay, or the last one who did while nobody does. Not the microphone's
   * own flag, which changes on every "mhm" (B15).
   */
  floor: boolean;
  /**
   * Drawn bigger than a listener right now: the floor, the remembered
   * speakers, the pinned. Such a form paints past its own tile.
   */
  raised: boolean;
  /** For the Kreis's centre, which names whoever is speaking. */
  userId: string;
  displayName: string;
  /**
   * What the name's capsule carries beside the name: a raised hand, a muted
   * microphone (`kreisNames` leaves room for it).
   */
  handRaised: boolean;
  muted: boolean;
  /** "Anheften — bleibt groß", this person's own choice. */
  pinned: boolean;
}

/**
 * The part of the emphasis this layer itself depends on: who has the floor
 * (the Hain and the Felder re-pack around them) and who is drawn bigger
 * (their tiles go on the speaking layer). It changes when the floor passes,
 * not on every sound; `key` lets a re-emission with the same people be
 * dropped before it renders anything.
 */
interface Stress {
  floorKey: string;
  raisedKey: string;
  floor: ReadonlySet<string>;
  raised: ReadonlySet<string>;
}

/** The Felder's speaking wall as drawn: who, how big, as one key. */
interface FieldGroup {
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
 * The Kreis's centre, naming whoever the microphones say is speaking.
 *
 * It listens for itself, so that a sound re-renders the disc and nothing
 * else: the layer around it renders on the floor passing (`Stress`).
 */
const KreisCentreLive: FC<{
  plan: KreisPlan["centre"];
  tiles: readonly GridTileViewModel[];
}> = ({ plan, tiles }) => {
  const speaker$ = useMemo(
    () =>
      tiles.length === 0
        ? of(undefined)
        : combineLatest(
            tiles.map((tile) =>
              tile.media$.pipe(
                switchMap((media) =>
                  combineLatest([media.speaking$, media.displayName$]).pipe(
                    map(([speaking, displayName]) =>
                      speaking
                        ? { userId: media.userId, displayName }
                        : undefined,
                    ),
                  ),
                ),
              ),
            ),
          ).pipe(
            map((all) => all.find((s) => s !== undefined)),
            distinctUntilChanged(
              (a, b) =>
                a?.userId === b?.userId && a?.displayName === b?.displayName,
            ),
          ),
    [tiles],
  );
  const speaker = useObservableEagerState(speaker$);
  return <KreisCentre plan={plan} speaker={speaker} />;
};

/**
 * The grove, and the fields.
 *
 * One layout rather than two, because they differ only in where the slots go:
 * both arrange the same people, both hand the same tiles to the same grid,
 * and the view switcher moves between them without anything else changing.
 * Splitting them would mean two registry entries, two media types and two
 * cases in `layoutMedia$` for one decision the user makes with one button.
 *
 * Placement comes from the prototype's own functions, unchanged —
 * `packShapes` for the grove, `splitCells` for the fields. The slots this
 * renders are invisible: `Grid` measures them and springs the real tiles into
 * place, so the motion, the dragging and the spotlight all keep working.
 */
export const makeOrisoGroveLayout: CallLayout<GridLayoutModel> = ({
  minBounds$,
  spotlightAlignment$,
}) => ({
  scrollingOnTop: false,

  // The spotlight tile — a screen share — lives in the fixed layer, exactly
  // as it does upstream.
  fixed: function OrisoGroveFixed({ ref, model, Slot }): ReactNode {
    useUpdateLayout();
    const alignment = useObservableEagerState(
      useInitial(() =>
        spotlightAlignment$.pipe(
          distinctUntilChanged(
            (a1, a2) => a1.block === a2.block && a1.inline === a2.inline,
          ),
        ),
      ),
    );

    const onDragSpotlight: DragCallback = useCallback(
      ({ xRatio, yRatio }) =>
        spotlightAlignment$.next({
          block: yRatio < 0.5 ? "start" : "end",
          inline: xRatio < 0.5 ? "start" : "end",
        }),
      [],
    );

    return (
      <div ref={ref} className={styles.fixed}>
        {model.spotlight && (
          <Slot
            className={styles.slot}
            id="spotlight"
            model={model.spotlight}
            onDrag={onDragSpotlight}
            data-block-alignment={alignment.block}
            data-inline-alignment={alignment.inline}
          />
        )}
      </div>
    );
  },

  scrolling: function OrisoGrove({ ref, model, Slot }): ReactNode {
    useUpdateLayout();
    useVisibleTiles(model.setVisibleTiles);
    const { width, height } = useObservableEagerState(minBounds$);
    const view = useOrisoView();
    const { pinned } = useOrisoPins();

    /*
     * The shared screen gets its band, and the people get the rest.
     *
     * It is drawn in the fixed layer above this one, pinned to a corner, so
     * packing the forms across the whole stage put somebody underneath it —
     * which is what the 22 October live test photographed. Only the BLOCK
     * half of the alignment is read: the band spans the full width, so
     * dragging the box from one corner to the other along the same edge
     * leaves the arrangement alone. See `spotlightRoom.ts`.
     */
    const spotlightBlock = useObservableEagerState(
      useInitial(() =>
        spotlightAlignment$.pipe(
          map((alignment) => alignment.block),
          distinctUntilChanged(),
        ),
      ),
    );
    const side: SpotlightSide =
      model.spotlight === undefined ? null : spotlightBlock;
    const stage = useMemo(
      () => stageBesideSpotlight(width, height, side),
      [width, height, side],
    );

    /*
     * Subscribed, not sampled.
     *
     * The first version read `media$.value` and `speaking$.value` straight
     * off the behaviors. That compiles and it reads correctly ONCE: nothing
     * re-renders this layer when somebody starts speaking, because speaking
     * changes inside a MediaViewModel and leaves the tile model alone. So the
     * grove never re-packed and the speaker never grew — the one piece of
     * motion this arrangement has. The same went for a display name arriving
     * late, which is what the silhouette is seeded from.
     *
     * A hook per tile is not available in a loop of changing length, so the
     * whole seat list is one observable instead, rebuilt only when the set of
     * tiles changes. `combineLatest` over behaviors emits synchronously on
     * subscribe, so the eager read still has a value on the first render.
     */
    const tiles = model.grid;
    const seats$ = useMemo(
      () =>
        tiles.length === 0
          ? of<Seat[]>([])
          : combineLatest(
              tiles.map((tile) =>
                tile.media$.pipe(
                  switchMap((media) =>
                    combineLatest([
                      media.displayName$,
                      media.handRaised$,
                      media.audioEnabled$,
                      "locallyMuted$" in media
                        ? media.locallyMuted$
                        : of(false),
                    ]).pipe(
                      map(
                        ([
                          displayName,
                          handRaised,
                          audioEnabled,
                          locallyMuted,
                        ]): Omit<Seat, "pinned" | "floor" | "raised"> => ({
                          model: tile,
                          mediaId: media.id,
                          seed: displayName || media.userId,
                          userId: media.userId,
                          displayName,
                          handRaised: handRaised !== null,
                          // GridTile's `data-muted`: the icon the capsule shows.
                          muted: locallyMuted || !audioEnabled,
                        }),
                      ),
                    ),
                  ),
                ),
              ),
            ),
      [tiles],
    );
    const unpinned = useObservableEagerState(seats$);

    /*
     * Who is drawn bigger, from the conversation rather than the microphone.
     *
     * `speaking$` used to be part of every seat, so each sound re-rendered
     * this layer, bumped the grid's generation and re-planned the stage —
     * about 90 times a minute in a scripted group conversation (B15). It is
     * now read here, run through `speakerEmphasis$`, and split two ways:
     * every form's size goes straight to the tiles through the emphasis
     * store, and this layer re-renders only when the floor passes or
     * somebody joins or leaves the remembered speakers.
     */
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
            ).pipe(map((entries) => new Map(entries))),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [tileIds],
    );
    const pinned$ = useObservable(
      (inputs$) => inputs$.pipe(map(([p]) => p as ReadonlySet<string>)),
      [pinned],
    );
    const emphasisStore = use(OrisoShapesContext).emphasis;
    /*
     * As much emphasis as this device can afford (`emphasisLoad.ts`): none
     * at all while nobody can see the page, and simpler, down to the
     * outline alone, when the page keeps blocking.
     */
    const level = useObservableEagerState(useInitial(() => emphasisLevel$()));
    const visible = useObservableEagerState(useInitial(() => pageVisible$()));
    const emphasisParams = useMemo(
      () => paramsForLevel(level, EMPHASIS_DEFAULTS),
      [level],
    );
    const [stress, setStress] = useState<Stress>(NO_STRESS);
    /** The Kreis's growth cap, read when publishing (see `kreis` below). */
    const growCap = useRef(1);
    const emphasisMemory = useRef<EmphasisMemory>({ state: INITIAL_EMPHASIS });
    const lastFrame = useRef<EmphasisFrame | null>(null);
    const growFactor = useRef(emphasisParams.growFactor);
    growFactor.current = emphasisParams.growFactor;
    const publishForms = useCallback(
      (frame: EmphasisFrame, instant = false): void => {
        const grow = Math.min(growFactor.current, growCap.current);
        emphasisStore.publish(
          new Map(
            [...frame.people].map(([id, e]) => [
              id,
              {
                scale: Number((1 + (grow - 1) * e.level).toFixed(4)),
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
    viewNow.current =
      view === "felder" && splitsInto(tiles.length) ? "felder-split" : view;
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
    const subdividedFelder = view === "felder" && splitsInto(tiles.length);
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

    const seats: Seat[] = useMemo(
      () =>
        unpinned.map((seat) => ({
          ...seat,
          pinned: pinned.has(seat.mediaId),
          floor: stress.floor.has(seat.mediaId),
          raised: stress.raised.has(seat.mediaId),
        })),
      [unpinned, pinned, stress],
    );
    // Somebody with the floor or pinned stays big.
    const weightOf = (seat: Seat): number =>
      seat.floor || seat.pinned ? SPEAKING_WEIGHT : 1;

    const scrolls =
      view === "kacheln" || (view === "felder" && !splitsInto(seats.length));

    // What the arrangement actually depends on, as one value. `seats` is
    // rebuilt on every render, so it cannot be a dependency itself; this is
    // the alternative to re-running a 240-pass relaxation every frame.
    // The Kreis does not depend on who speaks at all (`reserve` below).
    // The Felder follow the conversation group and the pinned instead.
    const signature = `${view}:${stage.width}x${stage.height}+${
      stage.offsetY
    }:${seats
      .map((s) =>
        view === "kreis"
          ? `${s.mediaId}|${s.seed}`
          : view === "felder"
            ? `${s.mediaId}|${s.seed}|${s.pinned ? 1 : 0}`
            : `${s.mediaId}|${s.seed}|${s.floor ? 1 : 0}|${s.pinned ? 1 : 0}`,
      )
      .join(",")}${view === "felder" ? `:${fieldGroup.key}` : ""}`;

    /*
     * S6, design 2a: the room's sound in the middle, everybody around it.
     *
     * Planned once per stage and head count, with the room kept for one form
     * grown by the emphasis. The growth itself is the form's own `scale`
     * (`OrisoFace`), animated by the compositor; nothing here runs again
     * when somebody speaks (B15).
     */
    const kreis: KreisPlan | null = useMemo(
      () =>
        view === "kreis"
          ? kreisPlan(seats.length, stage, new Set(), {
              emphasis: EMPHASIS_DEFAULTS.growFactor,
              reserve: true,
            })
          : null,
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [view, seats.length, stage.width, stage.height, stage.offsetY],
    );
    /*
     * Forms grow only where the arrangement kept room for it, and never
     * while a screen is shared: there the people sit beside the screen and
     * the product owner wants the outline alone (B11/B15, 8 Dec 2026).
     */
    const cap = model.spotlight === undefined ? (kreis?.grow ?? 1) : 1;
    useEffect(() => {
      if (growCap.current === cap) return;
      growCap.current = cap;
      if (lastFrame.current) publishForms(lastFrame.current);
    }, [cap, publishForms]);

    const placed: Placed[] = useMemo(() => {
      if (seats.length === 0) return [];

      if (kreis !== null) {
        return kreis.seats.map((spot, i) => {
          const shape = ownShape(seats[i].seed);
          return {
            id: seats[i].model.id,
            mediaId: seats[i].mediaId,
            model: seats[i].model,
            x: spot.x,
            y: spot.y,
            width: spot.size,
            height: spot.size,
            shape: { radius: shape.blob, tilt: Number(shape.tilt) },
            speaking: seats[i].raised,
          };
        });
      }

      if (view === "hain") {
        /*
         * Two people are not a packing problem, and `packShapes` treats them
         * as one: with two shapes the relaxation has nothing to relax
         * against and buries 31.2% of one behind the other — measured, and
         * pinned in `layout.test.ts`. The count arises whenever a screen
         * share takes the Einzelgespräch away from a two-person call, or
         * when somebody simply picks the Kreis at two.
         *
         * So the positions come from the fields' own division, with the
         * grove's forms inscribed in them. Design decided this on
         * 2026-10-17. Three have their own placement below (T4); five and
         * six still overlap and are left to the prototype's packing until
         * that has its own answer.
         */
        if (seats.length === 2) {
          const room = Math.round(haloRoomFor(stage.width, stage.height));
          return pairShapes(
            seats.map((s) => s.seed),
            {
              x: room,
              y: stage.offsetY + room,
              w: Math.max(0, stage.width - 2 * room),
              h: Math.max(0, stage.height - 2 * room),
            },
            seats.map(weightOf),
          ).map((spot, i) => ({
            id: seats[i].model.id,
            mediaId: seats[i].mediaId,
            model: seats[i].model,
            x: spot.x,
            y: spot.y,
            width: spot.size,
            height: spot.size,
            shape: { radius: spot.blob, tilt: Number(spot.tilt) },
            speaking: seats[i].floor || seats[i].pinned,
          }));
        }

        // The grove is built around a square, which is what the handoff
        // draws and what `packShapes` assumes. In a wide window it is
        // centred rather than stretched: stretching would turn every
        // organic form into an ellipse. Inset by the room a speaking halo
        // needs — see `groveBox`.
        const { box, offsetX, offsetY } = groveBox(stage.width, stage.height);
        // Three, the smallest group, stand together rather than burying one
        // another in the packing (T4, see `trioShapes`).
        const arrange = seats.length === 3 ? trioShapes : packShapes;
        return arrange(
          seats.map((s) => s.seed),
          box,
          seats.map(weightOf),
        ).map((spot, i) => ({
          id: seats[i].model.id,
          mediaId: seats[i].mediaId,
          model: seats[i].model,
          x: spot.x + offsetX,
          y: spot.y + offsetY + stage.offsetY,
          width: spot.size,
          height: spot.size,
          shape: { radius: spot.blob, tilt: Number(spot.tilt) },
          speaking: seats[i].floor || seats[i].pinned,
        }));
      }

      /*
       * The fields divide an INSET rectangle, for the grove's reason.
       *
       * An edge cell is only half a gutter from the stage edge — three
       * pixels — while a speaking form's halo paints `HALO_ROOM_PX` past its
       * tile and the rise moves it further. `.inRoom` clips horizontally, so
       * anybody along an outer edge lost most of their speaking signal. The
       * inset goes into the rectangle the fields divide, so every cell comes
       * back already inside it.
       *
       * Divided around the conversation group (B15): its members, and
       * whoever is pinned ("bleibt groß"), stand in the speaking wall sized
       * by their share; everybody else keeps an equal field beside it, in
       * their order. A fixed 2.6x for the floor was "I speak, you keep
       * quiet" and zoomed in and out hard.
       */
      const room = Math.round(haloRoomFor(stage.width, stage.height));
      const pinnedIds = seats.filter((s) => s.pinned).map((s) => s.mediaId);
      const members = [
        ...pinnedIds,
        ...fieldGroup.members.filter((id) => !pinnedIds.includes(id)),
      ].filter((id) => seats.some((s) => s.mediaId === id));
      const weights = new Map([
        ...pinnedIds.map((id) => [id, 1] as const),
        ...fieldGroup.weights,
      ]);
      const seatOf = new Map(seats.map((s) => [s.mediaId, s]));
      return groupFields(
        seats.map((s) => s.mediaId),
        members,
        weights,
        {
          x: room,
          y: stage.offsetY + room,
          w: Math.max(0, stage.width - 2 * room),
          h: Math.max(0, stage.height - 2 * room),
        },
        GROUP_DEFAULTS,
      ).map((cell) => {
        const seat = seatOf.get(cell.id)!;
        return {
          id: seat.model.id,
          mediaId: seat.mediaId,
          model: seat.model,
          x: cell.x + FIELD_GUTTER / 2,
          y: cell.y + FIELD_GUTTER / 2,
          width: Math.max(1, cell.w - FIELD_GUTTER),
          height: Math.max(1, cell.h - FIELD_GUTTER),
          shape: {
            radius: FIELD_RADIUS,
            tilt: 0,
            body: false,
            contentShare: FIELD_FACE_SHARE,
          },
          speaking: members.includes(seat.mediaId),
        };
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [signature, kreis]);

    // Beyond eight people the fields stop subdividing. Speakers move to the
    // top and everybody else keeps their order — a comparator that reshuffled
    // the quiet ones whenever somebody cleared their throat would make a room
    // of twenty unreadable. See `felder.ts`.
    const sheet = useMemo(
      () =>
        !scrolls
          ? []
          : view === "kacheln"
            ? orderForKacheln(seats, (s) => s.pinned)
            : orderForFelder(
                seats,
                seats.filter((s) => s.floor || s.pinned),
              ),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [scrolls, signature],
    );
    // The Kacheln's one tile size, fitted to the width; the Felder's sheet
    // keeps its fixed field.
    const room = Math.round(haloRoomFor(width, height));
    const kachel =
      view === "kacheln"
        ? kachelSize(seats.length, width - 2 * room, FIELD_GUTTER)
        : null;
    const sheetTile = kachel ?? {
      width: FIELD_MIN_WIDTH,
      height: Math.round(FIELD_MIN_WIDTH / FIELD_ASPECT),
    };

    // The same breakpoint as the capsule's phone cap in `MediaView.module.css`.
    const phone = useMediaQuery("(max-width: 550px)");
    // The names the capsules show, for `kreisNames`: a published identity
    // arriving re-runs the name layout.
    const { identities, enabled } = useOrisoStage();
    const { t } = useTranslation();
    const neutralName = t("oriso.participant_neutral");
    const shapes = useMemo(() => {
      const map = new Map<string, TileShape>();
      if (scrolls)
        for (const seat of sheet)
          map.set(seat.mediaId, {
            radius: FIELD_RADIUS,
            tilt: 0,
            body: false,
            contentShare: FIELD_FACE_SHARE,
          });
      else if (view === "kreis") {
        // The circle's names, laid out together so neighbours on a crowded
        // ring do not cover each other (#2233, 18 people). See `kreisNames`.
        // Measured as the capsule shows them: the published name rather than
        // a pseudonym's Matrix id, and the hand and microphone beside it.
        const seatOf = new Map(seats.map((s) => [s.mediaId, s]));
        const names = kreisNames(
          placed.map((p) => ({ x: p.x, y: p.y, size: p.width })),
          placed.map((p) => {
            const s = seatOf.get(p.mediaId);
            return s === undefined
              ? ""
              : shownNameOnStage(
                  { identities, enabled },
                  s.userId,
                  s.displayName,
                  neutralName,
                );
          }),
          stage.width,
          phone ? NAME_MAX_PHONE : NAME_MAX,
          (x, w) => nameSideFor(x, w, stage.width, phone),
          placed.map((p) => {
            const s = seatOf.get(p.mediaId);
            return s && { hand: s.handRaised, muted: s.muted };
          }),
        );
        placed.forEach((p, i) =>
          map.set(p.mediaId, {
            ...p.shape,
            nameSide: names[i].side,
            ...(names[i].max < (phone ? NAME_MAX_PHONE : NAME_MAX)
              ? { nameMax: names[i].max }
              : {}),
          }),
        );
      } else
        for (const p of placed)
          map.set(
            p.mediaId,
            // The grove's forms are small, and their capsules may be wider
            // than they are: centred, or hung inward near the stage's edge.
            view === "hain"
              ? {
                  ...p.shape,
                  nameSide: nameSideFor(p.x, p.width, stage.width, phone),
                }
              : p.shape,
          );
      return map;
    }, [
      scrolls,
      sheet,
      placed,
      seats,
      view,
      stage.width,
      phone,
      identities,
      enabled,
      neutralName,
    ]);
    usePublishOrisoShapes(shapes);

    if (scrolls)
      return (
        <div
          ref={ref}
          className={styles.sheet}
          data-testid="oriso-grove"
          data-view={view}
          data-mode="scroll"
          style={
            {
              "--oriso-field-gutter": `${FIELD_GUTTER}px`,
              // The sheet pads rather than insets; see the stylesheet.
              "--oriso-halo-room": `${Math.round(haloRoomFor(width, height))}px`,
              /*
               * And the shared screen's band is padding here too.
               *
               * This branch has no rectangle to take the band out of — the
               * sheet is a flex wrap that scrolls — so the room is added to
               * the edge the box is pinned to. The halo's own padding stays
               * on all four sides underneath it; see the stylesheet.
               */
              "--oriso-spotlight-room-start": `${
                side === "start" ? height - stage.height : 0
              }px`,
              "--oriso-spotlight-room-end": `${
                side === "end" ? height - stage.height : 0
              }px`,
            } as never
          }
        >
          {sheet.map((seat) => (
            <Slot
              key={seat.model.id}
              className={styles.slot}
              id={seat.model.id}
              model={seat.model}
              layer={seat.floor || seat.pinned ? SPEAKING_LAYER : undefined}
              style={{
                inlineSize: sheetTile.width,
                blockSize: sheetTile.height,
              }}
            />
          ))}
        </div>
      );

    // The centre is left out where the stage is too small for it
    // (`KREIS_CENTRE_MIN`); it comes from the same plan as the seats.
    return (
      <div
        ref={ref}
        className={styles.stage}
        data-testid="oriso-grove"
        data-view={view}
        data-mode="split"
        style={{ width, height }}
      >
        {kreis?.indicator && (
          <KreisCentreLive plan={kreis.centre} tiles={tiles} />
        )}
        {/*
         * Top to bottom, so that a form further down paints later. A name
         * capsule sits at its form's top and may be wider than the form; a
         * neighbour BELOW does not reach up there, a neighbour beside it
         * used to — and painted over the name ("Susanne P. · Berateri").
         * Each tile is its own stacking context, so the capsule cannot be
         * lifted out of it; the order is what decides.
         */}
        {(view === "hain" || view === "kreis"
          ? [...placed].sort((a, b) => a.y - b.y)
          : placed
        ).map((p) => (
          <Slot
            key={p.id}
            className={styles.slot}
            id={p.id}
            model={p.model}
            layer={p.speaking ? SPEAKING_LAYER : undefined}
            style={{
              position: "absolute",
              insetInlineStart: p.x,
              insetBlockStart: p.y,
              inlineSize: p.width,
              blockSize: p.height,
            }}
          />
        ))}
      </div>
    );
  },
});
