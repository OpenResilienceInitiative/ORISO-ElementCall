/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { haloRoomFor } from "./layout";

/**
 * The Kreis (design 2a, the group's standard view): the room's sound
 * indicator in the middle, everybody on a circle around it.
 *
 * Pure, like the rest of the engine: the same room looks the same on every
 * client, and the tests can pin the geometry down.
 */
export interface KreisSpot {
  x: number;
  y: number;
  size: number;
}

export interface KreisPlan {
  /** The sound indicator in the middle, as a square box. */
  centre: KreisSpot;
  /** One per person, in the order given, as square boxes. */
  seats: KreisSpot[];
  /** Whether the indicator is drawn at all (`KREIS_CENTRE_MIN`). */
  indicator: boolean;
  /**
   * How much an emphasised form may grow here: the emphasis asked for, or
   * less where the stage's cap (`FORM_SHARE`) stops it.
   */
  grow: number;
}

export interface KreisPlanOptions {
  /** How much bigger an emphasised form is; `KREIS_EMPHASIS` by default. */
  emphasis?: number;
  /**
   * Plan the ring once, for whoever will speak.
   *
   * Every seat gets its listening size, and the ring keeps the room one
   * form grown by `emphasis` needs. The growth itself is then a `scale` on
   * the form (`speakerEmphasis.ts`), which the compositor animates, and
   * nothing here has to run again when somebody starts or stops speaking.
   * Without it, every sound re-planned the ring, resized the speaker's slot
   * and, in a small group, moved everybody to re-centre them (B15).
   */
  reserve?: boolean;
}

/** The indicator's share of the stage's shorter side. */
export const KREIS_CENTRE_SHARE = 0.3;
/**
 * Below this the indicator is left out.
 *
 * Under about 96px the disc cannot hold the speaker's name and "spricht"
 * (seen on a phone with the notes sheet open: "Susa…" under its own forms),
 * and the ring still had to keep room for it. Where the stage is that small
 * the wave band above it already names who speaks.
 */
export const KREIS_CENTRE_MIN = 96;
/** Pixels kept between two grown neighbours in a reserved Kreis. */
export const PAIR_SPARE_PX = 2;
/** Below this the indicator shows its bars only, without name and status. */
export const KREIS_CENTRE_TEXT_MIN = 136;
/** How much bigger a speaking or pinned form is than a listening one. */
export const KREIS_EMPHASIS = 1.3;

/**
 * The smallest group (T4): two people are the Einzelgespräch now, so three
 * is the Kreis most people meet first.
 *
 * Sized like a crowd, three got a quarter of the stage each and huddled
 * around the disc with the rest of the stage empty — 97px forms on a phone,
 * names cut to "ruhiger Fuc… 432". Three get a bigger share, and the
 * placement uses the room the triangle actually takes (below).
 */
export const KREIS_SMALL_GROUP = 3;
/** A form's cap as a share of the stage's shorter side, and a speaker's. */
const FORM_SHARE = {
  crowd: 0.25,
  crowdBig: 0.3,
  small: 0.3,
  smallBig: 0.36,
  // Without the disc (a phone) the middle is theirs as well.
  smallOpen: 0.36,
  smallOpenBig: 0.42,
};

/**
 * Whether the centre is big enough to say who speaks, not only to show the
 * bars. Then the desktop header leaves the speaker's name to it (R27).
 */
export function kreisCentreNamesSpeaker(stage: {
  width: number;
  height: number;
}): boolean {
  const side = Math.max(0, Math.min(stage.width, stage.height));
  return (
    side > 0 && Math.round(side * KREIS_CENTRE_SHARE) >= KREIS_CENTRE_TEXT_MIN
  );
}

/**
 * Where everybody stands.
 *
 * The first person sits at twelve o'clock and the rest follow clockwise at
 * equal angles. A form is as big as its share of the circle allows, capped
 * at a quarter of the stage (three people: `FORM_SHARE.small`); somebody
 * speaking or pinned ("Anheften: bleibt groß") gets `KREIS_EMPHASIS` of
 * that. The ring is pulled in so that the biggest form, with the halo's room
 * around it, still stays on the stage.
 */
export function kreisPlan(
  count: number,
  stage: { width: number; height: number; offsetY?: number },
  emphasised: ReadonlySet<number> = new Set(),
  { emphasis = KREIS_EMPHASIS, reserve = false }: KreisPlanOptions = {},
): KreisPlan {
  const offsetY = stage.offsetY ?? 0;
  const side = Math.max(0, Math.min(stage.width, stage.height));
  // One person is no group to measure as a triangle: their seats would
  // reach nowhere (`reachY` 0) and every position became NaN (#2233 review).
  const small = count >= 2 && count <= KREIS_SMALL_GROUP;
  const cx = stage.width / 2;
  const cy = offsetY + stage.height / 2;
  const share = Math.round(side * KREIS_CENTRE_SHARE);
  /*
   * A stage not measured yet (0) is not a small one.
   *
   * Three people keep the disc only where it can name the speaker: a disc
   * of bars alone, between three forms that light up themselves, adds
   * nothing — and on a phone it took the middle the three needed, while
   * the wave band above already says who speaks.
   */
  const indicator =
    side === 0 || share >= (small ? KREIS_CENTRE_TEXT_MIN : KREIS_CENTRE_MIN);
  const centreSize = indicator ? share : 0;
  const centreAt = (shiftY: number): KreisSpot => ({
    x: Math.round(cx - centreSize / 2),
    y: Math.round(cy + shiftY - centreSize / 2),
    size: centreSize,
  });
  if (count <= 0 || side === 0)
    return { centre: centreAt(0), seats: [], indicator, grow: emphasis };

  const room = haloRoomFor(stage.width, stage.height);
  const outer = side / 2 - room;
  const angles = Array.from(
    { length: count },
    (_, i) => -Math.PI / 2 + (2 * Math.PI * i) / count,
  );
  // A first guess at the ring, then the forms sized to the gaps on it.
  const ring0 = outer * 0.68;
  const perSeat = (2 * Math.PI * ring0) / count;
  const caps = !small
    ? { base: FORM_SHARE.crowd, big: FORM_SHARE.crowdBig }
    : indicator
      ? { base: FORM_SHARE.small, big: FORM_SHARE.smallBig }
      : { base: FORM_SHARE.smallOpen, big: FORM_SHARE.smallOpenBig };

  /*
   * How far the seats reach from the ring's middle, as a share of the ring.
   *
   * A crowd reaches the whole ring every way. Three do not: one person a
   * whole radius up, the other two only half a radius down and 0.87 to the
   * sides. Treated as a full circle, that left the bottom third of the stage
   * empty and the group hanging high, so a small group is measured as the
   * triangle it is and centred as one (`shift`).
   */
  const sines = angles.map(Math.sin);
  const up = small ? -Math.min(...sines) : 1;
  const down = small ? Math.max(...sines) : 1;
  // `up` and `down` differ for an odd count; the forms are centred below.
  const across = small
    ? Math.max(...angles.map((a) => Math.abs(Math.cos(a))))
    : 1;
  const reachY = (up + down) / 2;

  const fit = (
    base: number,
  ): {
    base: number;
    big: number;
    largest: number;
    ring: number;
    ringMax: number;
  } => {
    /*
     * The cap on a speaker's size follows the emphasis asked for when the
     * room is reserved. Measured against a cap tuned for 1.3, a crowd's
     * speaker at the cap got 1.2 (`crowdBig` 0.3 over `crowd` 0.25), so a
     * growth chosen in the tuning preview would not have been the growth
     * drawn (B15).
     */
    const bigCap = reserve
      ? Math.max(caps.big, caps.base * emphasis)
      : caps.big;
    const big = Math.max(base, Math.min(base * emphasis, side * bigCap));
    const largest = reserve || emphasised.size > 0 ? big : base;
    const ringMax = small
      ? Math.min(
          (stage.height / 2 - room - largest / 2) / reachY,
          across > 1e-6
            ? (stage.width / 2 - room - largest / 2) / across
            : Number.POSITIVE_INFINITY,
        )
      : outer - largest / 2;
    // Never into the indicator, never off the stage. Without the indicator
    // the middle is empty and the forms take all the room there is.
    const ring = Math.max(
      centreSize / 2 + largest / 2 + 8,
      indicator ? Math.min(ring0, ringMax) : ringMax,
    );
    return { base, big, largest, ring, ringMax };
  };
  let sized = fit(Math.min(side * caps.base, perSeat * 0.72));
  // A small group around a disc on a narrow stage: smaller forms rather than
  // forms in the halo's room. A crowd keeps its old behaviour, except where
  // the room is reserved: a form grown by the emphasis has to stay on the
  // stage even when the disc pushes the ring out (B15: at 1.46, four people
  // on a laptop put the top speaker 20px past the stage's edge).
  while (
    (small || reserve) &&
    sized.ring > sized.ringMax + 0.5 &&
    sized.base > 1
  )
    sized = fit(sized.base * 0.97);
  const { base, big, largest, ring } = sized;
  let grow = base > 0 ? big / base : emphasis;

  /*
   * Without the indicator the circle may become an oval.
   *
   * The indicator is a disc and the ring around it has to be round; with it
   * gone (`KREIS_CENTRE_MIN`), nothing holds the ring to the shorter side.
   * A phone's stage above its notes sheet is wide and low, and on a circle
   * its six forms and their names crowded into the middle third of it.
   */
  const stretch = (extent: number, reach: number): number =>
    indicator
      ? ring
      : Math.max(
          ring,
          Math.min(
            (extent / 2 - room - largest / 2) / reach,
            (ring * extent) / side,
          ),
        );
  const ringX = stretch(stage.width, small && across > 1e-6 ? across : 1);
  const ringY = stretch(stage.height, small ? reachY : 1);

  /*
   * Two neighbours grown at once — two people talking over each other, or
   * a pinned form beside the speaker — must not cover each other. The
   * reserved growth is capped to what the closest pair of seats on the
   * ring leaves room for, rather than shrinking every listener for it: a
   * crowded ring grows its speakers a little less (#231 review).
   */
  if (reserve && count >= 2 && base > 0) {
    let closest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < count; i++) {
      const a = angles[i];
      const b = angles[(i + 1) % count];
      closest = Math.min(
        closest,
        Math.hypot(
          ringX * (Math.cos(a) - Math.cos(b)),
          ringY * (Math.sin(a) - Math.sin(b)),
        ),
      );
    }
    // Rounded seats: the size is rounded below, so a pixel is kept spare.
    grow = Math.max(1, Math.min(grow, (closest - PAIR_SPARE_PX) / (base + 1)));
    grow = Math.floor(grow * 1000) / 1000;
  }

  const place = (shiftY: number): KreisSpot[] =>
    angles.map((angle, i) => {
      const size = Math.round(!reserve && emphasised.has(i) ? big : base);
      return {
        x: Math.round(cx + ringX * Math.cos(angle) - size / 2),
        y: Math.round(cy + shiftY + ringY * Math.sin(angle) - size / 2),
        size,
      };
    });
  if (!small) return { centre: centreAt(0), seats: place(0), indicator, grow };
  // The small group's forms, sizes and all, centred on the stage as one.
  const unshifted = place(0);
  const top = Math.min(...unshifted.map((s) => s.y));
  const bottom = Math.max(...unshifted.map((s) => s.y + s.size));
  const shiftY = Math.round(cy - (top + bottom) / 2);
  return { centre: centreAt(shiftY), seats: place(shiftY), indicator, grow };
}
