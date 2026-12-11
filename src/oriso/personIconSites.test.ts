/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every place that draws a person, or decides what a person looks like.
 *
 * docs/adr/0001-person-icons-one-source.md says why there is one source,
 * one loader and two renderers, and lists these files with what each one
 * draws. This test keeps that list honest: a file that starts (or stops)
 * drawing a person fails it until the ADR and this list say so.
 */
const SITES: readonly string[] = [
  // ORISO: source, loader, renderers
  "src/oriso/useOrisoIdentities.ts",
  "src/oriso/identity.ts",
  "src/oriso/artwork.ts",
  "src/oriso/OrisoFace.tsx",
  "src/oriso/OrisoPersonIcon.tsx",
  // ORISO: who draws or passes a person through
  "src/tile/MediaView.tsx",
  "src/tile/GridTile.tsx",
  "src/tile/SpotlightTile.tsx",
  "src/oriso/OrisoParticipantsPanel.tsx",
  "src/oriso/pointer/SharePointerLayer.tsx",
  "src/oriso/WaveBand.tsx",
  "src/oriso/KreisCentre.tsx",
  // Upstream: Matrix avatars
  "src/tile/TileAvatar.tsx",
  "src/room/VideoPreview.tsx",
  "src/room/InCallView.tsx",
  "src/Header.tsx",
  "src/UserMenu.tsx",
  "src/home/CallList.tsx",
  "src/input/AvatarInputField.tsx",
  "src/settings/ProfileSettingsTab.tsx",
];

/** What marks a file as drawing a person, or deciding what one looks like. */
const MARKERS = [
  /<OrisoFace\b/,
  /<OrisoPersonIcon\b/,
  /\buseArtwork\(/,
  /\blettersFor\(/,
  /\buseOrisoIdentity\(/,
  /\bfallbackIdentity\(/,
  /<Avatar\b/,
  /<TileAvatar\b/,
  /<AvatarInputField\b/,
];

const ROOT = join(__dirname, "..", "..");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [path]
      : [];
  });
}

describe("the places that draw a person (ADR 0001)", () => {
  it("are exactly the ones the ADR lists", () => {
    const found = sources(join(ROOT, "src"))
      .filter((path) => {
        const text = readFileSync(path, "utf8");
        return MARKERS.some((m) => m.test(text));
      })
      .map((path) => relative(ROOT, path).split("\\").join("/"))
      .sort();
    expect(
      found,
      "A file started or stopped drawing a person. Draw them with " +
        "useOrisoIdentity + OrisoPersonIcon (or OrisoFace), then add the " +
        "file to docs/adr/0001-person-icons-one-source.md and to SITES here.",
    ).toEqual([...SITES].sort());
  });

  it("are all named in the ADR", () => {
    const adr = readFileSync(
      join(ROOT, "docs/adr/0001-person-icons-one-source.md"),
      "utf8",
    );
    const missing = SITES.filter((site) => !adr.includes(`\`${site}\``));
    expect(missing).toEqual([]);
  });

  it("load a drawing only in the two renderers", () => {
    const loaders = sources(join(ROOT, "src"))
      .filter((path) => /\buseArtwork\(/.test(readFileSync(path, "utf8")))
      .map((path) => relative(ROOT, path).split("\\").join("/"))
      .sort();
    expect(loaders).toEqual([
      "src/oriso/OrisoFace.tsx",
      "src/oriso/OrisoPersonIcon.tsx",
      // The definition.
      "src/oriso/artwork.ts",
    ]);
  });
});
