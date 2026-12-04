// PROTOTYPE (B4): a real two-person call against the local stack
// (Synapse + lk-jwt-service + LiveKit) with fake media, measuring the guest's
// join: requests per join, click → own video, click → first remote frame,
// long tasks; then the guest opens the call a second time (warm cache).
//
// node b4-join.mjs --label baseline [--runs 3] [--cpu 1] [--scenario happy|gate]
//   happy: the counsellor (creator) is in the call before the guest joins.
//   gate:  the guest presses join first; the gateway refuses with
//          call_start_requires_counsellor (simulated, as the ORISO
//          token-service does) until the counsellor's own token request has
//          succeeded; the counsellor joins --gateDelay ms later.
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire("/opt/node-tools/")("playwright");

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const app = arg("url", "http://localhost:8091");
const label = arg("label", "baseline");
const runs = Number(arg("runs", "3"));
const cpu = Number(arg("cpu", "1"));
const scenario = arg("scenario", "happy");
const gateDelay = Number(arg("gateDelay", "500"));
// Emulated HTTP latency (ms, applied by Chromium to each request) and an
// added processing delay at the token gateway, to approximate Dev where the
// gateway itself makes several round trips per /sfu/get (B7).
const rtt = Number(arg("rtt", "0"));
const gatewayDelay = Number(arg("gatewayDelay", "0"));
const out = arg("out", process.env.PERF_OUT ?? "perf-results");
mkdirSync(out, { recursive: true });
const matrix = "https://synapse.m.localhost";
const gateway = "https://matrix-rtc.m.localhost";

function probe() {
  const w = window;
  const perf = (w.__perf = { clickAt: null, marks: {}, longTasks: [] });
  const local = new Set();
  const peers = [];
  const PC = w.RTCPeerConnection;
  w.RTCPeerConnection = class extends PC {
    constructor(c) {
      super(c);
      peers.push(this);
    }
  };
  const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => {
    const s = await gum(c);
    s.getTracks().forEach((t) => local.add(t.id));
    return s;
  };
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries())
        perf.longTasks.push({ start: e.startTime, dur: e.duration });
    }).observe({ type: "longtask", buffered: true });
  } catch {}
  document.addEventListener(
    "click",
    (e) => {
      const el =
        e.target instanceof Element
          ? e.target.closest("[data-testid=lobby_joinCall]")
          : null;
      if (el && perf.clickAt === null) perf.clickAt = performance.now();
    },
    true,
  );
  const mark = (k) => {
    if (perf.clickAt !== null && perf.marks[k] === undefined)
      perf.marks[k] = Math.round(performance.now() - perf.clickAt);
  };
  setInterval(async () => {
    if (perf.clickAt === null) return;
    const inCall = !!document.querySelector("[data-testid=incall_leave]");
    if (inCall) mark("inCallView");
    for (const v of document.querySelectorAll("video")) {
      const tracks = v.srcObject?.getVideoTracks?.() ?? [];
      const playing = v.readyState >= 2 && v.videoWidth > 0;
      if (!playing || !inCall) continue;
      if (tracks.some((t) => local.has(t.id))) mark("ownVideoVisible");
      else if (tracks.length) mark("remoteVideoVisible");
    }
    for (const p of peers) {
      if (p.connectionState === "closed") continue;
      const stats = await p.getStats();
      for (const s of stats.values()) {
        if (s.type === "outbound-rtp" && s.kind === "video" && s.framesSent > 0)
          mark("ownVideoSent");
        if (
          s.type === "outbound-rtp" &&
          s.kind === "audio" &&
          s.packetsSent > 0
        )
          mark("ownAudioSent");
        if (
          s.type === "inbound-rtp" &&
          s.kind === "video" &&
          s.framesDecoded > 0
        )
          mark("firstRemoteFrame");
        if (
          s.type === "inbound-rtp" &&
          s.kind === "audio" &&
          s.packetsReceived > 0
        )
          mark("firstRemoteAudio");
      }
    }
  }, 40);
}

function classify(method, url) {
  const u = new URL(url);
  if (method === "OPTIONS") return "preflight (cross-origin only locally)";
  if (u.origin === gateway) {
    if (u.pathname.endsWith("/sfu/get")) return "jwt:/sfu/get";
    return "gateway:other";
  }
  if (u.origin === matrix) {
    const p = u.pathname;
    if (p.startsWith("/.well-known")) return "matrix:well-known";
    if (p.endsWith("/openid/request_token")) return "matrix:openid";
    if (p.includes("/sync")) return "matrix:sync";
    if (/\/state\//.test(p) && method === "PUT") {
      if (u.searchParams.has("org.matrix.msc4140.delay"))
        return "matrix:delayed-leave";
      return "matrix:state-put";
    }
    if (p.includes("delayed_events")) return "matrix:delayed-events";
    if (p.includes("/sendToDevice/")) return "matrix:toDevice";
    if (p.includes("/keys/")) return "matrix:keys";
    if (p.includes("/send/")) return "matrix:send-event";
    return `matrix:${method} ${p
      .replace(/![^/]+/, "{room}")
      .replace(/@[^/]+/, "{user}")
      .replace(/\/[A-Za-z0-9._~%-]{20,}$/, "/{id}")}`;
  }
  if (u.origin === app) return "app";
  return "other";
}

async function launch(dir) {
  const ctx = await chromium.launchPersistentContext(dir, {
    headless: true,
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
    permissions: ["clipboard-read", "clipboard-write", "camera", "microphone"],
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--mute-audio",
    ],
  });
  await ctx.addInitScript(probe);
  return ctx;
}

async function watch(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  if (rtt > 0)
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: rtt,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  const log = [];
  const byId = new Map();
  cdp.on("Network.requestWillBeSent", (e) => {
    const r = {
      id: e.requestId,
      url: e.request.url,
      method: e.request.method,
      t: Date.now(),
    };
    byId.set(e.requestId, r);
    log.push(r);
  });
  cdp.on(
    "Network.requestServedFromCache",
    (e) => byId.get(e.requestId) && (byId.get(e.requestId).cache = true),
  );
  cdp.on("Network.responseReceived", (e) => {
    const r = byId.get(e.requestId);
    if (r) {
      r.status = e.response.status;
      if (e.response.fromDiskCache) r.cache = true;
    }
  });
  cdp.on(
    "Network.loadingFinished",
    (e) =>
      byId.get(e.requestId) &&
      (byId.get(e.requestId).bytes = e.encodedDataLength),
  );
  return log;
}

let counsellorStarted = false;

async function createRoom(creator) {
  await creator.goto(app);
  await creator.getByTestId("home_callName").fill(`perf ${Date.now()}`);
  await creator.getByTestId("home_displayName").fill("Counsellor");
  await creator.getByTestId("home_go").click();
  await creator.getByTestId("lobby_joinCall").waitFor();
  // The invite link is offered inside the call; read it from the URL instead.
  return creator.url();
}

async function guestJoin(guest, invite, firstTime) {
  await guest.goto(invite);
  if (firstTime) {
    await guest.getByTestId("joincall_displayName").fill("Asker");
    await guest.getByTestId("joincall_joincall").click();
  }
  await guest.getByTestId("lobby_joinCall").waitFor();
}

async function measureJoin(guest, log, extra) {
  const t0 = Date.now();
  const before = log.length;
  await guest.getByTestId("lobby_joinCall").click();
  if (extra) await extra();
  await guest
    .waitForFunction(
      (alone) =>
        window.__perf?.marks.ownVideoSent !== undefined &&
        (alone || window.__perf?.marks.firstRemoteFrame !== undefined),
      scenario === "first",
      { timeout: 30_000 },
    )
    .catch(() => {});
  await guest.waitForTimeout(3000);
  const perf = await guest.evaluate(() => ({
    ...window.__perf,
    longTasks: window.__perf.longTasks.filter(
      (l) => l.start >= window.__perf.clickAt,
    ),
  }));
  const reqs = log.slice(before).filter((r) => r.t >= t0);
  const counts = {};
  for (const r of reqs) {
    const k = classify(r.method, r.url);
    counts[k] = (counts[k] ?? 0) + 1;
  }
  const matrixReqs = reqs.filter(
    (r) =>
      r.url.startsWith(matrix) &&
      r.method !== "OPTIONS" &&
      !r.url.includes("/sync"),
  );
  return {
    marks: perf.marks,
    longTasks: perf.longTasks.length,
    longTaskMs: Math.round(perf.longTasks.reduce((a, l) => a + l.dur, 0)),
    jwtRequests: counts["jwt:/sfu/get"] ?? 0,
    openidRequests: counts["matrix:openid"] ?? 0,
    synapseRequestsExSync: matrixReqs.length,
    counts,
    jwtTimeline: reqs
      .filter(
        (r) =>
          r.method !== "OPTIONS" &&
          (r.url.endsWith("/sfu/get") ||
            r.url.endsWith("/openid/request_token") ||
            r.url.includes("/.well-known") ||
            r.method === "PUT"),
      )
      .map(
        (r) => `${r.t - t0}ms ${classify(r.method, r.url)} ${r.status ?? ""}`,
      ),
  };
}

function bytesOf(log, since = 0) {
  const appReqs = log.slice(since).filter((r) => r.url.startsWith(app));
  const net = appReqs.filter((r) => !r.cache);
  return {
    appRequests: appReqs.length,
    fromCache: appReqs.length - net.length,
    networkKB: Math.round(net.reduce((a, r) => a + (r.bytes ?? 0), 0) / 1024),
    top: net
      .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))
      .slice(0, 12)
      .map((r) => `${new URL(r.url).pathname} ${r.bytes}`),
  };
}

const results = [];
for (let i = 0; i < runs; i++) {
  counsellorStarted = false;
  const dirs = [
    mkdtempSync(join(tmpdir(), "ec-c-")),
    mkdtempSync(join(tmpdir(), "ec-g-")),
  ];
  const [cctx, gctx] = await Promise.all(dirs.map(launch));
  try {
    const creator = cctx.pages()[0] ?? (await cctx.newPage());
    creator.on("response", (res) => {
      if (res.url().endsWith("/livekit/jwt/sfu/get") && res.ok())
        counsellorStarted = true;
    });
    const invite = await createRoom(creator);

    const guest = gctx.pages()[0] ?? (await gctx.newPage());
    if (gatewayDelay > 0)
      await guest.route(`${gateway}/livekit/jwt/sfu/get`, async (route) => {
        if (route.request().method() === "POST")
          await new Promise((r) => setTimeout(r, gatewayDelay));
        return route.fallback();
      });
    if (scenario === "gate") {
      await guest.route(`${gateway}/livekit/jwt/sfu/get`, async (route) => {
        if (!counsellorStarted)
          return route.fulfill({
            status: 403,
            contentType: "application/json",
            body: JSON.stringify({
              error: "forbidden",
              reason: "call_start_requires_counsellor",
            }),
          });
        return route.continue();
      });
    }
    const glog = await watch(guest);

    if (scenario === "happy") {
      await creator.getByTestId("lobby_joinCall").click();
      await creator.getByTestId("incall_leave").waitFor();
      await creator.waitForTimeout(1500);
    }
    await guestJoin(guest, invite, true);
    const firstJoin = await measureJoin(
      guest,
      glog,
      scenario === "gate"
        ? async () => {
            await new Promise((r) => setTimeout(r, gateDelay));
            await creator.getByTestId("lobby_joinCall").click();
          }
        : undefined,
    );
    const coldBytes = bytesOf(glog);

    // Second open of the call app (same browser profile, later that day).
    await guest
      .getByTestId("incall_leave")
      .click()
      .catch(() => {});
    await guest.waitForTimeout(1500);
    const g2 = await gctx.newPage();
    await guest.close();
    const glog2 = await watch(g2);
    await guestJoin(g2, invite, false);
    const secondJoin = await measureJoin(g2, glog2);
    const warmBytes = bytesOf(glog2);

    const r = {
      run: i + 1,
      scenario,
      cpu,
      firstJoin,
      secondJoin,
      coldBytes,
      warmBytes,
    };
    results.push(r);
    console.log(
      JSON.stringify({
        run: i + 1,
        first: {
          ...firstJoin.marks,
          jwt: firstJoin.jwtRequests,
          openid: firstJoin.openidRequests,
          synapse: firstJoin.synapseRequestsExSync,
          lt: firstJoin.longTasks,
          ltMs: firstJoin.longTaskMs,
        },
        second: {
          ...secondJoin.marks,
          jwt: secondJoin.jwtRequests,
          synapse: secondJoin.synapseRequestsExSync,
          lt: secondJoin.longTasks,
          ltMs: secondJoin.longTaskMs,
        },
        coldKB: coldBytes.networkKB,
        warmKB: warmBytes.networkKB,
      }),
    );
  } finally {
    await Promise.allSettled([cctx.close(), gctx.close()]);
    dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
  }
}
const file = join(
  out,
  `b4-${label}-${scenario}-cpu${cpu}${rtt ? `-rtt${rtt}` : ""}${gatewayDelay ? `-gw${gatewayDelay}` : ""}.json`,
);
writeFileSync(file, JSON.stringify(results, null, 1));
console.log("wrote", file);
