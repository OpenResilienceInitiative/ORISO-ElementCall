/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { useCallback } from "react";

import { useLocalStorage } from "../useLocalStorage";

/**
 * How big the names on the stage are (#245).
 *
 * Frank, 8 Dec 2026: the names are "teilweise auch sehr klein", in the
 * groups and under the 1:1 circle alike, so people choose a size in the
 * preferences beside "Namen & Symbole". The size is a factor on the name's
 * type and on the capsule around it (`--oriso-name-scale` in
 * `MediaView.module.css`); the name layouts measure with the same factor,
 * so a bigger name steps down to a shorter form sooner rather than
 * running into its neighbour.
 *
 * Stored per person in this browser; a running call follows at once.
 */
export type NameSize = "normal" | "gross" | "sehrGross";

export const NAME_SIZE_KEY = "oriso-call-name-size";

/** The choices in the order the settings list them, smallest first. */
export const NAME_SIZES: readonly NameSize[] = ["normal", "gross", "sehrGross"];

/** The factor each size puts on the name and its capsule. */
export const NAME_SCALE: Readonly<Record<NameSize, number>> = {
  normal: 1,
  gross: 1.25,
  sehrGross: 1.5,
};

export function readNameSize(raw: string | null): NameSize {
  return (NAME_SIZES as readonly string[]).includes(raw ?? "")
    ? (raw as NameSize)
    : "normal";
}

/** The stored size and its setter, shared by the call and the settings. */
export function useNameSize(): [NameSize, (size: NameSize) => void] {
  const [stored, setStored] = useLocalStorage(NAME_SIZE_KEY);
  const choose = useCallback((size: NameSize) => setStored(size), [setStored]);
  return [readNameSize(stored), choose];
}
