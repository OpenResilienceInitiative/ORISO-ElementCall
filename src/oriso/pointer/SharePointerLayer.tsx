/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import {
  type CSSProperties,
  type FC,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { BehaviorSubject } from "rxjs";

import {
  useOrisoIdentity,
  useOrisoStage,
  useShownName,
} from "../useOrisoIdentities";
import { fallbackIdentity } from "../identity";
import { OrisoPersonIcon } from "../OrisoPersonIcon";
import {
  fromVideoPoint,
  layoutScale,
  localBox,
  localPoint,
  toVideoPoint,
} from "./geometry";
import { type PointerChannel, type RemotePointer } from "./PointerChannel";
import { createThrottle } from "./throttle";
import styles from "./SharePointerLayer.module.css";

/** How long a pointer stays visible after it last moved. */
export const POINTER_IDLE_MS = 1500;

/** How long a pointer that just started shows its name (calm pointers). */
export const FRESH_NAME_MS = 2000;

/** How stale the measured box may get before a new position re-measures. */
const REMEASURE_MS = 250;

/** The person's icon inside the drop, in px. */
const ICON_PX = 26;

export interface PointerContextValue {
  channel: PointerChannel;
  /** Whether MY pointer is being shown to the others (the hand's menu). */
  pointing: boolean;
  /** The Matrix display name for a user, for the label. */
  displayNameOf: (userId: string) => string;
  /**
   * My own Matrix user ID: while I point, I see my own pointer too (the
   * others see exactly this one), in my colour and with my icon.
   */
  ownUserId?: string | null;
  /**
   * Who has the floor. Only their pointer carries a name tag and a ring;
   * the others show their icon, and their name only for `FRESH_NAME_MS`
   * after they start (calm pointers, Frank 8 Dec 2026, #234).
   */
  speakerUserId?: string | null;
  /** At most this many pointers are drawn: the most recently active. */
  maxPointers?: number;
  /**
   * This device is short of CPU (`usePointerPressure`): one pointer, the
   * speaker's where they point, and no easing between positions.
   */
  constrained?: boolean;
}

interface Box {
  /** The video element's box, relative to this layer. */
  left: number;
  top: number;
  width: number;
  height: number;
  videoWidth: number;
  videoHeight: number;
}

const NO_BOX: Box = {
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  videoWidth: 0,
  videoHeight: 0,
};

/**
 * The shared video inside the tile this layer sits in, if any, in the
 * layer's OWN pixels — not the viewport's. The tile may be scaled (it grows
 * in from `scale(0)`), and the dots are placed with a `translate()` that the
 * same scale applies to again; see `layoutScale`.
 */
function measure(layer: HTMLElement): Box {
  const own = layer.getBoundingClientRect();
  const video = layer.parentElement?.querySelector("video") ?? null;
  const scale = layoutScale(own.width, layer.offsetWidth);
  const b = localBox(own, video?.getBoundingClientRect() ?? own, scale);
  return {
    ...b,
    videoWidth: video?.videoWidth ?? 0,
    videoHeight: video?.videoHeight ?? 0,
  };
}

interface Props {
  /** The sharer's LiveKit identity: which screen these pointers are on. */
  share: string;
  /** My own share: I see the others' pointers but do not point at it. */
  local: boolean;
}

/**
 * The laser pointers on one shared screen.
 *
 * Sits over the screen-share tile with `pointer-events: none`, so it never
 * takes a click from the tile under it. While my pointer is on, it follows
 * the mouse (or a finger) over the tile — listening on the TILE, not on
 * itself — and sends where on the shared picture it is. Everybody else's
 * pointer is a drop in their ORISO colour with their icon inside; its tip is
 * the exact point.
 *
 * Positions never render React: each one writes the drop's `transform`,
 * which the compositor eases (measured in #234: no layout, no paint per
 * move). React renders only when somebody starts or stops pointing.
 */
export const SharePointerLayer: FC<Props> = (props) => {
  const ctx = useOrisoStage().pointer ?? null;
  return ctx === null ? null : <Layer {...props} ctx={ctx} />;
};

/** Where on the picture; `at` tells a repeated message from an old one. */
type Position = { x: number; y: number; at?: number } | null;
/** Subscribes `apply` to one pointer's positions; returns the unsubscribe. */
type Track = (apply: (p: Position) => void) => () => void;

interface Geometry {
  box: { current: Box };
  /** Called when the box changed: every drop re-applies its position. */
  listeners: { current: Set<() => void> };
  /** Re-measures if the box is older than `REMEASURE_MS`. */
  freshen: () => void;
}

interface Pointing {
  identity: string;
  userId: string;
}

/**
 * Who points on this screen, at most `max` of them: a new array only when
 * that set changes, in a stable order — the channel moves a sender to the
 * end on every position, which must not re-render anything.
 *
 * A drawn pointer keeps its slot for as long as it points; somebody who
 * starts while all slots are taken waits until one of them stops (#240
 * review: with four people pointing and the most recently active winning,
 * every message swapped one out and names flashed). The one exception is
 * `prefer`, the speaker: when they start, they take the slot of the least
 * recently active — once, and they keep it, so nothing churns.
 *
 * Slots are each viewer's own: two people can see a different three when
 * more point than fit. A sender holding still is dropped by the channel
 * after its time-to-live only when other traffic arrives; until then its
 * drop just fades (`POINTER_IDLE_MS`) and keeps its slot.
 */
function usePointing(
  pointers$: PointerChannel["pointers$"],
  share: string,
  max: number,
  prefer: string | null,
): readonly Pointing[] {
  const pick = useCallback(
    (
      m: ReadonlyMap<string, readonly RemotePointer[]>,
      was: readonly Pointing[],
    ): readonly Pointing[] => {
      // Most recently active last, as the channel lists them.
      const all = m.get(share) ?? [];
      const present = new Set(all.map((p) => p.identity));
      let kept = was.filter((w) => present.has(w.identity)).slice(0, max);
      const drawn = new Set(kept.map((w) => w.identity));
      const waiting = all.filter((p) => !drawn.has(p.identity));
      // The speaker claims a slot from the least recently active.
      const speaker = waiting.find((p) => p.userId === prefer);
      if (speaker && kept.length >= max && max > 0) {
        const rank = new Map(all.map((p, i) => [p.identity, i]));
        const out = kept
          .filter((w) => w.userId !== prefer)
          .reduce<Pointing | null>(
            (o, w) =>
              o === null ||
              (rank.get(w.identity) ?? 0) < (rank.get(o.identity) ?? 0)
                ? w
                : o,
            null,
          );
        if (out) kept = kept.filter((w) => w !== out);
      }
      // Free slots go to the speaker first, then the most recently active.
      const candidates = [
        ...waiting.filter((p) => p.userId === prefer),
        ...waiting.filter((p) => p.userId !== prefer).reverse(),
      ];
      const chosen = new Set(
        candidates
          .slice(0, Math.max(0, max - kept.length))
          .map((p) => p.identity),
      );
      // In the channel's order, so several starting at once keep theirs.
      const added = waiting
        .filter((p) => chosen.has(p.identity))
        .map(({ identity, userId }) => ({ identity, userId }));
      return added.length === 0 && kept.length === was.length
        ? was
        : [...kept, ...added];
    },
    [share, max, prefer],
  );
  const [who, setWho] = useState<readonly Pointing[]>(() =>
    pick(pointers$.value, []),
  );
  useEffect(() => {
    const sub = pointers$.subscribe((m) => setWho((was) => pick(m, was)));
    return (): void => sub.unsubscribe();
  }, [pointers$, pick]);
  return who;
}

const Layer: FC<Props & { ctx: PointerContextValue }> = ({
  share,
  local,
  ctx,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const box = useRef<Box>(NO_BOX);
  const listeners = useRef(new Set<() => void>());
  const measuredAt = useRef(-Infinity);
  // The person sharing does not point at their own screen (#234).
  const sending = ctx.pointing && !local;
  const { channel } = ctx;
  const speaker = ctx.speakerUserId ?? null;
  const constrained = ctx.constrained === true;
  const who = usePointing(
    channel.pointers$,
    share,
    constrained ? 1 : (ctx.maxPointers ?? Infinity),
    speaker,
  );

  const remeasure = useCallback((): void => {
    const layer = ref.current;
    if (layer === null) return;
    box.current = measure(layer);
    measuredAt.current = performance.now();
    for (const l of listeners.current) l();
  }, []);
  const geometry = useMemo<Geometry>(
    () => ({
      box,
      listeners,
      freshen: (): void => {
        if (performance.now() - measuredAt.current > REMEASURE_MS) remeasure();
      },
    }),
    [remeasure],
  );

  // Keep the box current: the tile resizes (grove band, spotlight,
  // maximised) and the video's own size arrives with its metadata.
  useLayoutEffect(() => {
    const layer = ref.current;
    if (layer === null) return;
    remeasure();
    // A ResizeObserver does not see transforms, so a box first measured
    // mid-animation would never be corrected by it; `measure` works in the
    // layer's own pixels for that reason, and `freshen` keeps it current.
    const ro = new ResizeObserver(remeasure);
    ro.observe(layer);
    const video = layer.parentElement?.querySelector("video") ?? null;
    video?.addEventListener("loadedmetadata", remeasure);
    video?.addEventListener("resize", remeasure);
    return (): void => {
      ro.disconnect();
      video?.removeEventListener("loadedmetadata", remeasure);
      video?.removeEventListener("resize", remeasure);
    };
  }, [remeasure]);

  // My own pointer shows what the others get: the same ~16 positions a
  // second, not every mouse event.
  const mine$ = useMemo(() => new BehaviorSubject<Position>(null), []);
  const echo = useMemo(
    () => createThrottle<Position>((p) => mine$.next(p)),
    [mine$],
  );
  // Mounted only while I point somewhere: a render on/off, not per move.
  const [echoShown, setEchoShown] = useState(false);
  useEffect(() => {
    const sub = mine$.subscribe((p) => setEchoShown(p !== null));
    return (): void => sub.unsubscribe();
  }, [mine$]);

  useEffect(() => {
    const layer = ref.current;
    const tile = layer?.parentElement;
    if (!sending || !layer || !tile) return;
    let rect: { own: DOMRect; scale: number; at: number } | null = null;
    const onMove = (e: PointerEvent): void => {
      const t = performance.now();
      // No layout read per move: the layer's place is kept for a moment.
      if (rect === null || t - rect.at > REMEASURE_MS) {
        const own = layer.getBoundingClientRect();
        rect = { own, scale: layoutScale(own.width, layer.offsetWidth), at: t };
        geometry.freshen();
      }
      const at = localPoint(rect.own, e.clientX, e.clientY, rect.scale);
      const b = box.current;
      const p = toVideoPoint(
        at.x - b.left,
        at.y - b.top,
        b.width,
        b.height,
        b.videoWidth,
        b.videoHeight,
      );
      channel.point(share, p);
      echo.push(p);
    };
    const onLeave = (): void => {
      channel.point(share, null);
      echo.cancel();
      mine$.next(null);
    };
    tile.addEventListener("pointermove", onMove);
    tile.addEventListener("pointerleave", onLeave);
    return (): void => {
      tile.removeEventListener("pointermove", onMove);
      tile.removeEventListener("pointerleave", onLeave);
      channel.point(share, null);
      echo.cancel();
      mine$.next(null);
    };
  }, [sending, channel, share, echo, mine$, geometry]);

  // One stable track per person: somebody joining must not restart the
  // others' drops (which would also replay their "just started" name).
  const trackCache = useRef<{
    channel: PointerChannel;
    share: string;
    byIdentity: Map<string, Track>;
  } | null>(null);
  const tracks = useMemo(() => {
    let cache = trackCache.current;
    if (cache === null || cache.channel !== channel || cache.share !== share)
      cache = trackCache.current = { channel, share, byIdentity: new Map() };
    const byIdentity = cache.byIdentity;
    // Forget who no longer points here: the cache stays as small as the call.
    const drawn = new Set(who.map((w) => w.identity));
    for (const identity of byIdentity.keys())
      if (!drawn.has(identity)) byIdentity.delete(identity);
    for (const { identity } of who)
      if (!byIdentity.has(identity))
        byIdentity.set(identity, (apply) => {
          const sub = channel.pointers$.subscribe((m) => {
            const p = m.get(share)?.find((q) => q.identity === identity);
            apply(p ? { x: p.x, y: p.y, at: p.at } : null);
          });
          return (): void => sub.unsubscribe();
        });
    return byIdentity;
  }, [who, channel, share]);
  const mineTrack = useCallback<Track>(
    (apply) => {
      const sub = mine$.subscribe(apply);
      return (): void => sub.unsubscribe();
    },
    [mine$],
  );

  const own = ctx.ownUserId ?? null;
  return (
    <div
      ref={ref}
      className={styles.layer}
      data-testid="oriso-pointer-layer"
      data-pointing={sending ? "true" : undefined}
      // Short of CPU: no easing, a frame only per position.
      data-jump={constrained ? "true" : undefined}
      aria-hidden="true"
    >
      {who.map(({ identity, userId }) => (
        <PointerDrop
          key={identity}
          userId={userId}
          track={tracks.get(identity)!}
          geometry={geometry}
          displayName={ctx.displayNameOf(userId)}
          named={userId === speaker}
        />
      ))}
      {sending && echoShown && own !== null && (
        <PointerDrop
          key={LOCAL_ECHO}
          userId={own}
          track={mineTrack}
          geometry={geometry}
          displayName={ctx.displayNameOf(own)}
          named={own === speaker}
          mine
        />
      )}
    </div>
  );
};

/** The key of my own pointer; no LiveKit identity looks like this. */
const LOCAL_ECHO = "local-echo";

/**
 * Room the drop and its name need to the right of and below the point, in
 * px; with less, they turn inward. Pixels, not a share of the picture: on a
 * phone's narrow share a name at 55% across ran off the edge.
 */
const FLIP_X_ROOM_PX = 240;
const FLIP_Y_ROOM_PX = 48;

/**
 * As React writes a boolean data attribute: "true", or absent. Only on a
 * change: rewriting the same value still invalidates the element's style.
 */
function flag(el: HTMLElement, name: string, on: boolean): void {
  if (el.hasAttribute(name) === on) return;
  if (on) el.setAttribute(name, "true");
  else el.removeAttribute(name);
}

/**
 * One pointer, positioned without React: each new position writes the
 * `transform` (the compositor eases it, see the CSS) and the flips, and
 * wakes it; it fades by itself when nothing new comes.
 *
 * A drop with a tip: its square corner is the exact point, the person's icon
 * sits inside (`OrisoPersonIcon`, ADR 0001), and the name tag beside it is
 * shown for the speaker and, for `FRESH_NAME_MS`, for one that just started.
 */
const PointerDrop: FC<{
  userId: string;
  track: Track;
  geometry: Geometry;
  displayName: string;
  /** The speaker's: name tag and ring for as long as they have the floor. */
  named: boolean;
  mine?: boolean;
}> = ({ userId, track, geometry, displayName, named, mine }) => {
  const published = useOrisoIdentity(userId, displayName);
  // The pointer only exists in an ORISO call, but if the stage is not
  // enabled the person still gets the same stand-in a tile would.
  const identity = published ?? fallbackIdentity(userId, displayName);
  const name = useShownName(displayName, published, userId);
  const { parentUrl = null } = useOrisoStage();
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    let last: Position = null;
    let idle: ReturnType<typeof setTimeout> | undefined;
    let fresh: ReturnType<typeof setTimeout> | undefined;
    const place = (): void => {
      const el = ref.current;
      if (el === null || last === null) return;
      const b = geometry.box.current;
      const { left, top } = fromVideoPoint(
        last,
        b.width,
        b.height,
        b.videoWidth,
        b.videoHeight,
      );
      el.style.transform = `translate(${b.left + left}px, ${b.top + top}px)`;
      // The picture's corners: the room is to its edges, not to the bars.
      const start = fromVideoPoint(
        { x: 0, y: 0 },
        b.width,
        b.height,
        b.videoWidth,
        b.videoHeight,
      );
      const end = fromVideoPoint(
        { x: 1, y: 1 },
        b.width,
        b.height,
        b.videoWidth,
        b.videoHeight,
      );
      const right = end.left - left;
      // Inward only where that side has more room; the CSS keeps a name
      // within half the picture, so the roomier side always holds it.
      flag(
        el,
        "data-flip-x",
        right < FLIP_X_ROOM_PX && right < left - start.left,
      );
      flag(el, "data-flip-y", end.top - top < FLIP_Y_ROOM_PX);
    };
    const off = track((p) => {
      const el = ref.current;
      if (el === null) return;
      if (p === null) {
        last = null;
        flag(el, "data-idle", true);
        return;
      }
      // Nothing new: another person's message. A repeat of the same spot
      // still wakes it, as every message did before (#234 keeps that).
      if (last !== null && last.x === p.x && last.y === p.y && last.at === p.at)
        return;
      if (last === null) {
        // Just started (or back after leaving): say who it is, briefly.
        flag(el, "data-fresh", true);
        clearTimeout(fresh);
        fresh = setTimeout(() => flag(el, "data-fresh", false), FRESH_NAME_MS);
      }
      last = p;
      geometry.freshen();
      place();
      flag(el, "data-idle", false);
      clearTimeout(idle);
      idle = setTimeout(() => flag(el, "data-idle", true), POINTER_IDLE_MS);
    });
    const listeners = geometry.listeners.current;
    listeners.add(place);
    return (): void => {
      off();
      listeners.delete(place);
      clearTimeout(idle);
      clearTimeout(fresh);
    };
  }, [track, geometry]);

  const style = {
    "--oriso-pointer-bg": identity.bg,
    "--oriso-pointer-ink": identity.ink,
  } as CSSProperties;
  return (
    <div
      ref={ref}
      className={styles.pointer}
      style={style}
      // Hidden until the first position is written.
      data-idle="true"
      data-testid="oriso-pointer"
      data-user={userId}
      data-mine={mine ? "true" : undefined}
      data-named={named ? "true" : undefined}
    >
      <span className={styles.drop}>
        {/* A person's icon: one source, one renderer (ADR 0001). */}
        <OrisoPersonIcon
          identity={identity}
          size={ICON_PX}
          parentUrl={parentUrl}
        />
      </span>
      <span className={styles.tag} data-testid="oriso-pointer-name">
        {name}
      </span>
    </div>
  );
};
