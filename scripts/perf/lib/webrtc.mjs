/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * WebRTC KPIs from two `getStats()` snapshots of every peer connection the
 * probe kept. The read itself runs in the page (`collect`); the arithmetic
 * runs in Node (`diff`), so a window costs the page exactly two reads.
 */

/** Runs in the page: plain objects of the stats we use. */
export async function collect() {
  const keep = new Set(["outbound-rtp", "inbound-rtp", "candidate-pair"]);
  const out = [];
  for (const pc of window.__perf.pcs) {
    if (pc.connectionState === "closed") continue;
    const report = await window.__perf.pcGetStats(pc);
    for (const s of report.values()) {
      if (!keep.has(s.type)) continue;
      if (s.type === "candidate-pair" && !s.nominated) continue;
      out.push({ ...s });
    }
  }
  return out;
}

const by = (stats) => new Map(stats.map((s) => [s.id, s]));
const d = (a, b, k) => (b?.[k] ?? 0) - (a?.[k] ?? 0);
const r1 = (x) => Math.round(x * 10) / 10;

/** KPIs between two collections taken `seconds` apart. */
export function diff(before, after, seconds) {
  const prev = by(before);
  const sent = [];
  const received = [];
  let encodeMs = 0;
  let framesEncoded = 0;
  let decodeMs = 0;
  let framesDecoded = 0;
  let framesDropped = 0;
  let freezes = 0;
  let freezeSec = 0;
  const limitation = {};
  for (const s of after) {
    const p = prev.get(s.id);
    if (s.type === "outbound-rtp" && s.kind === "video") {
      const fe = d(p, s, "framesEncoded");
      const te = d(p, s, "totalEncodeTime");
      framesEncoded += fe;
      encodeMs += te * 1000;
      for (const [reason, secs] of Object.entries(
        s.qualityLimitationDurations ?? {},
      )) {
        const dv = secs - (p?.qualityLimitationDurations?.[reason] ?? 0);
        limitation[reason] = (limitation[reason] ?? 0) + dv;
      }
      sent.push({
        rid: s.rid ?? null,
        active: s.active,
        size: s.frameWidth ? `${s.frameWidth}x${s.frameHeight}` : null,
        fps: r1(fe / seconds),
        kbps: Math.round((d(p, s, "bytesSent") * 8) / 1000 / seconds),
        encodeMsPerFrame: fe ? r1((te * 1000) / fe) : null,
        qualityLimitationReason: s.qualityLimitationReason,
        encoder: s.encoderImplementation ?? null,
      });
    }
    if (s.type === "inbound-rtp" && s.kind === "video") {
      const fd = d(p, s, "framesDecoded");
      const td = d(p, s, "totalDecodeTime");
      framesDecoded += fd;
      decodeMs += td * 1000;
      framesDropped += d(p, s, "framesDropped");
      freezes += d(p, s, "freezeCount");
      freezeSec += d(p, s, "totalFreezesDuration");
      received.push({
        size: s.frameWidth ? `${s.frameWidth}x${s.frameHeight}` : null,
        fps: r1(fd / seconds),
        kbps: Math.round((d(p, s, "bytesReceived") * 8) / 1000 / seconds),
        decodeMsPerFrame: fd ? r1((td * 1000) / fd) : null,
        framesDropped: d(p, s, "framesDropped"),
        decoder: s.decoderImplementation ?? null,
      });
    }
  }
  const limitedSecs = Object.entries(limitation)
    .filter(([reason]) => reason !== "none")
    .reduce((sum, [, v]) => sum + v, 0);
  const layerSecs = Object.values(limitation).reduce((s, v) => s + v, 0);
  return {
    send: {
      layers: sent,
      encodeMsPerFrame: framesEncoded ? r1(encodeMs / framesEncoded) : null,
      encodeMsPerSecond: r1(encodeMs / seconds),
      qualityLimitedShare: layerSecs ? r1((limitedSecs / layerSecs) * 100) : 0,
      qualityLimitationSecs: Object.fromEntries(
        Object.entries(limitation).map(([k, v]) => [k, r1(v)]),
      ),
    },
    receive: {
      streams: received,
      decodeMsPerFrame: framesDecoded ? r1(decodeMs / framesDecoded) : null,
      decodeMsPerSecond: r1(decodeMs / seconds),
      framesDropped,
      freezes,
      freezeSeconds: r1(freezeSec),
      videoFps: r1(framesDecoded / seconds),
    },
  };
}
