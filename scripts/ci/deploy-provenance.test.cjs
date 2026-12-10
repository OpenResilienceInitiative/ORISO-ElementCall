/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

// ORISO-ElementCall#73: an Element Call image reaches an ORISO cluster only
// through ORISO-Helm, which pulls the attested GHCR image and verifies its
// provenance before a Dev update (runbooks/element-call-dev-provenance.md).
// This repository therefore must not carry its own deploy path: no local image
// loaded straight into the cluster runtime, no never-pulled image and no
// Kubernetes workload manifest. Such a path skips the signed CI build.

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const test = require("node:test");

const root = resolve(__dirname, "..", "..");
const SELF = "scripts/ci/deploy-provenance.test.cjs";
const GUIDE =
  "Deploy Element Call through ORISO-Helm (runbooks/element-call-dev-provenance.md), not from this repository.";

// Prose may name these commands to explain or forbid them. Vendored Yarn
// patches carry minified third-party code. Neither is a deploy path.
const SKIPPED = [/\.mdx?$/i, /^docs\//, /^\.yarn\//];

const WORKLOADS =
  "Deployment|StatefulSet|DaemonSet|Pod|Job|CronJob|ReplicaSet|ReplicationController";

const FORBIDDEN = [
  {
    name: "local image loaded into the cluster runtime",
    pattern: new RegExp(
      [
        String.raw`\bctr\b[^\n]*\b(?:images?|i)\s+import\b`,
        String.raw`\bnerdctl\b[^\n]*\bload\b`,
        String.raw`\bmicrok8s\s+(?:ctr\s+)?images?\s+import\b`,
        String.raw`\bkind\s+load\s+(?:docker-image|image-archive)\b`,
        String.raw`\bminikube\s+image\s+load\b`,
        String.raw`\bk3d\s+image\s+(?:import|load)\b`,
      ].join("|"),
    ),
  },
  {
    name: "image that is never pulled from the registry",
    pattern:
      /(?:image[-_]?pull[-_]?policy|pullPolicy)["']?\s*[:=]\s*["']?Never\b/i,
  },
  {
    name: "Kubernetes workload manifest",
    pattern: new RegExp(
      String.raw`^[ \t]*(?:-[ \t]+)?kind:[ \t]*["']?(?:${WORKLOADS})\b|"kind"\s*:\s*"(?:${WORKLOADS})"`,
      "m",
    ),
  },
  {
    name: "direct cluster rollout",
    pattern:
      /\bkubectl\b[^\n]*\b(?:set\s+image|rollout\s+restart|apply|create|replace|run)\b|\bhelm\b[^\n]*\b(?:upgrade|install)\b/,
  },
];

function trackedTextFiles() {
  const names = execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter(
      (name) =>
        name && name !== SELF && !SKIPPED.some((skip) => skip.test(name)),
    );
  const files = [];
  for (const name of names) {
    let content;
    try {
      content = readFileSync(join(root, name));
    } catch (error) {
      // Listed in the index but deleted in the working tree.
      if (error.code === "ENOENT") continue;
      throw error;
    }
    let text;
    if (content[0] === 0xff && content[1] === 0xfe) {
      text = content.subarray(2).toString("utf16le");
    } else if (content.includes(0)) {
      continue; // binary
    } else {
      text = content.toString("utf8");
    }
    files.push({ name, text });
  }
  return files;
}

function findings(files) {
  return files.flatMap(({ name, text }) =>
    FORBIDDEN.filter(({ pattern }) => pattern.test(text)).map(
      (rule) => `${name}: ${rule.name}`,
    ),
  );
}

test("the rules recognise the deploy paths removed in #73", () => {
  const removed = [
    {
      name: "deploy.sh",
      text: "docker save element-call:latest | sudo k3s ctr images import -\nkubectl rollout restart deployment/x -n caritas\n",
    },
    {
      name: "k8s.yaml",
      text: "kind: Deployment\nspec:\n  imagePullPolicy: Never\n",
    },
  ];
  assert.deepEqual(findings(removed), [
    "deploy.sh: local image loaded into the cluster runtime",
    "deploy.sh: direct cluster rollout",
    "k8s.yaml: image that is never pulled from the registry",
    "k8s.yaml: Kubernetes workload manifest",
  ]);
});

test("the rules recognise other spellings of the same paths", () => {
  const variants = {
    "local image loaded into the cluster runtime": [
      "sudo k3s ctr i import ec.tar",
      "nerdctl --namespace k8s.io load -i ec.tar",
      "microk8s images import < ec.tar",
      "kind load image-archive ec.tar",
      "k3d image load ec:dev",
      "minikube image load ec:dev",
    ],
    "image that is never pulled from the registry": [
      "  pullPolicy: Never",
      '{"imagePullPolicy": "Never"}',
      "kubectl run ec --image=ec --image-pull-policy=Never",
      "--set image.pullPolicy=Never",
    ],
    "Kubernetes workload manifest": [
      "items:\n  - kind: Deployment",
      '{"kind":"Deployment","spec":{}}',
    ],
    "direct cluster rollout": [
      "kubectl -n caritas set image deploy/element-call element-call=ec:dev",
      "helm upgrade caritas . --set elementCall.image=ec:dev",
    ],
  };
  for (const [rule, texts] of Object.entries(variants)) {
    for (const text of texts) {
      assert.ok(
        findings([{ name: "x", text }]).includes(`x: ${rule}`),
        `${rule} should match ${JSON.stringify(text)}`,
      );
    }
  }
});

test("ordinary build files do not match", () => {
  const ordinary = [
    "FROM nginx:alpine\nEXPOSE 8080\n",
    "docker build -t element-call .\n",
    "kind: Service\n",
    '{"kind": "module"}',
  ];
  for (const text of ordinary) {
    assert.deepEqual(findings([{ name: "x", text }]), [], text);
  }
});

test("the repository has no deploy path that bypasses the attested image", () => {
  const files = trackedTextFiles();
  assert.ok(files.length > 0, "git ls-files returned no files");
  const found = findings(files);
  assert.deepEqual(found, [], `${found.join("\n")}\n${GUIDE}`);
});
