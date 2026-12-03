/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// ORISO-ElementCall#53: the image runs nginx as user 101. Kubernetes 1.33 no
// longer lets a non-root process bind port 80, so nginx listens on the
// unprivileged port 8080 and the image declares that port.

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const test = require("node:test");

const root = resolve(__dirname, "..", "..");
const read = (name) => readFileSync(join(root, name), "utf8");

test("nginx listens only on the unprivileged port 8080", () => {
  const listens = [...read("config/nginx.conf").matchAll(/^\s*listen\s+([^;]+);/gm)].map(
    (match) => match[1].trim(),
  );
  assert.deepEqual(listens, ["8080"]);
});

for (const dockerfile of ["Dockerfile", "Dockerfile.prod"]) {
  test(`${dockerfile} runs as user 101 and exposes 8080`, () => {
    const source = read(dockerfile);
    assert.deepEqual([...source.matchAll(/^EXPOSE\s+(.+)$/gm)].map((m) => m[1].trim()), ["8080"]);
    const users = [...source.matchAll(/^USER\s+(\S+)$/gm)].map((m) => m[1]);
    assert.equal(users.at(-1), "101");
    assert.match(source, /COPY config\/nginx\.conf \/etc\/nginx\/conf\.d\/default\.conf/);
  });
}

for (const manifest of ["k8s-element-call.yaml", "k8s-elementcall.yaml"]) {
  test(`${manifest} routes probes and Service traffic to nginx on 8080`, () => {
    const docs = read(manifest).split(/^---\s*$/m);
    const deployment = docs.find((doc) => /^kind: Deployment$/m.test(doc));
    const service = docs.find((doc) => /^kind: Service$/m.test(doc));
    assert.ok(deployment && service);

    const backendPorts = [...deployment.matchAll(/^\s*(?:containerPort|port):\s*(\d+)$/gm)].map(
      (match) => match[1],
    );
    assert.deepEqual(backendPorts, ["8080", "8080", "8080"]);
    assert.match(service, /^\s*port: 80$/m);
    assert.match(service, /^\s*targetPort: 8080$/m);
  });
}
