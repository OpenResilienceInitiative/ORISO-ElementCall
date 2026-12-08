/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * CPU accounting from /proc (Linux only): the whole process tree of one
 * Chromium instance, per process type and per thread name.
 *
 * CPU time is utime + stime in clock ticks, read once from `getconf CLK_TCK`
 * (100 on every Linux this has run on, and the fallback).
 */
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";

const TICK = (() => {
  try {
    const n = Number(
      execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }).trim(),
    );
    return n > 0 ? n : 100;
  } catch {
    return 100;
  }
})();

const stat = (path) => parseStat(readFileSync(path, "utf8"));

/** One /proc/<pid>/stat or /proc/<pid>/task/<tid>/stat line. */
export function parseStat(raw) {
  // comm may contain spaces and parentheses: split after the LAST ')'.
  const close = raw.lastIndexOf(")");
  const comm = raw.slice(raw.indexOf("(") + 1, close);
  const rest = raw.slice(close + 2).split(" ");
  // rest[0] is field 3 (state); utime is field 14, stime 15, rss 24.
  return {
    comm,
    ppid: Number(rest[1]),
    ticks: Number(rest[11]) + Number(rest[12]),
    rssPages: Number(rest[21]),
  };
}

function kind(pid) {
  try {
    return processType(readFileSync(`/proc/${pid}/cmdline`, "utf8"));
  } catch {
    return "gone";
  }
}

/** Chromium's process type from its NUL-separated command line. */
export function processType(cmdline) {
  const cmd = cmdline.replace(/\0/g, " ");
  const type = /--type=(\S+)/.exec(cmd)?.[1];
  if (!type) return "browser";
  if (type === "utility") {
    const sub = /--utility-sub-type=(\S+)/.exec(cmd)?.[1] ?? "";
    if (sub.includes("Network")) return "utility:network";
    if (sub.includes("Audio")) return "utility:audio";
    if (sub.includes("VideoCapture")) return "utility:video-capture";
    if (sub.includes("Storage")) return "utility:storage";
    return "utility:other";
  }
  return type; // renderer, gpu-process, zygote
}

/** Every pid whose ancestry reaches `root`, root included. */
export function processTree(root) {
  const parent = new Map();
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    try {
      parent.set(Number(name), stat(`/proc/${name}/stat`).ppid);
    } catch {
      /* exited meanwhile */
    }
  }
  const tree = [];
  for (const pid of parent.keys()) {
    for (let p = pid, hops = 0; p && hops < 64; p = parent.get(p), hops++) {
      if (p === root) {
        tree.push(pid);
        break;
      }
    }
  }
  return tree;
}

/**
 * A snapshot: ticks per process kind, per thread name (renderer threads keep
 * their process kind as prefix, e.g. `renderer/CrRendererMain`), and RSS.
 */
export function sample(root) {
  const byKind = {};
  const byThread = {};
  const renderers = {};
  let rssPages = 0;
  for (const pid of processTree(root)) {
    const k = kind(pid);
    let s;
    try {
      s = stat(`/proc/${pid}/stat`);
    } catch {
      continue;
    }
    byKind[k] = (byKind[k] ?? 0) + s.ticks;
    rssPages += s.rssPages;
    if (k === "renderer") renderers[pid] = s.ticks;
    let tids = [];
    try {
      tids = readdirSync(`/proc/${pid}/task`);
    } catch {
      continue;
    }
    for (const tid of tids) {
      try {
        const t = stat(`/proc/${pid}/task/${tid}/stat`);
        // Collapse numbered pools: "ThreadPoolForeg" etc. are already short;
        // strip trailing digits so "CompositorTileW3" joins its siblings.
        const name = `${k}/${t.comm.replace(/\d+$/, "")}`;
        byThread[name] = (byThread[name] ?? 0) + t.ticks;
      } catch {
        /* thread exited */
      }
    }
  }
  return { at: performance.now(), byKind, byThread, renderers, rssPages };
}

/** Percent of one core per bucket between two samples. */
export function delta(a, b) {
  const secs = (b.at - a.at) / 1000;
  const pct = (x, y) => Math.round(((y - (x ?? 0)) / TICK / secs) * 1000) / 10;
  const kinds = {};
  for (const k of Object.keys(b.byKind))
    kinds[k] = pct(a.byKind[k], b.byKind[k]);
  const threads = {};
  for (const k of Object.keys(b.byThread)) {
    const v = pct(a.byThread[k], b.byThread[k]);
    if (v >= 0.5) threads[k] = v;
  }
  const sortedThreads = Object.fromEntries(
    Object.entries(threads).sort((x, y) => y[1] - x[1]),
  );
  const total =
    Math.round(Object.values(kinds).reduce((s, v) => s + v, 0) * 10) / 10;
  return {
    seconds: Math.round(secs * 10) / 10,
    totalPct: total,
    byKindPct: kinds,
    topThreadsPct: sortedThreads,
    rssMB: Math.round((b.rssPages * 4096) / 1048576),
  };
}

/** Move every thread of every process in the tree onto a CPU set. */
export function pinTree(root, cpuSet) {
  for (const pid of processTree(root)) {
    try {
      execFileSync("taskset", ["-a", "-c", "-p", cpuSet, String(pid)], {
        stdio: "ignore",
      });
    } catch {
      /* exited meanwhile */
    }
  }
}
