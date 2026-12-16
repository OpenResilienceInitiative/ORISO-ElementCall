/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/*
 * Perf rig probe (B6). Injected with `addInitScript` into the client under
 * test BEFORE the app runs. It only counts; it never changes behaviour, except
 * for the opt-in ablations at the bottom, which the runner enables by name to
 * measure what a piece of work costs by switching it off.
 *
 * Plain script, no imports: Playwright serialises it into the page.
 * Everything lands on `window.__perf`, which the runner reads at the start and
 * end of each measuring window.
 */
(() => {
  if (window.__perf) return;
  const counters = {
    raf: 0,
    timeouts: 0,
    intervals: 0,
    reactCommits: 0,
    console: 0,
    idbWrites: 0,
    getStats: { peerConnection: 0, receiver: 0, sender: 0 },
    longTasks: 0,
    longTaskMs: 0,
    loafs: 0,
    loafBlockingMs: 0,
  };
  const pcs = [];
  const perf = (window.__perf = { counters, pcs, ablations: [] });
  const ablateSoon = new Set(window.__perfAblate || []);

  // --- WebRTC: keep every peer connection; count getStats by caller kind.
  const PC = window.RTCPeerConnection;
  const pcGetStats = PC.prototype.getStats;
  perf.pcGetStats = (pc) => pcGetStats.call(pc); // the runner's own, uncounted
  PC.prototype.getStats = function (...args) {
    counters.getStats.peerConnection++;
    return pcGetStats.apply(this, args);
  };
  const recvGetStats = RTCRtpReceiver.prototype.getStats;
  RTCRtpReceiver.prototype.getStats = function (...args) {
    counters.getStats.receiver++;
    return recvGetStats.apply(this, args);
  };
  const sendGetStats = RTCRtpSender.prototype.getStats;
  RTCRtpSender.prototype.getStats = function (...args) {
    counters.getStats.sender++;
    return sendGetStats.apply(this, args);
  };
  window.RTCPeerConnection = new Proxy(PC, {
    construct(target, args, newTarget) {
      const pc = Reflect.construct(target, args, newTarget);
      pcs.push(pc);
      return pc;
    },
  });

  // --- Loops: rAF callbacks and timer callbacks actually run.
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) =>
    raf((ts) => {
      counters.raf++;
      cb(ts);
    });
  const st = window.setTimeout.bind(window);
  window.setTimeout = (cb, ms, ...rest) =>
    typeof cb === "function"
      ? st(
          (...a) => {
            counters.timeouts++;
            cb(...a);
          },
          ms,
          ...rest,
        )
      : st(cb, ms, ...rest);
  const si = window.setInterval.bind(window);
  window.setInterval = (cb, ms, ...rest) =>
    typeof cb === "function"
      ? si(
          (...a) => {
            counters.intervals++;
            cb(...a);
          },
          ms,
          ...rest,
        )
      : si(cb, ms, ...rest);

  // --- React commits, through the devtools hook React looks for at load.
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE: () => {},
    onScheduleFiberRoot: () => {},
    onCommitFiberRoot: () => {
      counters.reactCommits++;
    },
    onCommitFiberUnmount: () => {},
    onPostCommitFiberRoot: () => {},
  };

  // --- Logging volume: console calls (rageshake wraps console after us) and
  // IndexedDB writes (rageshake's log store flushes there).
  for (const level of ["log", "info", "warn", "error", "debug", "trace"]) {
    const orig = console[level];
    console[level] = function (...args) {
      counters.console++;
      return orig.apply(this, args);
    };
  }
  for (const m of ["add", "put"]) {
    const orig = IDBObjectStore.prototype[m];
    IDBObjectStore.prototype[m] = function (...args) {
      counters.idbWrites++;
      return orig.apply(this, args);
    };
  }

  // --- Long tasks and long animation frames.
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        counters.longTasks++;
        counters.longTaskMs += e.duration;
      }
    }).observe({ type: "longtask", buffered: true });
  } catch {}
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        counters.loafs++;
        counters.loafBlockingMs += e.blockingDuration ?? 0;
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch {}

  // --- AudioContexts: how many exist and how many are running. Each running
  // one keeps an audio render thread busy whether or not it plays anything.
  const contexts = [];
  const AC = window.AudioContext;
  window.AudioContext = new Proxy(AC, {
    construct(target, args, newTarget) {
      const ctx = Reflect.construct(target, args, newTarget);
      contexts.push(ctx);
      if (ablateSoon.has("audioctx")) {
        // Price idle contexts: hold every one suspended.
        ctx.resume = () => Promise.resolve();
        setTimeout(() => void ctx.suspend(), 0);
      }
      return ctx;
    },
  });

  perf.snapshot = () => ({
    ...JSON.parse(JSON.stringify(counters)),
    audioContexts: contexts.filter((c) => c.state !== "closed").length,
    audioContextsRunning: contexts.filter((c) => c.state === "running").length,
  });

  // --- Ablations: switch one piece of work off to price it. Opt-in only;
  // the runner sets `window.__perfAblate` before this script runs.
  const ablate = new Set(window.__perfAblate || []);
  perf.ablations = [...ablate];

  // backdrop: the call backdrop draws nothing at all (upper bound of what any
  // backdrop optimisation can save).
  // backdrop-still: the backdrop shows one still picture and does no more
  // work (what a paused backdrop costs, e.g. while hidden or covered).
  // Works for the animated pond (<oriso-pond>) and the procedural scenes
  // (<oriso-scene>); "pond" and "pond-still" are kept as aliases.
  const none = ablate.has("backdrop") || ablate.has("pond");
  const still = ablate.has("backdrop-still") || ablate.has("pond-still");
  if (none || still) {
    const define = customElements.define.bind(customElements);
    customElements.define = (name, ctor, opts) => {
      if (name === "oriso-pond") {
        if (none) {
          ctor.prototype.loop = function () {};
          ctor.prototype.frame = function () {};
        } else {
          ctor.prototype.loop = function () {
            this.frame();
          };
        }
      } else if (name === "oriso-scene") {
        const connected = ctor.prototype.connectedCallback;
        ctor.prototype.connectedCallback = function () {
          if (none) this.style.display = "none";
          else this.setAttribute("lod", "0");
          return connected.call(this);
        };
      }
      return define(name, ctor, opts);
    };
  }

  // stats: the app's per-track stats polling answers instantly with an empty
  // report. The runner's own KPI reads use the peer connection and are
  // unaffected. LiveKit's own receiver/sender monitoring is caught too, and
  // reported separately by the getStats counters above.
  if (ablate.has("stats")) {
    const empty = () => Promise.resolve(new Map());
    RTCRtpReceiver.prototype.getStats = function () {
      counters.getStats.receiver++;
      return empty();
    };
    RTCRtpSender.prototype.getStats = function () {
      counters.getStats.sender++;
      return empty();
    };
  }

  // rageshake: the rageshake log capture (format every line, keep it, flush
  // it to IndexedDB) becomes a no-op. Console output itself stays, and so
  // does every other IndexedDB user (the crypto store among them).
  if (ablate.has("rageshake")) {
    let logger;
    Object.defineProperty(window, "mx_rage_logger", {
      configurable: true,
      get: () => logger,
      set: (value) => {
        logger = value;
        if (value) value.log = () => {};
      },
    });
  }
})();
