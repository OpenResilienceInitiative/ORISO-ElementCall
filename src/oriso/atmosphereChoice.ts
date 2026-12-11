/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import type { TFunction } from "i18next";
import {
  ATMOSPHERE_LOOKS,
  ATMOSPHERE_NAMES,
  type AtmosphereName,
  DEFAULT_ATMOSPHERE,
  isAtmosphereName,
} from "./Atmosphere";

/**
 * Which backdrop somebody chose for themselves (design 2a, "Atmosphäre").
 *
 * Decision 3 of the call-design plan: the person chooses, and the default is
 * the carrier's motif — the `orisoAtmosphere` value the host puts on the
 * URL. "traeger" means "whatever the carrier set", so a carrier that changes
 * its motif later still reaches everybody who never chose one.
 *
 * Stored per person in this browser only: it is a preference about what does
 * somebody good, not a property of the call, and nobody else sees it.
 */
export type AtmosphereChoice = AtmosphereName | "traeger";

export const ATMOSPHERE_CHOICE_KEY = "oriso-call-atmosphere";

/**
 * The pond presets that came before the two places. A dark one stays dark,
 * so somebody who chose a night field, or a carrier that set one, does not
 * suddenly get a bright backdrop; the light ones fall back to the default.
 */
const RETIRED_DARK: readonly string[] = ["nacht", "spirale"];

const upgrade = (raw: string): string =>
  RETIRED_DARK.includes(raw) ? "sterne" : raw;

/** The stored value as a choice; anything unknown is the carrier's motif. */
export function readAtmosphereChoice(raw: string | null): AtmosphereChoice {
  if (raw === null) return "traeger";
  const name = upgrade(raw);
  return isAtmosphereName(name) ? name : "traeger";
}

/** The carrier's motif off the URL, or the default. */
export function carrierAtmosphere(urlValue: string | null): AtmosphereName {
  if (urlValue === null) return DEFAULT_ATMOSPHERE;
  const name = upgrade(urlValue);
  return isAtmosphereName(name) ? name : DEFAULT_ATMOSPHERE;
}

const ATMOSPHERE_LABELS: Record<AtmosphereChoice, (t: TFunction) => string> = {
  lichtung: (t) => t("oriso.atmosphere_lichtung"),
  lagerfeuer: (t) => t("oriso.atmosphere_lagerfeuer"),
  wolken: (t) => t("oriso.atmosphere_wolken"),
  sterne: (t) => t("oriso.atmosphere_sterne"),
  traeger: (t) => t("oriso.atmosphere_carrier"),
};

export function atmosphereLabel(
  choice: AtmosphereChoice,
  t: TFunction,
): string {
  return ATMOSPHERE_LABELS[choice](t);
}

/** The motifs drawn by night. */
export const DARK_ATMOSPHERES: readonly AtmosphereName[] =
  ATMOSPHERE_NAMES.filter((name) => ATMOSPHERE_LOOKS[name].tone === "dark");

/**
 * The same place by night (FE#1134): a person who chose dark mode should not
 * get a bright field behind their call.
 */
const DARK_COUNTERPART: Record<AtmosphereName, AtmosphereName> = {
  lichtung: "lagerfeuer",
  lagerfeuer: "lagerfeuer",
  wolken: "sterne",
  sterne: "sterne",
};

/**
 * The backdrop to draw for a choice.
 *
 * `scheme` is the person's own appearance, passed only where the call follows
 * it (a single video call). With "dark", the carrier's default gives way to
 * the same place by night. A motif the person picked themselves is always
 * kept.
 */
export function resolveAtmosphere(
  choice: AtmosphereChoice,
  urlValue: string | null,
  scheme?: "light" | "dark",
): AtmosphereName {
  if (choice !== "traeger") return choice;
  const carrier = carrierAtmosphere(urlValue);
  return scheme === "dark" ? DARK_COUNTERPART[carrier] : carrier;
}

/**
 * A still preview of each motif for the picker, in the colours the scene
 * paints (sky or ground, the main mass, the accent). Four live scenes in a
 * popover would cost more than the stage itself; a gradient in the same
 * colours is enough to choose by.
 */
const SWATCH_COLOURS: Record<AtmosphereName, [string, string, string]> = {
  lichtung: ["#f3ecdb", "#c9d2ad", "#faf5e9"],
  lagerfeuer: ["#070d09", "#141c14", "#e8a05a"],
  wolken: ["#dbe8f1", "#bcd7ec", "#ffffff"],
  sterne: ["#05070f", "#211736", "#d8d4f0"],
};

export function swatchFor(name: AtmosphereName): string {
  const [base, mass, accent] = SWATCH_COLOURS[name];
  return (
    `radial-gradient(circle at 30% 40%, ${mass} 0%, transparent 55%), ` +
    `radial-gradient(circle at 72% 62%, ${accent} 0%, transparent 50%), ` +
    base
  );
}
