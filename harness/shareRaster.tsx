/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * B11, for the product owner's visual check: two windows of the same call
 * side by side. On the left a counsellor who may arrange the Kreis, on the
 * right somebody who only sees it. Drag a form on the left — it moves on the
 * right after the simulated network delay. The counter shows how many
 * messages each gesture sent.
 *
 * The real `Grid`, the real `OrisoGroveLayout` (Kreis and the new
 * "Bildschirm im Kreis"), upstream's real `SpotlightLandscapeLayout` (the
 * right-side view as today), real `GridTile` / `SpotlightTile`. The
 * cameras and the shared screen are canvas captures; the network between the
 * two windows is an in-page bus running the real arrangement logic
 * (`arrangement.ts`) with a delay. What this is NOT: a running call — the
 * measured numbers come from the local rig.
 *
 *   ?n=<count>          people (default 6)
 *   ?call=audio|video   (default video)
 *   ?share=1            somebody shares a screen
 *   ?view=kreis|spotlight   the right-hand window's view when sharing
 *   ?base=kreis|hain|felder|kacheln   the group view before the share
 *   ?latency=<ms>       the simulated network delay (default 150)
 *   ?panes=1            only the counsellor's window
 */
import {
  type ReactNode,
  StrictMode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { BehaviorSubject, of } from "rxjs";
import { animated } from "@react-spring/web";
import { TooltipProvider } from "@vector-im/compound-web";
import { Track } from "livekit-client";
import classNames from "classnames";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { type MatrixRTCSession } from "matrix-js-sdk/lib/matrixrtc";

import { Grid, type TileProps } from "../src/grid/Grid";
import { makeSpotlightLandscapeLayout } from "../src/grid/SpotlightLandscapeLayout";
import { makeOrisoGroveLayout } from "../src/grid/OrisoGroveLayout";
import {
  defaultPipAlignment,
  defaultSpotlightAlignment,
} from "../src/grid/CallLayout";
import {
  EncryptionStatus,
  RemoteUserMediaViewModel,
  ScreenShareViewModel,
} from "../src/state/MediaViewModel";
import {
  GridTileViewModel,
  SpotlightTileViewModel,
} from "../src/state/TileViewModel";
import { constant } from "../src/state/Behavior";
import { GridTile } from "../src/tile/GridTile";
import { SpotlightTile } from "../src/tile/SpotlightTile";
import {
  OrisoShapeStore,
  OrisoShapesContext,
} from "../src/oriso/useOrisoShape";
import { Atmosphere } from "../src/oriso/Atmosphere";
import { type OrisoIdentity } from "../src/oriso/identity";
import { rectangularStage, roundStage } from "../src/oriso/shape";
import { OrisoStageContext } from "../src/oriso/useOrisoIdentities";
import { type OrisoView, OrisoViewContext } from "../src/oriso/useOrisoView";
import { ReactionsSenderProvider } from "../src/reactions/useReactionsSender";
import { type CallViewModel } from "../src/state/CallViewModel/CallViewModel";
import styles from "../src/room/InCallView.module.css";
import de from "../locales/de/app.json";
import en from "../locales/en/app.json";
import "../src/index.css";

void i18n.use(initReactI18next).init({
  lng: "de",
  fallbackLng: "en",
  defaultNS: "app",
  keySeparator: ".",
  nsSeparator: false,
  resources: { de: { app: de }, en: { app: en } },
  interpolation: { escapeValue: false },
});

const params = new URLSearchParams(window.location.search);
const count = Math.max(3, Number(params.get("n") ?? 6));
const video = params.get("call") !== "audio";
const latency = Math.max(0, Number(params.get("latency") ?? 150));
const panes = params.get("panes") === "1" ? 1 : 2;
const initialShare = params.get("share") === "1";
const initialRightView =
  params.get("view") === "spotlight" ? "spotlight" : "kreis";
const baseParam = params.get("base");
const initialBase: OrisoView =
  baseParam === "hain" || baseParam === "felder" || baseParam === "kacheln"
    ? baseParam
    : "kreis";

const CAST: { name: string; identity: OrisoIdentity }[] = [
  ["Beratung · Frau Keller", "hedgehog.svg", "#EAD9C2", "#4D4000"],
  ["ruhiger Fuchs 432", "fox.svg", "#62937A", "#FBF4D3"],
  ["naher Otter 303", "otter.svg", "#E9C3C0", "#410001"],
  ["helle Eule 118", "owl.svg", "#5E8C6A", "#FBF4D3"],
  ["klare Biene 641", "bee.svg", "#E2C46B", "#4D4000"],
  ["warmer Hase 962", "hare.svg", "#C8D7E6", "#233B63"],
  ["stilles Eichhorn 255", "squirrel.svg", "#D9CBB8", "#2A1E10"],
  ["feiner Igel 870", "hedgehog.svg", "#C9E0C3", "#1B3A12"],
].map(([name, file, bg, ink]) => ({
  name,
  identity: { kind: "animal", file, bg, ink, name },
}));

function cameraStream(bg: string, seed: number): MediaStream {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext("2d")!;
  const paint = (t: number): void => {
    const g = ctx.createLinearGradient(0, 0, 640, 480);
    g.addColorStop(0, "#3b4250");
    g.addColorStop(1, bg);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 640, 480);
    const sway = Math.sin(t / 900 + seed) * 12;
    ctx.fillStyle = "#e8c9a8";
    ctx.beginPath();
    ctx.arc(320 + sway, 200, 86, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2f3a4a";
    ctx.beginPath();
    ctx.ellipse(320 + sway, 470, 190, 150, 0, Math.PI, 0);
    ctx.fill();
    requestAnimationFrame(paint);
  };
  requestAnimationFrame(paint);
  return canvas.captureStream(15);
}

function screenStream(): MediaStream {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fbfaf8";
  ctx.fillRect(0, 0, 1280, 720);
  ctx.fillStyle = "#2f5d50";
  ctx.fillRect(0, 0, 1280, 96);
  ctx.fillStyle = "#ffffff";
  ctx.font = "600 44px Inter, sans-serif";
  ctx.fillText("Wochenplan – was hat geholfen?", 56, 64);
  ctx.fillStyle = "#2d2c28";
  ctx.font = "400 30px Inter, sans-serif";
  ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag"].forEach(
    (row, i) => {
      ctx.fillStyle = "#2d2c28";
      ctx.fillText(row, 72, 190 + i * 96);
      ctx.fillStyle = ["#62937A", "#E9C3C0", "#E2C46B", "#C8D7E6", "#5E8C6A"][
        i
      ];
      ctx.fillRect(400, 160 + i * 96, 220 + ((i * 173) % 480), 44);
    },
  );
  return canvas.captureStream(5);
}

function trackRef(
  id: string,
  stream: MediaStream,
  source: Track.Source,
): RemoteUserMediaViewModel["video$"]["value"] {
  const track = {
    kind: "video",
    source,
    attach(el: HTMLMediaElement): HTMLMediaElement {
      el.srcObject = stream;
      void el.play().catch(() => {});
      return el;
    },
    detach(el: HTMLMediaElement): HTMLMediaElement {
      el.srcObject = null;
      return el;
    },
  };
  const publication = {
    trackSid: `TR_${id}_${source}`,
    source,
    kind: "video",
    isMuted: false,
    isSubscribed: true,
    track,
    dimensions:
      source === Track.Source.ScreenShare
        ? { width: 1280, height: 720 }
        : { width: 640, height: 480 },
  };
  const participant = {
    sid: `PA_${id}`,
    identity: id,
    isLocal: false,
    on(): unknown {
      return participant;
    },
    off(): unknown {
      return participant;
    },
    getTrackPublication: (): unknown => publication,
  };
  return {
    participant,
    publication,
    source,
  } as unknown as RemoteUserMediaViewModel["video$"]["value"];
}

function fake<T extends object>(
  prototype: T,
  fields: Record<string, unknown>,
): T {
  const vm = Object.create(prototype) as T;
  for (const [key, value] of Object.entries(fields))
    Object.defineProperty(vm, key, { value, enumerable: true });
  return vm;
}

/** Who speaks: everybody in turn, a few seconds each. */
const speaking = Array.from(
  { length: count },
  (_, i) => new BehaviorSubject(i === 1),
);
let speaker = 1;
setInterval(() => {
  speaking[speaker].next(false);
  speaker = (speaker + 1) % count;
  speaking[speaker].next(true);
}, 3500);

const streams = Array.from({ length: count }, (_, i) =>
  video ? cameraStream(CAST[i % CAST.length].identity.bg, i) : null,
);

function person(i: number): RemoteUserMediaViewModel {
  const { name } = CAST[i % CAST.length];
  const id = `person-${i}`;
  const stream = streams[i];
  return fake(RemoteUserMediaViewModel.prototype, {
    id,
    userId: `@${id}:oriso.test`,
    local: false,
    video$: constant(
      stream ? trackRef(id, stream, Track.Source.Camera) : undefined,
    ),
    videoEnabled$: constant(stream !== null),
    unencryptedWarning$: constant(false),
    encryptionStatus$: constant(EncryptionStatus.Okay),
    focusUrl$: constant(undefined),
    displayName$: constant(name),
    mxcAvatarUrl$: constant(undefined),
    speaking$: speaking[i],
    audioEnabled$: constant(true),
    cropVideo$: constant(true),
    handRaised$: constant(null),
    reaction$: constant(null),
    audioStreamStats$: of(undefined),
    videoStreamStats$: of(undefined),
    waitingForMedia$: constant(false),
    localVolume$: constant(1),
    locallyMuted$: constant(false),
    toggleFitContain: () => {},
    toggleLocallyMuted: () => {},
    setLocalVolume: () => {},
    commitLocalVolume: () => {},
  });
}

const people = Array.from({ length: count }, (_, i) => person(i));
const sharedScreen = fake(ScreenShareViewModel.prototype, {
  id: "share-0",
  userId: people[0].userId,
  local: false,
  video$: constant(
    trackRef("person-0", screenStream(), Track.Source.ScreenShare),
  ),
  videoEnabled$: constant(true),
  unencryptedWarning$: constant(false),
  encryptionStatus$: constant(EncryptionStatus.Okay),
  focusUrl$: constant(undefined),
  displayName$: constant(CAST[0].name),
  mxcAvatarUrl$: constant(undefined),
});
const gridTiles = people.map((p) => new GridTileViewModel(constant(p)));
const spotlightTile = new SpotlightTileViewModel(
  constant([sharedScreen]),
  constant(false),
);
const identities = new Map(
  people.map((p, i) => [p.userId, CAST[i % CAST.length].identity]),
);

const statsSubject = new BehaviorSubject({ sent: 0, gestures: 0, lastMs: 0 });

function Tile({
  ref,
  className,
  style,
  targetWidth,
  targetHeight,
  model: tile,
}: TileProps<
  GridTileViewModel | SpotlightTileViewModel,
  HTMLDivElement
>): ReactNode {
  return tile instanceof GridTileViewModel ? (
    <GridTile
      ref={ref}
      vm={tile}
      onOpenProfile={null}
      targetWidth={targetWidth}
      targetHeight={targetHeight}
      className={classNames(className, styles.tile)}
      style={style}
      showSpeakingIndicators
      focusable
    />
  ) : (
    <SpotlightTile
      ref={ref}
      vm={tile}
      expanded={false}
      onToggleExpanded={null}
      targetWidth={targetWidth}
      targetHeight={targetHeight}
      showIndicators={false}
      focusable
      className={classNames(className, styles.tile)}
      style={style}
    />
  );
}

const rtcSession = {
  room: {
    roomId: "!kreis:oriso.test",
    client: {
      getUserId: (): string => "@me:oriso.test",
      getDeviceId: (): string => "HARNESS",
    },
  },
  memberships: [],
  on(): unknown {
    return rtcSession;
  },
  off(): unknown {
    return rtcSession;
  },
} as unknown as MatrixRTCSession;
const callVm = {
  reactions$: constant({}),
  handsRaised$: constant({}),
} as unknown as CallViewModel;

const TOOLBAR = 52;
const VIEW_NAMES: Record<OrisoView, string> = {
  kreis: "Kreis",
  hain: "Hain",
  felder: "Felder",
  kacheln: "Kacheln",
};
const PANE_HEADER = 40;

function Pane({
  who,
  label,
  mayArrange,
  share,
  view,
  base,
  width,
}: {
  who: string;
  label: string;
  mayArrange: boolean;
  share: boolean;
  view: "kreis" | "spotlight";
  base: OrisoView;
  width: number;
}): ReactNode {
  const height = window.innerHeight - TOOLBAR - PANE_HEADER;
  const shapes = useMemo(() => new OrisoShapeStore(), []);
  const bounds$ = useMemo(
    () => new BehaviorSubject({ width, height }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => bounds$.next({ width, height }), [bounds$, width, height]);
  const spotlightMode = share && view === "spotlight";
  const layout = useMemo(() => {
    const inputs = {
      minBounds$: bounds$,
      spotlightAlignment$: new BehaviorSubject(defaultSpotlightAlignment),
      pipAlignment$: new BehaviorSubject(defaultPipAlignment),
    };
    return spotlightMode
      ? (makeSpotlightLandscapeLayout(inputs) as unknown as ReturnType<
          typeof makeOrisoGroveLayout
        >)
      : makeOrisoGroveLayout(inputs);
  }, [bounds$, spotlightMode]);
  const model = useMemo(
    () =>
      spotlightMode
        ? {
            type: "spotlight-landscape",
            spotlight: spotlightTile,
            grid: gridTiles,
            setVisibleTiles: () => {},
          }
        : {
            type: "grid",
            spotlight: share ? spotlightTile : undefined,
            grid: gridTiles,
            setVisibleTiles: () => {},
          },
    [spotlightMode, share],
  );
  const stage = useMemo(
    () => ({
      identities,
      parentUrl: window.location.origin,
      enabled: true,
      audioOnly: !video,
      rectangular: rectangularStage(model.type as never, false),
      round: roundStage(model.type as never, false),
    }),
    [model.type],
  );
  return (
    <section
      className="pane"
      style={{ inlineSize: width }}
      data-pane={who}
      aria-label={label}
    >
      <header className="paneHeader">
        <strong>{label}</strong>
        <span>
          {spotlightMode
            ? "Bildschirm links, Leiste rechts (heute)"
            : share
              ? `Bildschirm in der Mitte (neu), vorher ${VIEW_NAMES[base]}`
              : `Ansicht: ${VIEW_NAMES[base]}`}
        </span>
      </header>
      <div className="paneStage" style={{ blockSize: height }}>
        <OrisoStageContext value={stage}>
          <OrisoShapesContext value={shapes}>
            <OrisoViewContext value={base}>
              <ReactionsSenderProvider rtcSession={rtcSession} vm={callVm}>
                <div className={styles.inRoom} data-oriso="true">
                  <div className={styles.orisoBackdrop} aria-hidden="true">
                    <Atmosphere palette="ruhe" />
                  </div>
                  <Grid
                    className={styles.scrollingGrid}
                    model={model as never}
                    Layout={layout.scrolling as never}
                    Tile={Tile as never}
                  />
                  <Grid
                    className={styles.fixedGrid}
                    style={{ insetBlockStart: 0, height }}
                    model={model as never}
                    Layout={layout.fixed as never}
                    Tile={Tile as never}
                  />
                </div>
              </ReactionsSenderProvider>
            </OrisoViewContext>
          </OrisoShapesContext>
        </OrisoStageContext>
      </div>
    </section>
  );
}

function Page(): ReactNode {
  const [share, setShare] = useState(initialShare);
  const [rightView, setRightView] = useState<"kreis" | "spotlight">(
    initialRightView,
  );
  const [base, setBase] = useState<OrisoView>(initialBase);
  const [stats, setStats] = useState(statsSubject.value);
  useEffect(() => {
    const sub = statsSubject.subscribe(setStats);
    return (): void => sub.unsubscribe();
  }, []);
  const width = Math.floor((window.innerWidth - (panes - 1) * 8) / panes);
  return (
    <div className="page">
      <div className="toolbar" style={{ blockSize: TOOLBAR }}>
        <strong>B11 · Bildschirm teilen im Raster</strong>
        <label>
          <input
            type="checkbox"
            checked={share}
            onChange={(e) => setShare(e.target.checked)}
            data-testid="toggle-share"
          />{" "}
          Bildschirm geteilt
        </label>
        <label>
          Ansicht:{" "}
          <select
            value={base}
            onChange={(e) => setBase(e.target.value as OrisoView)}
            data-testid="base-view"
          >
            {(Object.keys(VIEW_NAMES) as OrisoView[]).map((v) => (
              <option key={v} value={v}>
                {VIEW_NAMES[v]}
              </option>
            ))}
          </select>
        </label>
        {panes === 2 && share && (
          <label>
            Rechtes Fenster:{" "}
            <select
              value={rightView}
              onChange={(e) =>
                setRightView(e.target.value as "kreis" | "spotlight")
              }
              data-testid="right-view"
            >
              <option value="kreis">Bildschirm in der Mitte (neu)</option>
              <option value="spotlight">Bildschirm links (heute)</option>
            </select>
          </label>
        )}
      </div>
      <div className="panes">
        <Pane
          who="@person-0:oriso.test:A"
          label="Frau Keller (Beratung)"
          mayArrange
          share={share}
          view="kreis"
          base={base}
          width={width}
        />
        {panes === 2 && (
          <Pane
            who="@person-2:oriso.test:B"
            label="naher Otter 303"
            mayArrange
            share={share}
            view={rightView}
            base={base}
            width={width}
          />
        )}
      </div>
    </div>
  );
}

// `animated` is imported so the spring host is registered before Grid.
void animated;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <div className="cpd-theme-light">
        <Page />
      </div>
    </TooltipProvider>
  </StrictMode>,
);
