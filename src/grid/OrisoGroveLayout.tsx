/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type ReactNode, useCallback, useMemo, useRef } from "react";
import { useObservableEagerState } from "observable-hooks";
import { useTranslation } from "react-i18next";
import { combineLatest, distinctUntilChanged, map, of, switchMap } from "rxjs";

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
  splitCells,
} from "../oriso/layout";
import { orderForFelder, splitsInto } from "../oriso/felder";
import { usePublishOrisoShapes } from "../oriso/useOrisoShape";
import { useOrisoPins, useOrisoView } from "../oriso/useOrisoView";
import { kreisPlan } from "../oriso/kreis";
import {
  besideLabel,
  fieldLabel,
  groveLabels,
  kreisLabels,
  type LabelStatus,
} from "../oriso/nameLabels";
import { NAME_SCALE, useNameSize } from "../oriso/nameSize";
import { shownNameOnStage, useOrisoStage } from "../oriso/useOrisoIdentities";
import { trioShapes } from "../oriso/trio";
import { kachelSize, orderForKacheln } from "../oriso/kacheln";
import { KreisCentre } from "../oriso/KreisCentre";
import { FIELD_RADIUS, type TileShape } from "../oriso/shape";
import { type ShareName, sharePlan, shareTight } from "../oriso/shareLayout";
import {
  type SpotlightSide,
  stageBesideSpotlight,
} from "../oriso/spotlightRoom";

/**
 * B11: beside a shared screen whoever speaks grows a little, in place: the
 * Kreis into the gap its places keep, the Hain's touching forms a little
 * less. Nobody moves.
 */
const SHARE_SPEAKER_GROW = { kreis: 1.25, hain: 1.15 } as const;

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
  speaking: boolean;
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
        {/*
         * B11: a shared screen is drawn in the scrolling layer, with the
         * people, from the same plan as their places. In this layer,
         * composited over the whole stage, a software compositor blended the
         * full-size screen again for every camera frame underneath (+19
         * points of a core in the B6 rig).
         */}
        {model.spotlight && !shareOnStage(model.spotlight) && (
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
    // B11: a shared screen is on the stage itself, so no band is kept for it.
    const sharing = shareOnStage(model.spotlight);
    const side: SpotlightSide =
      model.spotlight === undefined || sharing ? null : spotlightBlock;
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
                      media.speaking$,
                      media.handRaised$,
                      media.audioEnabled$,
                      "locallyMuted$" in media
                        ? media.locallyMuted$
                        : of(false),
                    ]).pipe(
                      map(
                        ([
                          displayName,
                          speaking,
                          handRaised,
                          audioEnabled,
                          locallyMuted,
                        ]): Omit<Seat, "pinned"> => ({
                          model: tile,
                          mediaId: media.id,
                          seed: displayName || media.userId,
                          speaking,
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
    const seats: Seat[] = useMemo(
      () =>
        unpinned.map((seat) => ({
          ...seat,
          pinned: pinned.has(seat.mediaId),
        })),
      [unpinned, pinned],
    );
    /*
     * B11, on a phone while a screen is shared: a raised hand first, then
     * whoever speaks, then who spoke last, so the places beside the screen
     * hold what is happening and the "+N" mark the quiet ones. On a desktop
     * every place stays put: the ring shows who speaks, nobody jumps.
     */
    const spokeAt = useRef(new Map<string, number>());
    const speakingIds = seats
      .filter((s) => s.speaking)
      .map((s) => s.mediaId)
      .join(",");
    const lastSpoke = useMemo(() => {
      const now = Date.now();
      for (const id of speakingIds.split(","))
        if (id !== "") spokeAt.current.set(id, now);
      return new Map(spokeAt.current);
    }, [speakingIds]);
    const tightShare = sharing && shareTight(stage);
    const ordered = useMemo(
      () =>
        tightShare
          ? [...seats].sort(
              (a, b) =>
                Number(b.handRaised) - Number(a.handRaised) ||
                Number(b.speaking) - Number(a.speaking) ||
                (lastSpoke.get(b.mediaId) ?? 0) -
                  (lastSpoke.get(a.mediaId) ?? 0),
            )
          : seats,
      [tightShare, seats, lastSpoke],
    );
    // The plan the places come from, so the screen and the places agree.
    const sharedPlan = useMemo(
      () => (sharing ? sharePlan(ordered.length, stage, view) : null),
      [sharing, ordered.length, stage, view],
    );
    // Somebody speaking or pinned stays big.
    const weightOf = (seat: Seat): number =>
      seat.speaking || seat.pinned ? SPEAKING_WEIGHT : 1;

    const scrolls =
      !sharing &&
      (view === "kacheln" || (view === "felder" && !splitsInto(seats.length)));

    // What the arrangement actually depends on, as one value. `seats` is
    // rebuilt on every render, so it cannot be a dependency itself; this is
    // the alternative to re-running a 240-pass relaxation every frame.
    const signature = `${view}:${sharing ? "screen" : ""}:${stage.width}x${
      stage.height
    }+${stage.offsetY}:${(sharing ? ordered : seats)
      .map(
        (s) =>
          `${s.mediaId}|${s.seed}|${s.speaking ? 1 : 0}|${s.pinned ? 1 : 0}`,
      )
      .join(",")}`;

    const placed: Placed[] = useMemo(() => {
      if (seats.length === 0) return [];

      if (sharedPlan !== null) {
        /*
         * B11: the shared screen first, the people beside it in this view's
         * own look (see `sharePlan`). Who has no place gets no tile and is
         * counted in the "+N" mark.
         */
        const forms = sharedPlan.look === "forms";
        const grow =
          forms && (view === "kreis" || view === "hain")
            ? SHARE_SPEAKER_GROW[view]
            : 1;
        return sharedPlan.seats.flatMap((spot, i) => {
          if (!sharedPlan.shown[i]) return [];
          const seat = ordered[i];
          const shape = ownShape(seat.seed);
          const g = seat.speaking ? grow : 1;
          return {
            id: seat.model.id,
            mediaId: seat.mediaId,
            model: seat.model,
            x: spot.x - (spot.width * (g - 1)) / 2,
            y: spot.y - (spot.height * (g - 1)) / 2,
            width: spot.width * g,
            height: spot.height * g,
            shape: forms
              ? { radius: shape.blob, tilt: Number(shape.tilt) }
              : {
                  radius: FIELD_RADIUS,
                  tilt: 0,
                  body: false,
                  contentShare: FIELD_FACE_SHARE,
                },
            speaking: seat.speaking,
            shareName: spot.name,
            nameRoom: spot.nameRoom,
          };
        });
      }

      if (view === "kreis") {
        // S6, design 2a: the room's sound in the middle, everybody around it.
        const plan = kreisPlan(
          seats.length,
          stage,
          new Set(
            seats.flatMap((seat, i) =>
              seat.speaking || seat.pinned ? [i] : [],
            ),
          ),
        );
        return plan.seats.map((spot, i) => {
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
            speaking: seats[i].speaking,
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
            speaking: seats[i].speaking,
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
          speaking: seats[i].speaking,
        }));
      }

      /*
       * Everybody who is speaking, not whoever is first in the grid.
       *
       * `speaking$` is per participant and two people talk over each other
       * all the time; the grove already weights all of them. `findIndex`
       * gave the emphasis to whichever speaker `model.grid` happened to list
       * first and left the others at a listener's size.
       */
      const speakers = new Set(
        seats.flatMap((seat, index) =>
          seat.speaking || seat.pinned ? [index] : [],
        ),
      );
      /*
       * The fields divide an INSET rectangle, for the grove's reason.
       *
       * An edge cell is only half a gutter from the stage edge — three
       * pixels — while a speaking form's halo paints `HALO_ROOM_PX` past its
       * tile and the rise moves it further. `.inRoom` clips horizontally, so
       * anybody along an outer edge lost most of their speaking signal. The
       * inset goes into the rectangle `splitCells` divides, so every cell
       * comes back already inside it.
       */
      const room = Math.round(haloRoomFor(stage.width, stage.height));
      return splitCells(
        seats.map((_, i) => i),
        {
          x: room,
          y: stage.offsetY + room,
          w: Math.max(0, stage.width - 2 * room),
          h: Math.max(0, stage.height - 2 * room),
        },
        speakers,
      ).map((cell) => ({
        id: seats[cell.i].model.id,
        mediaId: seats[cell.i].mediaId,
        model: seats[cell.i].model,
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
        speaking: seats[cell.i].speaking,
      }));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [signature]);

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
                seats.filter((s) => s.speaking || s.pinned),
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
        // list's small picture, as the view's look has it.
        const onForms = placed.filter((p) => p.shareName === "bottom");
        const formLabels = groveLabels(
          onForms,
          onForms.map((p) => nameOf(p.mediaId)),
          scale,
          onForms.map((p) => statusOf(p.mediaId)),
          stage.width,
        );
        const formLabel = new Map(
          onForms.map((p, i) => [p.mediaId, formLabels[i]]),
        );
        for (const p of placed)
          map.set(p.mediaId, {
            ...p.shape,
            nameLabel:
              p.shareName === "beside"
                ? besideLabel(
                    nameOf(p.mediaId),
                    p.nameRoom ?? 0,
                    scale,
                    statusOf(p.mediaId),
                  )
                : p.shareName === "inside"
                  ? fieldLabel(p, nameOf(p.mediaId), scale, statusOf(p.mediaId))
                  : formLabel.get(p.mediaId),
          });
      } else if (scrolls)
        for (const seat of sheet)
          map.set(seat.mediaId, {
            radius: FIELD_RADIUS,
            tilt: 0,
            body: false,
            contentShare: FIELD_FACE_SHARE,
            nameLabel: fieldLabel(
              { x: 0, y: 0, width: sheetWidth, height: sheetHeight },
              nameOf(seat.mediaId),
              scale,
              statusOf(seat.mediaId),
            ),
          });
      else if (view === "kreis" || view === "hain") {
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
            ? kreisLabels(forms, names, stage.width, scale, status)
            : groveLabels(forms, names, scale, status, stage.width);
        placed.forEach((p, i) =>
          map.set(p.mediaId, { ...p.shape, nameLabel: labels[i] }),
        );
      } else
        for (const p of placed)
          map.set(p.mediaId, {
            ...p.shape,
            nameLabel: fieldLabel(
              p,
              nameOf(p.mediaId),
              scale,
              statusOf(p.mediaId),
            ),
          });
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
              layer={seat.speaking ? SPEAKING_LAYER : undefined}
              style={{
                inlineSize: sheetTile.width,
                blockSize: sheetTile.height,
              }}
            />
          ))}
        </div>
      );

    // Left out where the stage is too small for it (`KREIS_CENTRE_MIN`).
    // With the same emphasis as the seats: a small group is centred as a
    // whole, so where the disc sits depends on how big the speaker is.
    const kreis =
      view === "kreis" && !sharing
        ? kreisPlan(
            seats.length,
            stage,
            new Set(
              seats.flatMap((seat, i) =>
                seat.speaking || seat.pinned ? [i] : [],
              ),
            ),
          )
        : null;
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
          <KreisCentre
            plan={kreis.centre}
            speaker={seats.find((s) => s.speaking)}
          />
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
