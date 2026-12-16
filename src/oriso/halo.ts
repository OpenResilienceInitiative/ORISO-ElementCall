/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * How speaking looks in the Hain.
 *
 * The prototype gives both states outright, and gives the reason beside
 * them:
 *
 *   "The halo takes the person's own colour, so speaking reads as
 *    'she lights up' rather than 'the system marked her red'."
 *
 * That is the design, and it is the part most likely to be refactored away:
 * one shared accent colour is the obvious simplification and it is exactly
 * wrong. Marking somebody in a system colour reads as a flag on them. Their
 * own colour brightening reads as them.
 */

/** A palette hex at an alpha. Anything unparseable passes through. */
export function tint(colour: string, alpha: number): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour.trim());
  if (!hex) return colour;

  const digits =
    hex[1].length === 3
      ? hex[1]
          .split("")
          .map((d) => d + d)
          .join("")
      : hex[1];
  const value = parseInt(digits, 16);
  // eslint-disable-next-line no-bitwise
  const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** The quiet shape. The prototype's value, which does not scale. */
export const QUIET_SHADOW = "0 2px 6px rgba(0, 0, 0, 0.1)";

/** How far the speaking shape rises out of the field, in px. */
export const HALO_LIFT_PX = 4;

/**
 * How the rise is timed.
 *
 * ORISO-Frontend's `HainStage` value, kept to the digit: the same shape
 * rising in the chat-side prototype and in the call should not be two
 * different movements. The curve is the one `SEAM_EASING` uses as well — the
 * handoff has one easing — at the shorter duration a 4px move wants.
 */
export const SPEAKING_EASING = "0.32s cubic-bezier(0.2, 0, 0, 1)";

/**
 * How a form grows when somebody takes the floor: the handoff's one easing,
 * decelerating into place, over `EmphasisParams.growMs` (B15).
 */
export const EMPHASIS_GROW_EASING = "cubic-bezier(0.2, 0, 0, 1)";

/**
 * How it settles back: in and out, over the decay, so that a recent speaker
 * drifts back to size rather than dropping.
 */
export const EMPHASIS_SETTLE_EASING = "cubic-bezier(0.4, 0, 0.2, 1)";

/** Alpha of the tight ring, then of the wide glow. */
const RING_ALPHA = 0.18;
const GLOW_ALPHA = 0.5;

/*
 * The three layers' geometry, named rather than written into the string.
 *
 * `HALO_ROOM_PX` below is computed from these, so the room a form reserves
 * for its halo cannot fall behind the halo itself. Written into the template
 * literal they drifted apart silently, which is how the halo came to be
 * clipped in the spotlight.
 */
const RING_SPREAD = 6;
const GLOW_BLUR = 40;
const GLOW_SPREAD = 12;
const DROP = { offset: 22, blur: 38, spread: -10 };

/**
 * The shadow stack for one shape.
 *
 * Three layers when speaking: a tight ring in the person's colour, a wide
 * glow in the same colour, and a deeper drop that puts the shape in front of
 * the others rather than merely brighter than them.
 *
 * `room` is how much space the form has outside itself before something
 * clips it. Where that is less than the stack's whole reach
 * (`HALO_REACH_PX`), the glow and the drop are drawn tighter, in proportion,
 * so that they have faded out before the edge — a smaller halo rather than
 * a cut one. The ring keeps its width as far as the room allows: it is the
 * part that says "this one".
 */
export function haloFor(
  background: string,
  speaking: boolean,
  room: number = Number.POSITIVE_INFINITY,
): string {
  if (!speaking) return QUIET_SHADOW;
  const fade = HALO_REACH_PX - HALO_LIFT_PX;
  const free = Math.max(0, room - HALO_LIFT_PX);
  const k = Number.isFinite(free) ? Math.min(1, free / fade) : 1;
  const px = (n: number): string => `${Math.round(n * k * 10) / 10}px`;
  const ring = Math.min(RING_SPREAD, free);
  return [
    `0 0 0 ${Math.round(ring * 10) / 10}px ${tint(background, RING_ALPHA)}`,
    `0 0 ${px(GLOW_BLUR)} ${px(GLOW_SPREAD)} ${tint(background, GLOW_ALPHA)}`,
    `0 ${px(DROP.offset)} ${px(DROP.blur)} ${px(DROP.spread)} rgba(0, 0, 0, 0.24)`,
  ].join(", ");
}

/**
 * How far the speaking stack paints outside the form, in px.
 *
 * A box shadow reaches `spread + blur / 2` past the box it belongs to — the
 * blur transition is centred on the shadow's edge — and the drop's vertical
 * offset carries it further down. The widest of the three is the glow, at
 * 12 + 20.
 *
 * This matters because a halo is an OUTER shadow and every box the design
 * puts a form in clips: `SpotlightTile`'s `.contents` carries `contain:
 * strict` together with `overflow-y: hidden`, and `Grid` carries `contain:
 * strict` as well. A form sized to the full shorter side of its tile touches
 * those edges, so the halo was cut along them — on both short edges of a
 * landscape spotlight and on all four of a square one, which is most of the
 * speaking signal. Relaxing the containment would not have been enough on its
 * own: `overflow-y: hidden` is there for the spotlight's horizontal
 * scroll-snap and clips regardless.
 */
export const HALO_ROOM_PX = Math.ceil(
  Math.max(
    RING_SPREAD,
    GLOW_SPREAD + GLOW_BLUR / 2,
    DROP.offset + DROP.blur / 2 + DROP.spread,
  ) +
    /*
     * Plus the rise, because the shape does not stay where it was measured.
     * A speaking form translates up by `HALO_LIFT_PX`, which carries its
     * whole shadow stack with it: room for the halo computed from the
     * shadows alone was exactly enough while the form held still and four
     * pixels short of the top edge the moment it rose. Costing four pixels
     * on all four sides rather than only on top keeps the form a circle
     * centred in its tile.
     */
    HALO_LIFT_PX,
);

/**
 * How far the whole speaking stack paints past the form before it has faded
 * out, risen included.
 *
 * `HALO_ROOM_PX` counts half of each blur, where a blurred edge is at half
 * strength; the arrangements keep that much room and it is enough for them
 * to read as lit. Where something CLIPS, half is not enough: the blur radius
 * is two standard deviations, so at `spread + blur / 2` the glow is still at
 * 16% of its 0.5 alpha, and the spotlight's edges cut it there into a faint
 * rectangle. Only at `spread + blur` (and the drop's offset) is it gone.
 */
export const HALO_REACH_PX = Math.ceil(
  Math.max(
    RING_SPREAD,
    GLOW_SPREAD + GLOW_BLUR,
    DROP.offset + DROP.blur + DROP.spread,
  ) + HALO_LIFT_PX,
);

/**
 * The side of the square a form with NO shape of its own draws, inside a tile
 * this size.
 *
 * One function, because two places need the same number and they are in
 * different files: `MediaView` sizes the face with it and insets the chrome
 * layer to it. Computed twice they drift, and the drift is a name capsule
 * floating off the form it names — which is exactly the defect the chrome
 * inset was added to fix.
 *
 * The room for the halo is capped at the chrome's own 8%, so a small tile
 * gives away at most a sixth of its form. Past that the halo would be eating
 * the thing it is meant to light up, and a clipped halo is the lesser loss.
 */
export const HALO_ROOM_MAX_SHARE = 0.08;

export function shapelessFaceSide(width: number, height: number): number {
  const shorter = Math.min(width, height);
  if (!Number.isFinite(shorter) || shorter <= 0) return 0;
  const room = Math.min(HALO_ROOM_PX, shorter * HALO_ROOM_MAX_SHARE);
  return Math.max(1, Math.round(shorter - 2 * room));
}
