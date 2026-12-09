/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useMemo,
  useState,
} from "react";
import { useObservableEagerState } from "observable-hooks";
import { animated, useSpring } from "@react-spring/web";

import {
  type GridLayout as GridLayoutModel,
  type OneOnOneLayout as OneOnOneLayoutModel,
} from "../state/layout-types.ts";
import styles from "./EinzelgespraechLayout.module.css";
import {
  type CallLayout,
  type CallLayoutInputs,
  type CallLayoutOutputs,
} from "./CallLayout";
import { type LayoutProps, useUpdateLayout, useVisibleTiles } from "./Grid";
import {
  ALONE_SHARE,
  SEAM_BARS,
  SEAM_CAPSULE,
  SEAM_TWEEN,
  type Speaking,
  capsulePathFor,
  seamAt,
  seamFor,
  shareFor,
} from "../oriso/einzelgespraech";
import { NAME_SCALE, useNameSize } from "../oriso/nameSize";
import { liftFor } from "../oriso/lift";
import { usePublishOrisoShapes } from "../oriso/useOrisoShape";
import { WaitingLine } from "../oriso/WaitingLine";
import { useOrisoWaiting } from "../oriso/waitingAlone";
import { type TileShape } from "../oriso/shape";
import { useBehavior } from "../useBehavior";
import { usePrefersReducedMotion } from "../usePrefersReducedMotion";
import { constant } from "../state/Behavior";
import {
  type GridTileViewModel,
  type TileViewModel,
} from "../state/TileViewModel";
import { type UserMediaViewModel } from "../state/MediaViewModel";

/**
 * How big the animal is inside its half.
 *
 * The handoff sizes it at 22% of the stage, and the circle is 86% of the
 * stage, so within the circle that is this. Expressed against the circle
 * because the circle is what the halves are measured in.
 */
const FACE_SHARE_OF_CIRCLE = 0.22 / 0.86;

/**
 * How much of the stage the circle takes.
 *
 * The handoff's 86%. In px rather than as a percentage, because a percentage
 * resolved against a grid row sized by its own content, the height collapsed
 * and the circle came out a flat ellipse — two to one.
 */
const CIRCLE_SHARE = 0.86;

/**
 * The room kept free under the circle for the two names, and above it so
 * the circle stays centred.
 *
 * The names stand under the circle (section 2b), two lines of 18px and 16px
 * after a 12px gap. With the circle at 86% of a short stage there was 7% of
 * the height left below it — 21px on a 300px landscape phone — so the names
 * ran off the stage or under the toolbar.
 */
const NAME_ROOM = 40;

/**
 * The room under the circle while somebody waits alone (#210): their name,
 * as under the pair's circle, and below it the waiting line with the bars
 * that used to sit on the seam. The circle moves up by the difference, so
 * circle, name and line stand together in the middle of the stage.
 */
const ALONE_ROOM = 104;

/**
 * How long after the waiting stage went the pair still counts as "just
 * arrived": the layout layers swap in one commit, this only covers a frame
 * or two between them.
 */
const SPLIT_WINDOW_MS = 1000;

/**
 * The circle's side on a stage this big, with room under it for the names
 * at the chosen name size (`scale`, #245): the names' room grows with them,
 * the waiting line's does not.
 */
export function einzelCircleSize(
  width: number,
  height: number,
  alone: boolean,
  scale = 1,
): number {
  const names = Math.round(NAME_ROOM * scale);
  const below = alone ? ALONE_ROOM - NAME_ROOM + names : names;
  // Clamped, because the stage can be reported smaller than the header
  // and footer that are subtracted from it — during a resize, or before
  // either has measured itself. A negative circle renders as nothing at
  // all, which looks like the call failing rather than like a frame.
  return Math.max(
    0,
    Math.round(Math.min(width, height - names - below) * CIRCLE_SHARE),
  );
}

/** Nobody in the first half: the person waiting alone has the circle. */
const NOBODY$ = constant<UserMediaViewModel | null>(null);
const QUIET$ = constant(false);

type SlotComponent = LayoutProps<
  unknown,
  TileViewModel,
  HTMLDivElement
>["Slot"];

interface StageProps {
  ref?: Ref<HTMLDivElement>;
  /** The left half; null while the person on the right waits alone. */
  first: GridTileViewModel | null;
  second: GridTileViewModel;
  Slot: SlotComponent;
  width: number;
  height: number;
  /** Where the seam starts from: the edge when the circle splits. */
  splitFrom: number | null;
}

/**
 * Einzelgespräch — one circle, two halves, a bowing seam.
 *
 * The most common ORISO call by far: one person seeking advice, one
 * counsellor. The speaking half grows past half and the seam bows into the
 * quiet side, so the change reads as one body pressing against another
 * rather than as a bar filling up. Silence is an even split, and
 * `einzelgespraech.ts` says at some length why that matters more than it
 * sounds.
 *
 * Both halves are given the SAME box — the whole circle — and differ only by
 * the clip path that cuts them. That is what makes them one body: a single
 * curve, authored once, so the two can never part, and the shading over them
 * is one sphere rather than two half-spheres that meet.
 *
 * Before the other person is there (#210) the same circle is the waiting
 * person's whole, with no seam; the seam's bars stand under it with "Waiting
 * for the other person …". When the other one arrives their half grows in
 * from the edge: the circle splits.
 *
 * The motion is a CSS transition over two numbers. Nothing here runs per
 * frame.
 */
function EinzelgespraechStage({
  ref,
  first,
  second,
  Slot,
  width,
  height,
  splitFrom,
}: StageProps): ReactNode {
  const seamId = useId().replace(/:/g, "");
  const alone = first === null;
  const waiting = useOrisoWaiting();

  /*
   * Subscribed, not sampled.
   *
   * The first version read `media$.value.speaking$.value`. Nothing
   * re-renders this layer when somebody starts speaking — the change
   * happens inside a MediaViewModel and the tile model is untouched — so
   * the seam never bowed and the whole arrangement was a fixed half-and-
   * half. It is two tiles at most, so a hook each is fine here.
   */
  const firstMedia = useBehavior(first?.media$ ?? NOBODY$);
  const secondMedia = useBehavior(second.media$);
  const firstSpeaking = useBehavior(firstMedia?.speaking$ ?? QUIET$);
  const secondSpeaking = useBehavior(secondMedia.speaking$);
  // Mine, while I wait alone: the line says when my microphone is off.
  const secondAudio = useBehavior(secondMedia.audioEnabled$);

  const speaking: Speaking =
    firstSpeaking && secondSpeaking
      ? "both"
      : firstSpeaking
        ? "first"
        : secondSpeaking
          ? "second"
          : "none";

  /*
   * The seam MOVES, and it has to be moved by hand.
   *
   * The halves carry `clip-path: url(#seam)`, and that string never
   * changes — what changes is the `d` of the path it points at, which no
   * CSS transition on `clip-path` touches. (The first version put a
   * transition on the invisible measurement slot, which has no clip path at
   * all, so the seam simply jumped between states.) So the share is tweened
   * on the ticket's own curve and the path is rebuilt from it each frame,
   * by `animated.path` rather than by a React render — a render of a layout
   * layer bumps the grid's generation, and doing that sixty times a second
   * is how the first attempt at shapes in React state deadlocked.
   *
   * The two faces' `focusX` still steps rather than eases, because it
   * travels to the tiles through the shape store and a spring value cannot.
   * They sit near the middle of their halves, so a 450ms seam with the
   * faces already at their destination reads as the seam moving past them;
   * easing those too would mean re-rendering the layer per frame.
   */
  const share = alone ? ALONE_SHARE : shareFor(speaking);
  /*
   * Not for everybody.
   *
   * `Grid` asks this of every spring it owns, and this one is created here
   * instead — so it was the one piece of motion in the design that ignored
   * the preference. It is also the largest: a 450ms sweep of the seam
   * across the whole circle, on every change of who is speaking, in the
   * view two people are in for the length of a counselling session. With
   * the preference set the share goes straight to its destination, which
   * is where the two faces already step to.
   */
  const prefersReducedMotion = usePrefersReducedMotion();
  // Where the seam starts: the edge when the circle splits (#210), else
  // where it belongs. Read once, on mount.
  const [from] = useState(() => splitFrom ?? share);
  const { eased } = useSpring({
    from: { eased: from },
    eased: share,
    config: SEAM_TWEEN,
    immediate: prefersReducedMotion,
  });
  /** The seam, from a share — the same two curves at any point of the ease. */
  const seamPath = (at: number): string =>
    `M0,0 L${at},0 Q${at + seamFor(at)},0.5 ${at},1 L0,1 Z`;
  const restPath = (at: number): string =>
    `M0,0 L1,0 L1,1 L0,1 Z ${seamPath(at)}`;
  const [nameSize] = useNameSize();
  const circle = einzelCircleSize(width, height, alone, NAME_SCALE[nameSize]);

  const shapes = useMemo(() => {
    const common = {
      radius: "50%",
      tilt: 0,
      // A halo around one half would glow around the whole circle, since
      // both halves occupy the same box. The handoff gives this view an
      // inset rim light instead.
      speakingAs: "rim" as const,
      lifted: false,
      contentShare: FACE_SHARE_OF_CIRCLE,
    };
    // Keyed by the media's own id, not the user's: one Matrix user in the
    // call from two devices shares a user id, and keying by user gave both
    // halves whichever clip path was written last.
    const map = new Map<string, TileShape>();
    if (firstMedia === null) {
      // The whole circle, no seam: the name stands centred under it. No rim
      // light either (#210): with nobody to hear it, a red ring around me
      // reads as an alarm or a recording, and the bars under the circle
      // already show that my microphone hears me.
      const { speakingAs: _rim, ...alone } = common;
      map.set(secondMedia.id, { ...alone, focusX: 0.5 });
      return map;
    }
    map.set(firstMedia.id, {
      ...common,
      clipPath: `url(#${seamId})`,
      focusX: share / 2,
    });
    map.set(secondMedia.id, {
      ...common,
      clipPath: `url(#${seamId}-rest)`,
      focusX: share + (1 - share) / 2,
    });
    return map;
  }, [firstMedia, secondMedia, seamId, share]);
  usePublishOrisoShapes(shapes);

  return (
    <div
      ref={ref}
      className={styles.layer}
      data-testid="einzelgespraech"
      data-alone={alone || undefined}
    >
      {/* The seam is an SVG path in objectBoundingBox units, not a CSS
          clip-path shape. `ellipse()` cannot bow into the quiet side — its
          edge is always convex the same way — and the first attempt at it
          swallowed almost the whole circle: the quiet half became a sliver
          and its animal vanished. A quadratic curve says exactly what the
          design describes. */}
      {!alone && (
        <svg className={styles.defs} width="0" height="0" aria-hidden="true">
          <defs>
            <clipPath id={seamId} clipPathUnits="objectBoundingBox">
              {/* `animated.path` so react-spring writes `d` straight onto
                  the element: the seam eases without a React render per
                  frame, which matters because a render of a layout layer
                  bumps the grid's generation. */}
              <animated.path d={eased.to(seamPath)} />
            </clipPath>
            {/* The same seam from the other side: the whole box minus the
                first half, by even-odd, so the second half bows exactly
                where the seam does instead of being cut down the middle. */}
            <clipPath
              id={`${seamId}-rest`}
              clipPathUnits="objectBoundingBox"
              clipRule="evenodd"
            >
              <animated.path clipRule="evenodd" d={eased.to(restPath)} />
            </clipPath>
          </defs>
        </svg>
      )}

      <div
        className={styles.circle}
        style={{
          inlineSize: circle,
          blockSize: circle,
          // Alone, the name and the waiting line below take more room than
          // the names do above: up by half the difference, so the three
          // stand centred together.
          marginBlockEnd: alone ? ALONE_ROOM - NAME_ROOM : undefined,
        }}
        data-speaking={speaking}
      >
        <span
          className={styles.lift}
          style={{
            inlineSize: circle,
            blockSize: circle,
            boxShadow: liftFor(circle),
          }}
        />
        {/* No transition on these: they are the invisible measurement
            slots, they carry no clip path, and the motion is the spring on
            `share` above. */}
        {first !== null && (
          <Slot id={first.id} model={first} className={styles.slot} />
        )}
        <Slot id={second.id} model={second} className={styles.slot} />
        {alone ? (
          /* #210: the microphone of the seam, under the circle while there
             is no seam yet, with what and how long I am waiting for. */
          <div className={styles.waitingSeat}>
            <WaitingLine
              speaking={speaking !== "none"}
              muted={!secondAudio}
              since={waiting.since}
              inviteRequest={waiting.inviteRequest}
              placement="under"
            />
          </div>
        ) : (
          /* The microphone on the seam. It rides the same spring as the
             clip paths, so it never parts from the line it sits on, and its
             bars move only while somebody is actually speaking. The capsule
             is a stroke along the seam itself, so it bends as the seam
             bows; each bar turns to stay across it. */
          <div
            className={styles.seam}
            data-testid="oriso-seam"
            data-active={speaking !== "none"}
            aria-hidden="true"
          >
            <svg
              className={styles.capsule}
              width={circle}
              height={circle}
              viewBox={`0 0 ${circle} ${circle}`}
            >
              <animated.path
                className={styles.capsuleEdge}
                d={eased.to((at) => capsulePathFor(at, circle))}
              />
              <animated.path
                className={styles.capsuleBody}
                d={eased.to((at) => capsulePathFor(at, circle))}
              />
            </svg>
            {SEAM_BARS.map((bar, i) => {
              const offset =
                (i - (SEAM_BARS.length - 1) / 2) * SEAM_CAPSULE.barPitch;
              const y = circle > 0 ? 0.5 + offset / circle : 0.5;
              return (
                <animated.span
                  key={i}
                  className={styles.barSeat}
                  data-bar
                  style={{
                    insetBlockStart: `calc(50% + ${offset}px)`,
                    insetInlineStart: eased.to(
                      (at) => `${(seamAt(at, y).x * 100).toFixed(3)}%`,
                    ),
                    transform: eased.to(
                      (at) =>
                        `translate(-50%, -50%) rotate(${seamAt(at, y).angle.toFixed(3)}deg)`,
                    ),
                  }}
                >
                  <span
                    className={styles.bar}
                    style={{
                      inlineSize: bar.width,
                      animationDuration: `${bar.duration}s`,
                      animationDelay: `${bar.delay}s`,
                    }}
                  />
                </animated.span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

const NO_SHAPES: ReadonlyMap<string, TileShape> = new Map();

/**
 * Waiting alone with my camera on (#210): the classic video stage, as the
 * pair's video stage shows the other person — my own picture over the whole
 * stage, here, because there is nobody else yet. The tile takes the video
 * stage's rectangle from the call view (`OrisoStage.ownFull`); the layout
 * publishes no form of its own, so no circle or seam is left behind.
 */
function AloneVideo({
  ref,
  own,
  Slot,
  width,
  height,
}: {
  ref?: Ref<HTMLDivElement>;
  own: GridTileViewModel;
  Slot: SlotComponent;
  width: number;
  height: number;
}): ReactNode {
  const waiting = useOrisoWaiting();
  const media = useBehavior(own.media$);
  const speaking = useBehavior(media.speaking$);
  const audio = useBehavior(media.audioEnabled$);
  usePublishOrisoShapes(NO_SHAPES);
  return (
    <div
      ref={ref}
      className={styles.videoLayer}
      data-testid="einzelgespraech"
      data-alone
      data-video
    >
      <Slot id={own.id} model={own} style={{ width, height }} />
      <div className={styles.videoSeat}>
        <WaitingLine
          speaking={speaking}
          muted={!audio}
          since={waiting.since}
          inviteRequest={waiting.inviteRequest}
          placement="over"
        />
      </div>
    </div>
  );
}

/**
 * The Einzelgespräch's two layers: the pair (`one-on-one`) and the person
 * waiting alone for the other one (a `grid` of one, #210).
 *
 * Made together because they share one thing: whether the waiting stage was
 * just on screen. Then the pair does not appear split at once — the
 * arriving person's half grows in from the edge, and the circle splits.
 */
export function makeEinzelgespraechLayouts(inputs: CallLayoutInputs): {
  pair: CallLayoutOutputs<OneOnOneLayoutModel>;
  alone: CallLayoutOutputs<GridLayoutModel>;
} {
  const { minBounds$ } = inputs;
  let aloneOnStage = false;
  let aloneLeftAt = Number.NEGATIVE_INFINITY;
  const justArrived = (): boolean =>
    aloneOnStage || Date.now() - aloneLeftAt < SPLIT_WINDOW_MS;

  const fixed = function EinzelgespraechFixed({
    ref,
  }: {
    ref?: Ref<HTMLDivElement>;
  }): ReactNode {
    useUpdateLayout();
    return <div ref={ref} className={styles.fixed} />;
  };

  return {
    pair: {
      scrollingOnTop: false,
      fixed,
      scrolling: function Einzelgespraech({ ref, model, Slot }): ReactNode {
        useUpdateLayout();
        const { width, height } = useObservableEagerState(minBounds$);
        const [splitFrom] = useState(() =>
          justArrived() ? ALONE_SHARE : null,
        );
        // Remote on the left, local on the right. Fixed rather than
        // speaking-dependent: the halves must not swap sides when somebody
        // starts talking.
        return (
          <EinzelgespraechStage
            ref={ref}
            first={model.remote}
            second={model.local}
            Slot={Slot}
            width={width}
            height={height}
            splitFrom={splitFrom}
          />
        );
      },
    },
    alone: {
      scrollingOnTop: false,
      fixed,
      scrolling: function EinzelgespraechAlone({
        ref,
        model,
        Slot,
      }): ReactNode {
        useUpdateLayout();
        useVisibleTiles(model.setVisibleTiles);
        const { width, height } = useObservableEagerState(minBounds$);
        useEffect(() => {
          aloneOnStage = true;
          return (): void => {
            aloneOnStage = false;
            aloneLeftAt = Date.now();
          };
        }, []);
        const own = model.grid[0];
        const { video } = useOrisoWaiting();
        // The call view only picks this layer for a grid of one; anything
        // else is a frame in between, and gets an empty stage.
        if (own === undefined)
          return <div ref={ref} className={styles.layer} />;
        // My camera on in a video call: the classic video stage, my own
        // picture over the whole stage, the waiting line over its foot.
        if (video)
          return (
            <AloneVideo
              ref={ref}
              own={own}
              Slot={Slot}
              width={width}
              height={height}
            />
          );
        return (
          <EinzelgespraechStage
            ref={ref}
            first={null}
            second={own}
            Slot={Slot}
            width={width}
            height={height}
            splitFrom={null}
          />
        );
      },
    },
  };
}

/** The two-person layer alone, for callers that never show the waiting stage. */
export const makeEinzelgespraechLayout: CallLayout<OneOnOneLayoutModel> = (
  inputs,
) => makeEinzelgespraechLayouts(inputs).pair;
