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
import { SPEAKING_LAYER, useUpdateLayout, useVisibleTiles } from "./Grid";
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
import { type KreisPlan, kreisPlan } from "../oriso/kreis";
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
  pageEmphasisLevel$,
  pageVisible$,
  paramsForLevel,
} from "../oriso/emphasisLoad";
import {
  besideLabel,
  fieldLabels,
  groveLabels,
  kreisLabels,
  type LabelStatus,
  type NameLabel,
} from "../oriso/nameLabels";
import { NAME_SCALE, useNameSize } from "../oriso/nameSize";
import { shownNameOnStage, useOrisoStage } from "../oriso/useOrisoIdentities";
import { trioShapes } from "../oriso/trio";
import { kachelSize, orderForKacheln } from "../oriso/kacheln";
import { KreisCentre } from "../oriso/KreisCentre";
import { FIELD_RADIUS, type TileShape } from "../oriso/shape";
import { type ShareName, sharePlan } from "../oriso/shareLayout";
import { EMPTY_SHARE_ORDER, nextShareOrder } from "../oriso/shareOrder";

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
  /** Beside a shared screen (B11): where the name goes, and its room. */
  shareName?: ShareName;
  nameRoom?: number;
}

/**
 * Whether a shared screen takes the stage itself (B11): in every group view,
 * whoever shares, the screen as big as the window allows and the people in a
 * fixed raster of places around it (`sharePlan`). When the share ends each
 * view comes back as it was. Today's spotlight (screen left, people on the
 * right) is untouched and one click away.
 */
export function shareOnStage(spotlight: unknown): boolean {
  return spotlight !== undefined;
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
   * microphone (`nameLabels` leaves room for it).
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
}) => ({
  scrollingOnTop: false,

  // B11: a shared screen is drawn in the scrolling layer, with the people,
  // from the same plan as their places (`sharePlan`), so the fixed layer is
  // empty. Composited over the whole stage, a full-size screen here was
  // blended again for every camera frame underneath (+19 points of a core
  // in the B6 rig).
  fixed: function OrisoGroveFixed({ ref }): ReactNode {
    useUpdateLayout();
    return <div ref={ref} className={styles.fixed} />;
  },

  scrolling: function OrisoGrove({ ref, model, Slot }): ReactNode {
    useUpdateLayout();
    useVisibleTiles(model.setVisibleTiles);
    const { width, height } = useObservableEagerState(minBounds$);
    const view = useOrisoView();
    const { pinned } = useOrisoPins();

    /*
     * B11: a shared screen is drawn on the stage itself, from the same plan
     * as the people (`sharePlan`), so no band is kept for it any more.
     */
    const sharing = shareOnStage(model.spotlight);
    const stage = useMemo(
      () => ({ width, height, offsetY: 0 }),
      [width, height],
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
    const level = useObservableEagerState(
      useInitial(() => pageEmphasisLevel$()),
    );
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

    /*
     * B11: who gets the places beside a shared screen. Everybody keeps the
     * place they have; only somebody speaking or with a raised hand who is in
     * "+N" comes in, taking the place of whoever was quiet longest
     * (`nextShareOrder`). The places do not depend on the order, so the plan
     * is made from the count alone.
     */
    const sharedPlan = useMemo(
      () => (sharing ? sharePlan(seats.length, stage, view) : null),
      [sharing, seats.length, stage, view],
    );
    const shownCount =
      sharedPlan === null
        ? seats.length
        : sharedPlan.shown.filter(Boolean).length;
    const [shareOrder, setShareOrder] = useState(EMPTY_SHARE_ORDER);
    const nextOrder = sharing
      ? nextShareOrder(
          shareOrder,
          seats.map((s) => ({
            id: s.mediaId,
            // The floor, not the microphone: an "mhm" from "+N" does not
            // move anybody beside the screen (B15).
            speaking: s.floor,
            hand: s.handRaised,
          })),
          shownCount,
        )
      : EMPTY_SHARE_ORDER;
    // Derived state, adjusted while rendering: the next render reads it.
    if (nextOrder !== shareOrder) setShareOrder(nextOrder);
    const ordered = useMemo(() => {
      if (!sharing) return seats;
      const byId = new Map(seats.map((s) => [s.mediaId, s]));
      return nextOrder.order.flatMap((id) => byId.get(id) ?? []);
    }, [sharing, seats, nextOrder]);
    // Somebody with the floor or pinned stays big.
    const weightOf = (seat: Seat): number =>
      seat.floor || seat.pinned ? SPEAKING_WEIGHT : 1;

    const scrolls =
      !sharing &&
      (view === "kacheln" || (view === "felder" && !splitsInto(seats.length)));

    // What the arrangement actually depends on, as one value. `seats` is
    // rebuilt on every render, so it cannot be a dependency itself; this is
    // the alternative to re-running a 240-pass relaxation every frame.
    //
    // What each view reads of a seat (B15): the Kreis only who is there
    // (`reserve` below), the shared screen only the order, the subdivided
    // Felder the conversation group and the pinned, the scrolling sheet and
    // the Hain the floor and the pinned.
    const seatKey = (s: Seat): string =>
      sharing || view === "kreis"
        ? `${s.mediaId}|${s.seed}`
        : view === "felder" && !scrolls
          ? `${s.mediaId}|${s.seed}|${s.pinned ? 1 : 0}`
          : `${s.mediaId}|${s.seed}|${s.floor ? 1 : 0}|${s.pinned ? 1 : 0}`;
    const signature = `${view}:${sharing ? "screen" : ""}:${stage.width}x${
      stage.height
    }+${stage.offsetY}:${(sharing ? ordered : seats).map(seatKey).join(",")}${
      view === "felder" && !scrolls && !sharing ? `:${fieldGroup.key}` : ""
    }`;

    /*
     * S6, design 2a: the room's sound in the middle, everybody around it.
     *
     * Planned once per stage and head count, with the room kept for the
     * grown forms. The growth itself is the form's own `scale`
     * (`OrisoFace`), animated by the compositor; nothing here runs again
     * when somebody speaks (B15). Not while a screen is shared: then the
     * people sit beside it (`sharePlan`).
     */
    const kreis: KreisPlan | null = useMemo(
      () =>
        view === "kreis" && !sharing
          ? kreisPlan(seats.length, stage, new Set(), {
              emphasis: EMPHASIS_DEFAULTS.growFactor,
              reserve: true,
            })
          : null,
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [view, sharing, seats.length, stage.width, stage.height, stage.offsetY],
    );
    /*
     * Forms grow only where the arrangement kept room for it, and never
     * while a screen is shared: there the people sit beside the screen and
     * the product owner wants the outline alone (B11/B15, 8 Dec 2026).
     */
    const cap = sharing ? 1 : (kreis?.grow ?? 1);
    useEffect(() => {
      if (growCap.current === cap) return;
      growCap.current = cap;
      if (lastFrame.current) publishForms(lastFrame.current);
    }, [cap, publishForms]);

    const placed: Placed[] = useMemo(() => {
      if (seats.length === 0) return [];

      if (sharedPlan !== null) {
        /*
         * B11: the shared screen first, the people in a strip beside it,
         * round or rectangular as the view draws them (see `sharePlan`). Who
         * has no place gets no tile and is counted in the "+N" mark.
         */
        const forms = sharedPlan.look === "forms";
        return sharedPlan.seats.flatMap((spot, i) => {
          if (!sharedPlan.shown[i]) return [];
          const seat = ordered[i];
          const shape = ownShape(seat.seed);
          return {
            id: seat.model.id,
            mediaId: seat.mediaId,
            model: seat.model,
            x: spot.x,
            y: spot.y,
            width: spot.width,
            height: spot.height,
            shape: forms
              ? { radius: shape.blob, tilt: Number(shape.tilt) }
              : {
                  radius: FIELD_RADIUS,
                  tilt: 0,
                  body: false,
                  contentShare: FIELD_FACE_SHARE,
                },
            speaking: seat.floor || seat.pinned,
            shareName: spot.name,
            nameRoom: spot.nameRoom,
          };
        });
      }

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
       * quiet" and zoomed in and out hard. Returned in seat order, so the
       * page's reading and tab order stay put when the wall changes.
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
      const cellOf = new Map(
        groupFields(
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
        ).map((cell) => [cell.id, cell]),
      );
      return seats.map((seat) => {
        const cell = cellOf.get(seat.mediaId)!;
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

    // The chosen name size (#245): bigger names need more room, so the
    // names are laid out at the size they are shown in.
    const [nameSize] = useNameSize();
    const scale = NAME_SCALE[nameSize];
    const { width: sheetWidth, height: sheetHeight } = sheetTile;
    // The names the capsules show, for `nameLabels`: a published identity
    // arriving re-runs the name layout.
    const { identities, enabled } = useOrisoStage();
    const { t } = useTranslation();
    const neutralName = t("oriso.participant_neutral");
    const shapes = useMemo(() => {
      /*
       * Where each name goes and how much of it shows (variant B, #245):
       * outside the Kreis, on the Hain's lower edge, at a field's lower
       * left. Measured as the capsule shows it — the published name rather
       * than a pseudonym's Matrix id — with the hand and microphone beside.
       */
      const seatOf = new Map(seats.map((s) => [s.mediaId, s]));
      const nameOf = (mediaId: string): string => {
        const s = seatOf.get(mediaId);
        return s === undefined
          ? ""
          : shownNameOnStage(
              { identities, enabled },
              s.userId,
              s.displayName,
              neutralName,
            );
      };
      const statusOf = (mediaId: string): LabelStatus | undefined => {
        const s = seatOf.get(mediaId);
        return s && { hand: s.handRaised, muted: s.muted };
      };
      const map = new Map<string, TileShape>();
      if (sharing) {
        // B11: on a form's lower edge, inside a rectangle, or beside a
        // list's small picture, as the view's look has it; one step for
        // each kind (#245).
        const group = (kind: string): Placed[] =>
          placed.filter((p) => p.shareName === kind);
        const labelsFor = (
          kind: string,
          fit: (ps: Placed[]) => NameLabel[],
        ): [string, NameLabel][] => {
          const ps = group(kind);
          const labels = fit(ps);
          return ps.map((p, i) => [p.mediaId, labels[i]]);
        };
        const label = new Map([
          ...labelsFor("bottom", (ps) =>
            groveLabels(
              ps,
              ps.map((p) => nameOf(p.mediaId)),
              scale,
              ps.map((p) => statusOf(p.mediaId)),
              stage.width,
            ),
          ),
          ...labelsFor("inside", (ps) =>
            fieldLabels(
              ps,
              ps.map((p) => nameOf(p.mediaId)),
              scale,
              ps.map((p) => statusOf(p.mediaId)),
            ),
          ),
          ...labelsFor("beside", (ps) =>
            ps.map((p) =>
              besideLabel(
                nameOf(p.mediaId),
                p.nameRoom ?? 0,
                scale,
                statusOf(p.mediaId),
              ),
            ),
          ),
        ]);
        for (const p of placed)
          map.set(p.mediaId, { ...p.shape, nameLabel: label.get(p.mediaId) });
      } else if (scrolls) {
        // Every field of the sheet is the same size; one step for all.
        const tile = { x: 0, y: 0, width: sheetWidth, height: sheetHeight };
        const labels = fieldLabels(
          sheet.map(() => tile),
          sheet.map((seat) => nameOf(seat.mediaId)),
          scale,
          sheet.map((seat) => statusOf(seat.mediaId)),
        );
        sheet.forEach((seat, i) =>
          map.set(seat.mediaId, {
            radius: FIELD_RADIUS,
            tilt: 0,
            body: false,
            contentShare: FIELD_FACE_SHARE,
            nameLabel: labels[i],
          }),
        );
      } else if (view === "kreis" || view === "hain") {
        const forms = placed.map((p) => ({
          x: p.x,
          y: p.y,
          width: p.width,
          height: p.height,
        }));
        const names = placed.map((p) => nameOf(p.mediaId));
        const status = placed.map((p) => statusOf(p.mediaId));
        const labels =
          view === "kreis"
            ? kreisLabels(
                forms,
                names,
                stage.width,
                scale,
                status,
                stage.offsetY + stage.height,
                stage.offsetY,
              )
            : groveLabels(forms, names, scale, status, stage.width);
        placed.forEach((p, i) =>
          map.set(p.mediaId, { ...p.shape, nameLabel: labels[i] }),
        );
      } else {
        // The split Felder differ in size; the narrowest sets the step.
        const labels = fieldLabels(
          placed,
          placed.map((p) => nameOf(p.mediaId)),
          scale,
          placed.map((p) => statusOf(p.mediaId)),
        );
        placed.forEach((p, i) =>
          map.set(p.mediaId, { ...p.shape, nameLabel: labels[i] }),
        );
      }
      return map;
    }, [
      sharing,
      scrolls,
      sheet,
      sheetWidth,
      sheetHeight,
      placed,
      seats,
      view,
      stage.width,
      stage.height,
      stage.offsetY,
      scale,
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
        data-oriso-share-stage={sharing ? "true" : undefined}
        style={{ width, height }}
      >
        {sharing && model.spotlight && sharedPlan !== null && (
          <Slot
            className={styles.screenSlot}
            id="spotlight"
            model={model.spotlight}
            data-oriso-share-stage="true"
            style={{
              position: "absolute",
              insetInlineStart: sharedPlan.screen.x,
              insetBlockStart: sharedPlan.screen.y,
              inlineSize: sharedPlan.screen.width,
              blockSize: sharedPlan.screen.height,
            }}
          />
        )}
        {sharedPlan?.more && (
          <div
            className={styles.shareMore}
            role="img"
            aria-label={t("oriso.share_more", { count: sharedPlan.more.count })}
            style={{
              insetInlineStart: sharedPlan.more.box.x,
              insetBlockStart: sharedPlan.more.box.y,
              inlineSize: sharedPlan.more.box.width,
              blockSize: sharedPlan.more.box.height,
            }}
          >
            +{sharedPlan.more.count}
          </div>
        )}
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
