#!/usr/bin/env node
/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Perf rig (B6): what a running call costs one client.
 *
 * Starts N Chromium clients with fake camera and microphone against the local
 * stack in `scripts/perf/backend`, puts them into one real call (Matrix,
 * LiveKit, E2EE), and measures ONE of them — the "client under test" (CUT),
 * pinned to its own CPU cores — over a few fixed windows. Prints and writes a
 * JSON of KPIs and one scalar score. See scripts/perf/README.md.
 *
 *   node scripts/perf/run.mjs --scenario group4 --out /tmp/base.json
 *   node scripts/perf/run.mjs --scenario group4 --ablate backdrop --out /tmp/nobackdrop.json
 *   node scripts/perf/compare.mjs /tmp/base.json /tmp/nobackdrop.json
 */
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { launchPinned } from "./lib/chromium.mjs";
import { delta, pinTree, sample } from "./lib/proc.mjs";
import { collect, diff } from "./lib/webrtc.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");

const { values: o } = parseArgs({
  options: {
    scenario: { type: "string", default: "group4" },
    repeats: { type: "string", default: "3" },
    warmup: { type: "string", default: "20" },
    window: { type: "string", default: "45" },
    dpr: { type: "string", default: "1" },
    width: { type: "string", default: "1440" },
    height: { type: "string", default: "900" },
    call: { type: "string", default: "video" },
    motif: { type: "string", default: "fluss" },
    scheme: { type: "string", default: "light" },
    ablate: { type: "string", default: "" },
    blur: { type: "boolean", default: false },
    params: { type: "string", default: "" },
    url: { type: "string", default: "https://call.m.localhost" },
    "cut-cpus": { type: "string" },
    "peer-cpus": { type: "string" },
    "peer-width": { type: "string", default: "1280" },
    "peer-height": { type: "string", default: "800" },
    "cut-fps": { type: "string", default: "30" },
    "peer-fps": { type: "string", default: "15" },
    "peer-capture": { type: "string", default: "640x360" },
    "peers-watch": { type: "string", default: "cut" },
    "backend-cpus": { type: "string" },
    profile: { type: "string" },
    screenshot: { type: "string" },
    // A video of the CUT's screen for the whole run, into this directory.
    // Evidence only: recording costs CPU, so its numbers are not comparable.
    record: { type: "string" },
    // Peer 1 shares a synthetic 1280x720 slide (contributed by B11).
    share: { type: "boolean", default: false },
    filmstrip: { type: "string" },
    stack: { type: "boolean", default: false },
    label: { type: "string", default: "" },
    out: { type: "string" },
    quiet: { type: "boolean", default: false },
    e2ee: { type: "string", default: "shared" },
    "late-joins": { type: "string", default: "0" },
  },
});

const CUT_NAME = "Client under test";
/*
 * Default core split: the CUT gets three of four cores (it must never be the
 * bottleneck, or its CPU number stops meaning anything), half of eight or
 * more; peers and the backend share the rest.
 */
const nCores = cpus().length;
const cutCores = nCores <= 4 ? nCores - 1 : Math.ceil(nCores / 2);
o["cut-cpus"] ??= `0-${cutCores - 1}`;
o["peer-cpus"] ??= `${cutCores}-${nCores - 1}`;

const SCENARIOS = { one2one: 2, group3: 3, group4: 4, group6: 6 };
const people = SCENARIOS[o.scenario];
if (!people)
  throw new Error(`--scenario must be one of ${Object.keys(SCENARIOS)}`);
// With late joins the call runs one person short; the late joiner is the
// scenario's last person (group4: three in the call, the fourth joins late).
const lateJoins = Number(o["late-joins"]);
const present = lateJoins > 0 ? people - 1 : people;
const repeats = Number(o.repeats);
const windowSec = Number(o.window);
const warmupSec = Number(o.warmup);
const ablate = o.ablate.split(",").filter(Boolean);
const log = (...a) =>
  o.quiet ||
  console.error(`[perf ${new Date().toISOString().slice(11, 19)}]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
const stdev = (xs) =>
  xs.length < 2
    ? 0
    : Math.sqrt(
        xs.reduce((s, x) => s + (x - mean(xs)) ** 2, 0) / (xs.length - 1),
      );
const r1 = (x) => Math.round(x * 10) / 10;

const compose = ["compose", "-f", join(here, "backend", "compose.yml")];
/*
 * With --stack the rig owns the backend: it comes down however the run ends,
 * including a failure before the call (no backend, no Chromium, a bad
 * option). "exit" handlers run synchronously, which execFileSync is.
 */
let stackUp = false;
function stopStack() {
  if (!stackUp) return;
  stackUp = false;
  execFileSync("docker", [...compose, "down", "--timeout", "10"], {
    stdio: "inherit",
  });
}
if (o.stack) {
  log("starting backend stack");
  stackUp = true;
  process.on("exit", stopStack);
  execFileSync("docker", [...compose, "up", "-d", "--wait"], {
    stdio: "inherit",
  });
}

/*
 * Every client is its own Chromium, started through a wrapper that reports
 * its pid, so the CUT's whole process tree can be read from /proc without the
 * peers in it. Joining is the busiest minute of a call, so everything starts
 * on every core; the CPU sets are applied once the call runs (`pinTree`).
 */
const allCores = `0-${nCores - 1}`;
const mediaArgs = (fps) => [
  "--use-fake-ui-for-media-stream",
  // The CUT films at 30 fps like a real webcam (Chromium's fake camera
  // defaults to 20); peers at 15 by default, to leave the CUT its cores.
  `--use-fake-device-for-media-stream=fps=${fps}`,
  "--autoplay-policy=no-user-gesture-required",
  "--mute-audio",
];

function callUrl(roomUrl) {
  const u = new URL(roomUrl);
  const extra = new URLSearchParams({
    orisoDesign: "true",
    orisoCallType: people > 2 ? "group" : "single",
    orisoAtmosphere: o.motif,
    callIntent: o.call,
    // The person's light or dark scheme, as ORISO-Frontend sends it. Dark
    // swaps a light carrier motif such as fluss for its dark counterpart.
    theme: o.scheme,
    ...(o.blur ? { backgroundBlur: "true" } : {}),
    ...Object.fromEntries(new URLSearchParams(o.params)),
  });
  const [path, query = ""] = u.hash.split("?");
  const merged = new URLSearchParams(query);
  for (const [k, v] of extra) merged.set(k, v);
  u.hash = `${path}?${merged}`;
  return u.href;
}

async function newClient(browser, { cut, name }) {
  const context = await browser.newContext({
    viewport: cut
      ? { width: Number(o.width), height: Number(o.height) }
      : { width: Number(o["peer-width"]), height: Number(o["peer-height"]) },
    deviceScaleFactor: cut ? Number(o.dpr) : 1,
    // Peers draw a still backdrop: theirs is not what we measure and costs
    // cores the CUT and the SFU need.
    reducedMotion: cut ? "no-preference" : "reduce",
    permissions: ["camera", "microphone", "clipboard-read", "clipboard-write"],
    ignoreHTTPSErrors: true,
    ...(cut && o.record
      ? {
          recordVideo: {
            dir: o.record,
            size: { width: Number(o.width), height: Number(o.height) },
          },
        }
      : {}),
  });
  if (cut) {
    await context.addInitScript((names) => {
      window.__perfAblate = names;
    }, ablate);
    await context.addInitScript({ path: join(here, "lib", "probe.js") });
  }
  if (!cut && o["peer-capture"]) {
    // Peers film small so that four clients fit on four cores; the CUT keeps
    // the app's own 1280x720. Set --peer-capture "" for the app's default.
    const [width, height] = o["peer-capture"].split("x").map(Number);
    await context.addInitScript(
      ({ width, height }) => {
        const md = navigator.mediaDevices;
        const gum = md.getUserMedia.bind(md);
        md.getUserMedia = (c) =>
          gum(
            c?.video
              ? {
                  ...c,
                  video: {
                    ...(typeof c.video === "object" ? c.video : {}),
                    width: { ideal: width },
                    height: { ideal: height },
                  },
                }
              : c,
          );
      },
      { width, height },
    );
  }
  if (!cut && o["peers-watch"] === "cut") {
    // Peers only decode the CUT: the other peers' tiles hide their video, so
    // LiveKit's adaptive stream stops forwarding it. The CUT's own tile on
    // every peer stays as large as the layout makes it, so its encoder still
    // serves every layer. --peers-watch all keeps the full mesh.
    await context.addInitScript((cutName) => {
      const hide = () => {
        for (const tile of document.querySelectorAll(
          '[data-testid="videoTile"]',
        )) {
          const name =
            tile.querySelector('[data-testid="name_tag"]')?.textContent ?? "";
          const show = name.includes(cutName);
          for (const v of tile.querySelectorAll("video"))
            v.style.display = show ? "" : "none";
        }
      };
      setInterval(hide, 500);
    }, CUT_NAME);
  }
  if (!cut && name === "Peer 1" && o.share)
    // A slide with growing bars and a moving cursor, so the encoder has
    // work every frame.
    await context.addInitScript(() => {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const c = document.createElement("canvas");
        c.width = 1280;
        c.height = 720;
        const x = c.getContext("2d");
        let f = 0;
        const rows = [
          "Montag",
          "Dienstag",
          "Mittwoch",
          "Donnerstag",
          "Freitag",
        ];
        const colours = ["#62937A", "#E9C3C0", "#E2C46B", "#C8D7E6", "#5E8C6A"];
        const paint = () => {
          x.fillStyle = "#fbfaf8";
          x.fillRect(0, 0, 1280, 720);
          x.fillStyle = "#2f5d50";
          x.fillRect(0, 0, 1280, 96);
          x.fillStyle = "#fff";
          x.font = "600 44px sans-serif";
          x.fillText("Wochenplan", 56, 64);
          x.font = "30px sans-serif";
          rows.forEach((r, i) => {
            x.fillStyle = "#2d2c28";
            x.fillText(r, 72, 190 + i * 96);
            x.fillStyle = colours[i];
            x.fillRect(400, 160 + i * 96, 220 + ((i * 173 + f * 4) % 480), 44);
          });
          x.fillStyle = "#a5000a";
          x.beginPath();
          x.arc(
            640 + 400 * Math.sin(f / 40),
            420 + 180 * Math.cos(f / 55),
            10,
            0,
            7,
          );
          x.fill();
          f++;
          requestAnimationFrame(paint);
        };
        paint();
        return c.captureStream(30);
      };
    });
  const page = await context.newPage();
  page.on("pageerror", (e) => log(`${name} pageerror: ${e.message}`));
  if (process.env.PERF_DEBUG)
    page.on("console", (m) => {
      if (
        ["error", "warning"].includes(m.type()) ||
        /disconnect|leav|error/i.test(m.text())
      )
        log(`${name} console.${m.type()}: ${m.text().slice(0, 300)}`);
    });
  return { context, page, name, cut };
}

async function createRoom(page) {
  await page.goto(o.url);
  await page.getByTestId("home_callName").fill(`perf ${Date.now()}`);
  await page.getByTestId("home_displayName").fill("Peer 1");
  await page.getByTestId("home_go").click();
  await page.waitForURL(/password=/, { timeout: 30_000 });
  return page.url();
}

/*
 * ORISO's own media encryption: per-participant keys, sent over Matrix
 * to-device messages (`--e2ee per-participant`). The standalone app only
 * chooses it for an encrypted room without a shared password, so the creator
 * encrypts the room, forgets the password, and nobody gets it in the link.
 */
async function usePerParticipantKeys(page, roomUrl) {
  const u = new URL(roomUrl);
  const [path, query = ""] = u.hash.split("?");
  const q = new URLSearchParams(query);
  await page.evaluate(async (roomId) => {
    const session = JSON.parse(localStorage.getItem("matrix-auth-store"));
    const res = await fetch(
      `https://synapse.m.localhost/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/m.room.encryption/`,
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ algorithm: "m.megolm.v1.aes-sha2" }),
      },
    );
    if (!res.ok) throw new Error(`m.room.encryption: HTTP ${res.status}`);
    for (const k of Object.keys(localStorage))
      if (k.startsWith("room-shared-key-")) localStorage.removeItem(k);
  }, q.get("roomId"));
  q.delete("password");
  u.hash = `${path}?${q}`;
  return u.href;
}

/*
 * Late joins (`--late-joins N`): a fresh person — new browser context, new
 * device, new keys — joins the running call, N times one after another, and
 * leaves again. From their click on "Join" we time two things: the CUT showing
 * their first decrypted frame, and them showing the CUT's. With per-participant
 * keys both need a key to cross the CUT's main thread. Not part of the score.
 */
const decodedVideoIds = async (page) =>
  (await page.evaluate(collect).catch(() => []))
    .filter(
      (s) =>
        s.type === "inbound-rtp" && s.kind === "video" && s.framesDecoded > 0,
    )
    .map((s) => s.id);

async function untilCutSeesNew(page, known, t0, timeoutMs) {
  while (performance.now() - t0 < timeoutMs) {
    if ((await decodedVideoIds(page)).some((id) => !known.has(id)))
      return r1((performance.now() - t0) / 1000);
    await sleep(100);
  }
  return null;
}

async function untilLateSeesCut(page, t0, timeoutMs) {
  // Peers show only the CUT's video (`--peers-watch cut`), so any visible,
  // playing picture on the late joiner's page is the CUT's.
  while (performance.now() - t0 < timeoutMs) {
    const seen = await page
      .evaluate(() =>
        [...document.querySelectorAll("video")].some(
          (v) =>
            v.style.display !== "none" && v.videoWidth > 0 && v.currentTime > 0,
        ),
      )
      .catch(() => false);
    if (seen) return r1((performance.now() - t0) / 1000);
    await sleep(100);
  }
  return null;
}

async function lateJoin(peerBrowser, cutPage, roomUrl, i) {
  const late = await newClient(peerBrowser, {
    cut: false,
    name: `Late joiner ${i}`,
  });
  try {
    await late.page.goto(callUrl(roomUrl));
    await late.page.getByTestId("joincall_displayName").fill(late.name);
    await late.page.getByTestId("joincall_joincall").click();
    const lobby = late.page.getByTestId("lobby_joinCall");
    await lobby.waitFor({ timeout: 45_000 });
    const known = new Set(await decodedVideoIds(cutPage));
    await sleep(1000);
    const t0 = performance.now();
    await lobby.click();
    const [cutSeesLateSec, lateSeesCutSec] = await Promise.all([
      untilCutSeesNew(cutPage, known, t0, 60_000),
      untilLateSeesCut(late.page, t0, 60_000),
    ]);
    await late.page
      .getByTestId("incall_leave")
      .click({ timeout: 10_000 })
      .catch(() => {});
    await sleep(3000);
    return { cutSeesLateSec, lateSeesCutSec };
  } finally {
    await late.context.close().catch(() => {});
  }
}

async function joinCall(client, roomUrl, creator) {
  const { page, name } = client;
  await page.goto(callUrl(roomUrl));
  if (creator) await page.reload();
  if (!creator) {
    await page.getByTestId("joincall_displayName").fill(name);
    await page.getByTestId("joincall_joincall").click();
  }
  const lobby = page.getByTestId("lobby_joinCall");
  const inCall = page.getByTestId("incall_leave");
  try {
    await Promise.race([
      lobby.waitFor({ timeout: 45_000 }),
      inCall.waitFor({ timeout: 45_000 }),
    ]);
    if (await lobby.isVisible()) await lobby.click();
    await inCall.waitFor({ timeout: 45_000 });
  } catch (e) {
    const shot = join(
      cutLaunch.work,
      `${name.replace(/\W+/g, "-")}-join-failed.png`,
    );
    await page.screenshot({ path: shot }).catch(() => {});
    log(`${name} could not join; screenshot ${shot}; url ${page.url()}`);
    throw e;
  }
}

/** Wait until the CUT decodes video from every other person. */
async function waitForMedia(page) {
  const want = o.call === "video" ? present - 1 : 0;
  for (let i = 0; i < 80; i++) {
    const a = await page.evaluate(collect);
    await sleep(1000);
    const b = await page.evaluate(collect);
    const live = diff(a, b, 1).receive.streams.filter((s) => s.fps > 0).length;
    if (live >= want) return live;
  }
  const state = await page.evaluate(() => ({
    pcs: window.__perf.pcs.map((pc) => [
      pc.connectionState,
      pc.iceConnectionState,
    ]),
    videos: [...document.querySelectorAll("video")].map((v) => [
      v.videoWidth,
      v.paused,
    ]),
  }));
  const shot = join(cutLaunch.work, "cut-no-media.png");
  await page.screenshot({ path: shot }).catch(() => {});
  log(`no media: ${JSON.stringify(state)}; screenshot ${shot}`);
  throw new Error(`the CUT never received ${want} live video streams`);
}

async function snapshot(cdp, page, pid) {
  const [metrics, probe, rtc] = await Promise.all([
    cdp.send("Performance.getMetrics"),
    page.evaluate(() => window.__perf.snapshot()),
    page.evaluate(collect),
  ]);
  return {
    proc: sample(pid),
    metrics: Object.fromEntries(metrics.metrics.map((m) => [m.name, m.value])),
    probe,
    rtc,
  };
}

function kpis(a, b) {
  const cpu = delta(a.proc, b.proc);
  const secs = cpu.seconds;
  const m = (k) => (b.metrics[k] ?? 0) - (a.metrics[k] ?? 0);
  const c = (k) => (b.probe[k] ?? 0) - (a.probe[k] ?? 0);
  const perSec = (x) => r1(x / secs);
  const perMin = (x) => r1((x / secs) * 60);
  return {
    seconds: secs,
    browserCpuPct: cpu.totalPct,
    cpuByProcessPct: cpu.byKindPct,
    topThreadsPct: cpu.topThreadsPct,
    mainThread: {
      busyPct: r1((m("TaskDuration") / secs) * 100),
      scriptPct: r1((m("ScriptDuration") / secs) * 100),
      layoutPct: r1((m("LayoutDuration") / secs) * 100),
      styleRecalcPct: r1((m("RecalcStyleDuration") / secs) * 100),
      longTasksPerMin: perMin(c("longTasks")),
      longTaskMsPerMin: perMin(c("longTaskMs")),
      longAnimationFramesPerMin: perMin(c("loafs")),
      loafBlockingMsPerMin: perMin(c("loafBlockingMs")),
    },
    loops: {
      rafPerSec: perSec(c("raf")),
      timeoutsPerSec: perSec(c("timeouts")),
      intervalsPerSec: perSec(c("intervals")),
      reactCommitsPerSec: perSec(c("reactCommits")),
      consoleCallsPerSec: perSec(c("console")),
      idbWritesPerSec: perSec(c("idbWrites")),
      getStatsPerSec: Object.fromEntries(
        Object.keys(b.probe.getStats).map((k) => [
          k,
          perSec(b.probe.getStats[k] - a.probe.getStats[k]),
        ]),
      ),
    },
    audioContexts: {
      open: b.probe.audioContexts,
      running: b.probe.audioContextsRunning,
    },
    heap: {
      usedMB: r1(b.metrics.JSHeapUsedSize / 1048576),
      deltaMB: r1(m("JSHeapUsedSize") / 1048576),
      domNodes: b.metrics.Nodes,
    },
    rssMB: cpu.rssMB,
    webrtc: diff(a.rtc, b.rtc, secs),
  };
}

/** How many cores a taskset list like "0,1" or "0-2" names. */
const coreCount = (list) =>
  list.split(",").reduce((n, part) => {
    const [a, b] = part.split("-").map(Number);
    return n + (b === undefined ? 1 : b - a + 1);
  }, 0);

/*
 * Guards. A window only counts when the call really ran AND the CUT was not
 * starved: a client pinned at its core limit cannot show savings as lower
 * CPU (it spends them on frames it used to skip), so its CPU number is no
 * score.
 */
function validity(k) {
  const reasons = [];
  const cores = coreCount(o["cut-cpus"]);
  const saturation = k.browserCpuPct / (cores * 100);
  if (saturation > 0.85)
    reasons.push(`CUT saturated: ${k.browserCpuPct}% of ${cores} cores`);
  if (o.call === "video") {
    const minRx = Math.min(10, Number(o["peer-fps"]) * 0.6);
    const live = k.webrtc.receive.streams.filter((s) => s.fps >= minRx).length;
    if (live < present - 1)
      reasons.push(
        `only ${live}/${present - 1} remote videos at >=${minRx} fps`,
      );
    // The highest layer the SFU still asks for, against that layer's own
    // frame rate: the app's 180p and 360p simulcast layers run at 20 fps, and
    // views with small tiles (the Kreis) never ask for the 720p one.
    const height = (l) => Number(l.size?.split("x")[1] ?? 0);
    const sending = k.webrtc.send.layers.filter((l) => l.fps > 0);
    const top = sending.reduce((a, l) => (height(l) > height(a) ? l : a), {
      fps: 0,
      size: null,
    });
    const want =
      height(top) >= 540
        ? Number(o["cut-fps"])
        : Math.min(20, Number(o["cut-fps"]));
    if (top.fps < want * 0.8)
      reasons.push(
        `own video sent at ${top.fps} of ${want} fps (${top.size ?? "no layer"})`,
      );
  }
  return reasons;
}

/** Self time per function of a CPU profile, top N. */
function profileTop(profile, n = 40) {
  const self = new Map();
  const byId = new Map(profile.nodes.map((x) => [x.id, x]));
  const dt = new Map();
  for (let i = 0; i < profile.samples.length; i++) {
    const id = profile.samples[i];
    dt.set(id, (dt.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0));
  }
  let total = 0;
  for (const [id, us] of dt) {
    const f = byId.get(id).callFrame;
    const file = f.url.split("/").pop() || f.url || "";
    const key = `${f.functionName || "(anonymous)"} ${file}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + us);
    total += us;
  }
  return [...self.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, us]) => ({
      fn: k,
      ms: Math.round(us / 1000),
      pct: r1((us / total) * 100),
    }));
}

function git(args) {
  try {
    return execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  } catch {
    return null;
  }
}

const started = Date.now();
const env = {
  git: git(["rev-parse", "HEAD"]),
  dirty: (git(["status", "--porcelain", "--", "src"]) ?? "") !== "",
  cpuModel: cpus()[0]?.model,
  cores: cpus().length,
  loadavgAtStart: loadavg().map(r1),
  chromium: null,
};
const params = {
  scenario: o.scenario,
  people,
  call: o.call,
  motif: o.motif,
  scheme: o.scheme,
  dpr: Number(o.dpr),
  viewport: `${o.width}x${o.height}`,
  blur: o.blur,
  ablate,
  extraParams: o.params,
  repeats,
  windowSec,
  warmupSec,
  cutCpus: o["cut-cpus"],
  peerCpus: o["peer-cpus"],
  cutFps: Number(o["cut-fps"]),
  peerCapture: o["peer-capture"] || "app default",
  peersWatch: o["peers-watch"],
  e2ee: o.e2ee,
  lateJoins: Number(o["late-joins"]),
  peerFps: Number(o["peer-fps"]),
};
log(JSON.stringify(params));

// The backend shares the peers' cores unless told otherwise, so Synapse and
// the SFU never run on the CUT's.
const backendCpus = o["backend-cpus"] ?? o["peer-cpus"];
const containers = execFileSync("docker", [...compose, "ps", "-q"], {
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean);
if (!containers.length)
  throw new Error(
    "backend not running: docker compose -f scripts/perf/backend/compose.yml up -d --wait (or pass --stack)",
  );
const pinBackend = (set) =>
  execFileSync("docker", ["update", "--cpuset-cpus", set, ...containers], {
    stdio: "ignore",
  });
pinBackend(allCores);
params.backendCpus = backendCpus;

const cutLaunch = await launchPinned("cut", allCores, mediaArgs(o["cut-fps"]));
const peerLaunch = await launchPinned(
  "peers",
  allCores,
  mediaArgs(o["peer-fps"]),
);
const cutBrowser = cutLaunch.browser;
const peerBrowser = peerLaunch.browser;
env.chromium = cutBrowser.version();
const result = { label: o.label, params, env };
let finished = false;
try {
  const peers = [];
  for (let i = 1; i < present; i++)
    peers.push(await newClient(peerBrowser, { cut: false, name: `Peer ${i}` }));
  const cut = await newClient(cutBrowser, { cut: true, name: CUT_NAME });

  log("creating the room");
  let roomUrl = await createRoom(peers[0].page);
  if (o.e2ee === "per-participant")
    roomUrl = await usePerParticipantKeys(peers[0].page, roomUrl);
  log("joining", people, "people");
  await joinCall(peers[0], roomUrl, true);
  for (const p of peers.slice(1)) await joinCall(p, roomUrl, false);
  const joinStarted = performance.now();
  const joinProc = sample(cutLaunch.pid);
  await joinCall(cut, roomUrl, false);
  const live = await waitForMedia(cut.page);
  result.cutJoinToAllVideoSec = r1((performance.now() - joinStarted) / 1000);
  // The loading phase: the CUT's CPU from "Join" until every video plays.
  result.cutJoinPhase = delta(joinProc, sample(cutLaunch.pid));
  // The call runs: now give the CUT its own cores and everything else the
  // rest. Threads and processes started later inherit the set.
  pinTree(cutLaunch.pid, o["cut-cpus"]);
  pinTree(peerLaunch.pid, o["peer-cpus"]);
  pinBackend(backendCpus);
  log(
    `in the call: ${live} remote videos live; pinned; warming up ${warmupSec}s`,
  );
  if (o.share) {
    await peers[0].page
      .getByRole("button", { name: /share screen|bildschirm teilen/i })
      .first()
      .click({ timeout: 15_000 });
    log("Peer 1 shares its screen");
    await sleep(5000);
  }
  await sleep(warmupSec * 1000);

  const cdp = await cut.context.newCDPSession(cut.page);
  await cdp.send("Performance.enable", { timeDomain: "timeTicks" });
  const pid = cutLaunch.pid;
  const peerPid = peerLaunch.pid;

  const windows = [];
  for (let r = 0; r < repeats; r++) {
    const a = await snapshot(cdp, cut.page, pid);
    const pa = sample(peerPid);
    await sleep(windowSec * 1000);
    const b = await snapshot(cdp, cut.page, pid);
    const k = kpis(a, b);
    const peersCpu = delta(pa, sample(peerPid));
    k.peersCpuPct = peersCpu.totalPct;
    k.peersCpu = {
      byKindPct: peersCpu.byKindPct,
      topThreadsPct: Object.fromEntries(
        Object.entries(peersCpu.topThreadsPct).slice(0, 10),
      ),
    };
    k.invalid = validity(k);
    windows.push(k);
    log(
      `window ${r + 1}/${repeats}: browser ${k.browserCpuPct}% · main ${k.mainThread.busyPct}% · ` +
        `rx ${k.webrtc.receive.videoFps} fps · peers ${k.peersCpuPct}%` +
        (k.invalid.length ? ` · INVALID ${k.invalid.join("; ")}` : ""),
    );
  }

  if (o.screenshot) await cut.page.screenshot({ path: o.screenshot });
  // What a prototype backdrop reports about itself (paint time, level, …).
  result.backdrop = await cut.page
    .evaluate(() => globalThis.__orisoScene ?? null)
    .catch(() => null);

  /*
   * --filmstrip "<seconds>,<frames>" (with --screenshot): after the windows,
   * CSS animations run 20 times faster and <frames> screenshots cover
   * <seconds> of animation time, so slow motion can be shown as stills.
   */
  if (o.filmstrip && o.screenshot) {
    const [span, frames] = o.filmstrip.split(",").map(Number);
    const rate = 20;
    await cdp.send("Animation.enable");
    await cdp.send("Animation.setPlaybackRate", { playbackRate: rate });
    for (let i = 0; i < frames; i++) {
      await cut.page.screenshot({
        path: o.screenshot.replace(/\.png$/, `-f${i}.png`),
      });
      if (i < frames - 1) await sleep(((span / (frames - 1)) * 1000) / rate);
    }
    await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 });
  }

  if (lateJoins > 0) {
    const runs = [];
    for (let i = 1; i <= lateJoins; i++) {
      const r = await lateJoin(peerBrowser, cut.page, roomUrl, i);
      runs.push(r);
      log(
        `late join ${i}/${lateJoins}: CUT sees them after ${r.cutSeesLateSec ?? "never"} s, they see the CUT after ${r.lateSeesCutSec ?? "never"} s`,
      );
      await sleep(5000);
    }
    const stats = (key) => {
      const xs = runs
        .map((r) => r[key])
        .filter((x) => x !== null)
        .sort((a, b) => a - b);
      return {
        medianSec: xs.length ? xs[Math.floor(xs.length / 2)] : null,
        maxSec: xs.length ? xs.at(-1) : null,
        never: runs.length - xs.length,
      };
    };
    result.lateJoins = {
      runs,
      cutSeesLate: stats("cutSeesLateSec"),
      lateSeesCut: stats("lateSeesCutSec"),
    };
  }

  if (o.profile) {
    log("profiling one extra window (not part of the score)");
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
    await cdp.send("Profiler.start");
    await sleep(Math.min(windowSec, 20) * 1000);
    const { profile } = await cdp.send("Profiler.stop");
    writeFileSync(o.profile, JSON.stringify(profile));
    result.profileTop = profileTop(profile);
  }

  const cpuSeries = windows.map((w) => w.browserCpuPct);
  const invalid = windows.flatMap((w) => w.invalid);
  result.windows = windows;
  result.summary = {
    browserCpuPct: {
      mean: r1(mean(cpuSeries)),
      stdev: r1(stdev(cpuSeries)),
      series: cpuSeries,
    },
    mainThreadBusyPct: r1(mean(windows.map((w) => w.mainThread.busyPct))),
    /*
     * The CUT's own VP8 encoder varies most between two fresh calls (libvpx
     * adapts its speed setting): 320-450 ms of CPU a second for the same
     * picture. This companion number takes it out, for changes that do not
     * touch encoding.
     */
    browserCpuExclEncodePct: r1(
      mean(
        windows.map(
          (w) => w.browserCpuPct - w.webrtc.send.encodeMsPerSecond / 10,
        ),
      ),
    ),
    rendererPct: r1(mean(windows.map((w) => w.cpuByProcessPct.renderer ?? 0))),
    gpuProcessPct: r1(
      mean(windows.map((w) => w.cpuByProcessPct["gpu-process"] ?? 0)),
    ),
    longTasksPerMin: r1(mean(windows.map((w) => w.mainThread.longTasksPerMin))),
    encodeMsPerFrame: r1(
      mean(windows.map((w) => w.webrtc.send.encodeMsPerFrame ?? 0)),
    ),
    decodeMsPerFrame: r1(
      mean(windows.map((w) => w.webrtc.receive.decodeMsPerFrame ?? 0)),
    ),
    framesDropped: windows.reduce(
      (s, w) => s + w.webrtc.receive.framesDropped,
      0,
    ),
    qualityLimitedSharePct: r1(
      mean(windows.map((w) => w.webrtc.send.qualityLimitedShare)),
    ),
    heapUsedMB: windows.at(-1).heap.usedMB,
    peersCpuPct: r1(mean(windows.map((w) => w.peersCpuPct))),
  };
  /*
   * The headline number: the CUT's whole-browser CPU in percent of one core,
   * mean over the windows. Lower is better. `null` when a guard failed (the
   * call did not really run), so a "faster" build that broke video can never
   * win. compare.mjs decides keep/discard on browserCpuExclEncodePct, which
   * leaves out the encoder's call-to-call swings (lib/verdict.mjs).
   */
  result.score = {
    metric: "cut.browserCpuPct.mean",
    value: invalid.length ? null : result.summary.browserCpuPct.mean,
    stdev: result.summary.browserCpuPct.stdev,
    lowerIsBetter: true,
    invalid,
  };
  finished = true;
} finally {
  result.wallSeconds = Math.round((Date.now() - started) / 1000);
  await Promise.allSettled([cutBrowser.close(), peerBrowser.close()]);
  // A failed run keeps its temp directories: they hold the screenshots the
  // log points to.
  if (finished)
    for (const { work } of [cutLaunch, peerLaunch])
      rmSync(work, { recursive: true, force: true });
  stopStack();
}

const json = JSON.stringify(result, null, 2);
if (o.out) writeFileSync(o.out, json);
console.log(
  o.out
    ? JSON.stringify({ score: result.score, summary: result.summary }, null, 2)
    : json,
);
