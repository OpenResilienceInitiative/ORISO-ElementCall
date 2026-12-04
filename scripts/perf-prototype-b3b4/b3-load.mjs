// PROTOTYPE (B3): measure what opening the call app costs, cold and warm.
// Uses a persistent Chromium profile so the HTTP cache, V8 code cache and
// WASM compile cache behave as in a real browser (incognito has no code cache).
//
// node b3-load.mjs --url <app url> --label <name> [--runs 3] [--cpu 4] [--mode widget|standalone]
import { createRequire } from "node:module";
const { chromium } = createRequire("/opt/node-tools/")("playwright");
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const appOrigin = arg("url", "http://localhost:8091");
const label = arg("label", "baseline");
const runs = Number(arg("runs", "3"));
const cpu = Number(arg("cpu", "1"));
const mode = arg("mode", "widget");
const out = arg("out", process.env.PERF_OUT ?? "perf-results");
mkdirSync(out, { recursive: true });

// A host page on another origin that embeds the call like ORISO-Frontend
// does (iframe at /room#?widgetId=...&parentUrl=...). It never answers the
// widget API, so this measures the app's own boot, not the call join.
const HOST_PORT = 8099;
const hostHtml = (src) =>
  `<!doctype html><html><body style="margin:0"><iframe id="call" allow="camera;microphone;display-capture;autoplay" style="width:100vw;height:100vh;border:0" src="${src}"></iframe></body></html>`;
let currentSrc = "";
const hostServer = http
  .createServer((req, res) => {
    res.writeHead(200, {
      "content-type": "text/html",
      "cache-control": "no-store",
    });
    res.end(hostHtml(currentSrc));
  })
  .listen(HOST_PORT);

function widgetUrl() {
  const parent = `http://127.0.0.1:${HOST_PORT}/host.html`;
  const p = new URLSearchParams({
    widgetId: "perf-widget",
    parentUrl: parent,
    roomId: "!perf:synapse.m.localhost",
    userId: "@perf:synapse.m.localhost",
    deviceId: "PERFDEVICE",
    baseUrl: "https://synapse.m.localhost",
    lang: "de",
    theme: "light",
    intent: "start_call",
    perParticipantE2EE: "true",
    confineToRoom: "true",
  });
  return `${appOrigin}/room#?${p.toString()}`;
}

const TRACE_CATS = [
  "devtools.timeline",
  "disabled-by-default-devtools.timeline",
  "v8",
  "disabled-by-default-v8.compile",
  "blink",
  "loading",
];

function summariseTrace(events) {
  const sum = {};
  const add = (k, d) => (sum[k] = (sum[k] ?? 0) + d / 1000);
  for (const e of events) {
    if (e.ph !== "X" || typeof e.dur !== "number") continue;
    switch (e.name) {
      case "v8.compile":
      case "V8.CompileCode":
      case "v8.compileModule":
      case "V8.CompileLazy":
        add("compileMs", e.dur);
        break;
      case "v8.parseOnBackground":
      case "V8.ParseProgram":
      case "V8.ParseFunction":
        add("parseMs", e.dur);
        break;
      case "v8.produceCache":
      case "v8.produceModuleCache":
        add("produceCacheMs", e.dur);
        break;
      case "v8.consumeCache":
      case "v8.deserializeOnBackground":
        add("consumeCacheMs", e.dur);
        break;
      case "EvaluateScript":
      case "v8.evaluateModule":
      case "v8.run":
        add("evaluateMs", e.dur);
        break;
      case "wasm.CompileLazy":
      case "wasm.SyncCompile":
      case "wasm.AsyncCompile":
      case "wasm.CompileTopTier":
      case "wasm.CompileBaseline":
        add("wasmCompileMs", e.dur);
        break;
      case "RunTask":
        if (e.dur > 50_000) {
          sum.longTasks = (sum.longTasks ?? 0) + 1;
          add("longTaskMs", e.dur);
        }
        break;
    }
  }
  for (const k of Object.keys(sum)) sum[k] = Math.round(sum[k]);
  return sum;
}

async function oneLoad(context, which) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  const reqs = new Map();
  cdp.on("Network.requestWillBeSent", (e) =>
    reqs.set(e.requestId, { url: e.request.url, t0: e.timestamp }),
  );
  cdp.on("Network.responseReceived", (e) => {
    const r = reqs.get(e.requestId);
    if (!r) return;
    r.status = e.response.status;
    r.fromDiskCache = e.response.fromDiskCache;
    r.cacheControl =
      e.response.headers["cache-control"] ??
      e.response.headers["Cache-Control"];
    r.encoding =
      e.response.headers["content-encoding"] ??
      e.response.headers["Content-Encoding"];
    r.type = e.type;
  });
  cdp.on("Network.requestServedFromCache", (e) => {
    const r = reqs.get(e.requestId);
    if (r) r.fromCache = true;
  });
  cdp.on("Network.loadingFinished", (e) => {
    const r = reqs.get(e.requestId);
    if (r) r.bytes = e.encodedDataLength;
  });
  // The iframe is a separate target when cross-origin (OOPIF): attach to it too.
  await cdp.send("Target.setAutoAttach", {
    autoAttach: true,
    waitForDebuggerOnStart: false,
    flatten: true,
  });
  const traceEvents = [];
  const tracer = await context.newCDPSession(page);
  tracer.on("Tracing.dataCollected", (e) => traceEvents.push(...e.value));
  const traceDone = new Promise((r) =>
    tracer.once("Tracing.tracingComplete", r),
  );
  await tracer.send("Tracing.start", {
    categories: TRACE_CATS.join(","),
    transferMode: "ReportEvents",
  });

  const t0 = Date.now();
  let target;
  if (mode === "widget") {
    currentSrc = widgetUrl();
    target = `http://127.0.0.1:${HOST_PORT}/host.html`;
  } else {
    target = `${appOrigin}/`;
  }
  await page.goto(target, { waitUntil: "load" });
  // Let the app finish booting: wait until the network is quiet for 2 s.
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(2000);
  const wall = Date.now() - t0;
  await tracer.send("Tracing.end");
  await traceDone;

  // Long tasks and paint timing inside the call app frame.
  const appFrame =
    page.frames().find((f) => f.url().startsWith(appOrigin)) ??
    page.mainFrame();
  const inFrame = await appFrame
    .evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      const res = performance.getEntriesByType("resource");
      return {
        domContentLoaded: Math.round(nav?.domContentLoadedEventEnd ?? -1),
        load: Math.round(nav?.loadEventEnd ?? -1),
        fcp: Math.round(fcp?.startTime ?? -1),
        transfer:
          res.reduce((a, r) => a + (r.transferSize || 0), 0) +
          (nav?.transferSize || 0),
        resources: res.map((r) => ({
          name: r.name.replace(location.origin, ""),
          transfer: r.transferSize,
          body: r.encodedBodySize,
        })),
      };
    })
    .catch((e) => ({ error: String(e) }));
  await page.close();

  const list = [...reqs.values()].filter((r) => r.url.startsWith(appOrigin));
  const network = list.filter((r) => !r.fromCache && !r.fromDiskCache);
  const bytes = network.reduce((a, r) => a + (r.bytes ?? 0), 0);
  return {
    which,
    wallMs: wall,
    appRequests: list.length,
    servedFromCache: list.length - network.length,
    networkBytes: bytes,
    status304: list.filter((r) => r.status === 304).length,
    biggest: network
      .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0))
      .slice(0, 8)
      .map(
        (r) =>
          `${new URL(r.url).pathname} ${r.bytes} ${r.encoding ?? "-"} ${r.cacheControl ?? "-"}`,
      ),
    trace: summariseTrace(traceEvents),
    frame: { ...inFrame, resources: undefined },
    resourceNames: inFrame.resources?.map((r) => r.name),
  };
}

const results = [];
for (let i = 0; i < runs; i++) {
  const dir = mkdtempSync(join(tmpdir(), "ec-perf-profile-"));
  const context = await chromium.launchPersistentContext(dir, {
    headless: true,
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 800 },
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      "--mute-audio",
    ],
  });
  const cold = await oneLoad(context, "cold");
  const warm = await oneLoad(context, "warm");
  // Chrome writes the V8 code cache on the second hit of a cached script,
  // so a third open shows the steady state of "the call app opened again".
  const warm2 = await oneLoad(context, "warm2");
  await context.close();
  rmSync(dir, { recursive: true, force: true });
  results.push({ run: i + 1, cold, warm, warm2 });
  console.log(
    JSON.stringify({
      run: i + 1,
      cold: brief(cold),
      warm: brief(warm),
      warm2: brief(warm2),
    }),
  );
}
function brief(r) {
  return {
    kB: Math.round(r.networkBytes / 1024),
    req: r.appRequests,
    cached: r.servedFromCache,
    ...r.trace,
    fcp: r.frame.fcp,
    load: r.frame.load,
  };
}
const file = join(out, `b3-${label}-${mode}-cpu${cpu}.json`);
writeFileSync(file, JSON.stringify(results, null, 1));
console.log("wrote", file);
hostServer.close();
