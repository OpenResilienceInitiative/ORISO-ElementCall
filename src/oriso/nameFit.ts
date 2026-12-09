/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * How much of a name a capsule shows (variant B, #245).
 *
 * Frank, 8 Dec 2026: names on the stage were "oft zu klein und oft einfach
 * sperrig" — over faces, colliding, or wrapped into syllables ("Bera-tung")
 * by the rule "Names are read, not cut" (FE#2618). He chose to replace that
 * rule: a name is one line and shows as much of itself as its room allows,
 * in three steps, and the full name comes back on hover, on keyboard focus
 * and while the person speaks. It stays the capsule's accessible name and
 * title throughout.
 *
 *   full    "ruhiger Fuchs 432", "Susanne P. · Beraterin"
 *   short   "Fuchs 432",         "Susanne P."
 *   number  "432",               "SP"
 *
 * Every step keeps what tells two people apart: the number of a pseudonym,
 * the initials of a name. That was FE#2618's reason for not cutting, and it
 * still holds.
 *
 * The widths are a guess from the letter count, as `kreisNames` has always
 * guessed: the layouts run before anything is drawn.
 */

export type NameTier = "full" | "short" | "number";

export interface NameFit {
  tier: NameTier;
  /** What the capsule shows. The full name stays its accessible name. */
  text: string;
}

/** About what a capsule letter takes at normal size, to guess a width. */
export const CHAR_PX = 7;
/** The capsule's padding around the name at normal size. */
export const CAPSULE_PAD = 24;
/** The capsule's height and the gap kept between two, at normal size. */
export const CAPSULE_HEIGHT = 26;
export const CAPSULE_GAP = 6;

const TITLES = /^(Dr\.?|Prof\.?)$/;

/** A pseudonym's number, if the name ends in one. */
function numberOf(name: string): string | undefined {
  return /(\d+)\s*$/.exec(name)?.[1];
}

/** The part of a name that names the person: not "Beratung", not a role. */
function personOf(name: string): string {
  const parts = name.split(" · ").map((p) => p.trim());
  return /^Beratung$/i.test(parts[0]) && parts[1] ? parts[1] : parts[0];
}

/** "Fuchs 432", "Susanne P.", "Frau Keller". */
export function shortName(name: string): string {
  const trimmed = name.trim();
  const number = numberOf(trimmed);
  if (number !== undefined) {
    const words = trimmed
      .replace(/\s*\d+\s*$/, "")
      .split(/\s+/)
      .filter((w) => w.length > 0);
    return words.length === 0 ? number : `${words[words.length - 1]} ${number}`;
  }
  const words = personOf(trimmed)
    .split(/\s+/)
    .filter((w) => !TITLES.test(w));
  if (words.length < 2) return words[0] ?? trimmed;
  const last = words[words.length - 1];
  // "Susanne P." is already short; "Frau Keller" keeps the surname.
  if (/^\p{L}\.$/u.test(last) || /^(Frau|Herr)$/.test(words[0]))
    return `${words[0]} ${last}`;
  return `${words[0]} ${[...last][0]}.`;
}

/**
 * "432", or the initials where there is no number: "SP", "FK"; a one-word
 * name keeps its first three letters, so Anna and Andreas are not both "A".
 */
export function numberName(name: string): string {
  const number = numberOf(name);
  if (number !== undefined) return number;
  const words = personOf(name.trim())
    .split(/\s+/)
    .filter((w) => !TITLES.test(w) && w.length > 0);
  if (words.length === 1) return [...words[0]].slice(0, 3).join("");
  const initials = words.map((w) => [...w][0].toUpperCase());
  return initials.length > 1
    ? initials[0] + initials[initials.length - 1]
    : (initials[0] ?? "");
}

/** The width a capsule needs for this text, at this size, with `extra` beside it. */
export function capsuleWidth(text: string, scale = 1, extra = 0): number {
  return ([...text].length * CHAR_PX + CAPSULE_PAD + extra) * scale;
}

/**
 * The most of `name` that fits a capsule `room` px wide, at the chosen name
 * size `scale`, with `extra` px (at normal size) of status beside it — a
 * raised hand, a muted microphone. The number is shown even where it does
 * not fit: a capsule with nothing in it names nobody.
 */
export function nameFit(
  name: string,
  room: number,
  scale = 1,
  extra = 0,
): NameFit {
  if (capsuleWidth(name, scale, extra) <= room)
    return { tier: "full", text: name };
  const short = shortName(name);
  if (short !== name && capsuleWidth(short, scale, extra) <= room)
    return { tier: "short", text: short };
  return { tier: "number", text: numberName(name) };
}

/** One step less of the name than `fit`, for a capsule that still meets another. */
export function stepDown(name: string, fit: NameFit): NameFit {
  if (fit.tier === "full") {
    const short = shortName(name);
    if (short !== name) return { tier: "short", text: short };
  }
  return { tier: "number", text: numberName(name) };
}
