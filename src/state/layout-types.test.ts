/*
Copyright 2026 Element Creations Ltd.
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// Ported from upstream element-hq/element-call#4177 (a1b37bb3), adapted to
// this fork's layout shapes (no pip alignment on the expanded spotlight).

import { test, expect } from "vitest";

import { layoutShallowEquals, type Layout } from "./layout-types";
import {
  type SpotlightTileViewModel,
  type GridTileViewModel,
} from "./TileViewModel";

const spotlightTile = {} as unknown as SpotlightTileViewModel;
const gridTile = {} as unknown as GridTileViewModel;

const spotlightExpanded: Layout = {
  type: "spotlight-expanded",
  spotlight: spotlightTile,
};

const spotlightPortrait: Layout = {
  type: "spotlight-portrait",
  spotlight: spotlightTile,
  grid: [gridTile],
  setVisibleTiles: () => {},
};

test("layoutShallowEquals considers a layout to be equal to its shallow clone", () =>
  expect(layoutShallowEquals(spotlightExpanded, { ...spotlightExpanded })).toBe(
    true,
  ));

test("layoutShallowEquals detects a missing key", () => {
  expect(
    layoutShallowEquals(spotlightExpanded, {
      ...spotlightExpanded,
      pip: gridTile,
    }),
  ).toBe(false);
  expect(
    layoutShallowEquals(
      { ...spotlightExpanded, pip: gridTile },
      spotlightExpanded,
    ),
  ).toBe(false);
});

test("layoutShallowEquals considers grid arrays with equal contents to be equal", () =>
  expect(
    layoutShallowEquals(spotlightPortrait, {
      ...spotlightPortrait,
      grid: [...spotlightPortrait.grid],
    }),
  ).toBe(true));

test("layoutShallowEquals detects grid arrays with different contents", () =>
  expect(
    layoutShallowEquals(spotlightPortrait, {
      ...spotlightPortrait,
      grid: [...spotlightPortrait.grid, gridTile],
    }),
  ).toBe(false));

test("layoutShallowEquals detects a different layout type", () =>
  expect(
    layoutShallowEquals(spotlightExpanded, {
      ...spotlightPortrait,
    }),
  ).toBe(false));
