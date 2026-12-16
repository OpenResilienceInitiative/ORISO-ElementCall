/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// Opening a call must not download the whole call app again every time.
// Files under /assets carry a content hash in their name, so browsers may keep
// them; the page and the deployment's config.json must stay fresh.

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const test = require("node:test");

const conf = readFileSync(
  join(resolve(__dirname, "..", ".."), "config/nginx.conf"),
  "utf8",
);

function cacheControl(location) {
  const block = conf.match(
    new RegExp(`location ${location.replace(/\//g, "\\/")} \\{([^}]*)\\}`),
  );
  assert.ok(block, `no location ${location}`);
  return block[1].match(/add_header\s+Cache-Control\s+"([^"]+)"/)?.[1];
}

test("hashed assets are cached for a year without revalidation", () => {
  assert.equal(cacheControl("/assets/"), "public, max-age=31536000, immutable");
});

test("the page and config.json are revalidated on every open", () => {
  assert.equal(cacheControl("/"), "no-cache");
});

test("nothing is marked no-store any more", () => {
  assert.doesNotMatch(conf, /no-store/);
});

test("every built asset name carries a content hash", () => {
  const vite = readFileSync(
    join(resolve(__dirname, "..", ".."), "vite.config.ts"),
    "utf8",
  );
  assert.match(vite, /return "assets\/\[name\]-\[hash\]\[extname\]"/);
  assert.match(vite, /`assets\/\$\{locale\}-\$\{filename\}-\[hash\]\.json`/);
});
