// PROTOTYPE: list V8 cache-related trace events over three opens of the same URL
import { createRequire } from "node:module";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire("/opt/node-tools/")("playwright");
const url = process.argv[2];
const ctx = await chromium.launchPersistentContext(
  mkdtempSync(join(tmpdir(), "tn-")),
  { headless: true },
);
for (let i = 0; i < 5; i++) {
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const ev = [];
  cdp.on("Tracing.dataCollected", (e) => ev.push(...e.value));
  const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
  await cdp.send("Tracing.start", {
    categories:
      "devtools.timeline,disabled-by-default-devtools.timeline,v8,disabled-by-default-v8.compile,blink.resource,loading",
    transferMode: "ReportEvents",
  });
  await page.goto(url, { waitUntil: "load" });
  await page.waitForTimeout(6000);
  await cdp.send("Tracing.end");
  await done;
  const names = {};
  for (const e of ev) {
    if (!/ache|ompile|arse|valuate|v8\.run|eserial/i.test(e.name)) continue;
    const k =
      e.name +
      (e.args?.data?.cacheProduceOptions
        ? " produce=" + e.args.data.cacheProduceOptions
        : "") +
      (e.args?.data?.cacheConsumeOptions
        ? " consume=" + e.args.data.cacheConsumeOptions
        : "") +
      (e.args?.data?.consumedCacheSize ? " consumed" : "") +
      (e.args?.data?.notStreamedReason
        ? " notStreamed=" + e.args.data.notStreamedReason
        : "") +
      (e.args?.data?.streamed !== undefined
        ? " streamed=" + e.args.data.streamed
        : "");
    const n = (names[k] ??= { n: 0, ms: 0 });
    n.n++;
    n.ms += (e.dur ?? 0) / 1000;
  }
  console.log(
    "open",
    i + 1,
    JSON.stringify(
      Object.fromEntries(
        Object.entries(names)
          .filter(
            ([, v]) => v.ms > 1 || /ache|consume/i.test(JSON.stringify(v)),
          )
          .map(([k, v]) => [k, `${v.n}x ${Math.round(v.ms)}ms`]),
      ),
    ),
  );
  await page.close();
}
await ctx.close();
