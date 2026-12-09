/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The two-person call, whole: the real `Grid` with the real
 * `EinzelgespraechLayout`, real `MediaView` tiles in the shape store, the
 * call's own stylesheet and the real control bar — at the viewport's size.
 *
 * `orisoStage.tsx` draws the forms directly and cannot show where a name or
 * a toolbar lands, which is what the one-to-one design is about. There is
 * still no LiveKit and no Matrix: who speaks comes from the URL.
 *
 *   ?speaking=none|first|second   who holds the floor
 *   ?muted=first|second           show that person's microphone as off
 *   ?nameSize=normal|gross|sehrGross   the name size (#245, set in the settings)
 *   ?notes=sheet|docked           open "Meine Gesprächsnotiz" (#112) in the
 *                                 view (2b) or docked beside the stage (2a)
 *   ?waiting=<n>                  people knocking, with the Anklopfen switch (#108)
 *   ?call=audio|video             audio: no camera in the bar (2b); video: the
 *                                 dark stage with screen sharing in the bar (5a)
 *   ?camera=off                   a video call with both cameras off: the split
 *                                 circle, as InCallView decides (#2233, D5)
 *   ?header=1                     the ORISO header (title, chip, duration)
 *   ?hostShare=1                  the host's share button over the top left
 *                                 corner, as ORISO-Frontend draws it for a
 *                                 counsellor (`orisoInvite`, #2233)
 *   ?chrome=call|host             call: the header's own window buttons;
 *                                 host: the host's corner buttons drawn
 *                                 over the iframe, as ORISO-Frontend does
 *   ?invite=1                     the counsellor may hand out the call's link
 *                                 (`orisoInvite`); the host answers with a
 *                                 made-up address. "Einladelink senden" in
 *                                 the ⋮; the guest button (#170) comes once
 *                                 somebody knocks (?waiting=1) or the link
 *                                 was asked for
 *   ?names=login|bare             the homeserver holds the login name; with
 *                                 "bare" nobody published a name either
 *   ?artwork=none                 the animal drawings never arrive
 *   ?scheme=light|dark            the person's own scheme, as the host sends
 *                                 it (`theme=`): every ORISO call follows it
 *                                 (ORISO-Frontend#1134). Left out, the page
 *                                 keeps its older fixed look
 *   ?contrast=medium|high         the person's contrast level with ?scheme
 *   ?alone=1                      only me, waiting for the other person (#210):
 *                                 the whole circle and the waiting line
 *   ?arrive=<ms>                  with ?alone=1, the other person arrives
 *                                 after that long and the circle splits
 *   ?waited=<s>                   with ?alone=1, how long I have waited already
 *                                 ("seit 2:05" in the waiting line); with
 *                                 ?call=video my own picture is the stage
 *   ?remoteCamera=phone|laptop    with ?call=video, the other person's camera
 *                                 is on: an upright phone (9:16), shown whole
 *                                 in the landscape stage, or a laptop (16:9),
 *                                 which fills it (`videoFit.ts`)
 *   ?mobile=1                     the phone's full screen (S9, 5d): compact
 *                                 header with ⋮, short bar; on the video stage
 *                                 my own picture is a circle at the bottom left
 *                                 (#2233, D1)
 */
import {
  type CSSProperties,
  StrictMode,
  useEffect,
  useMemo,
  useState,
} from "react";
import useMeasure from "react-use-measure";
import { Track } from "livekit-client";
import { type TrackReference } from "@livekit/components-core";
import { createRoot } from "react-dom/client";
import { BehaviorSubject } from "rxjs";
import { animated } from "@react-spring/web";
import { TooltipProvider } from "@vector-im/compound-web";
import {
  MicOffSolidIcon,
  MicOnSolidIcon,
  OverflowVerticalIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import classNames from "classnames";
import i18n from "i18next";
import { initReactI18next, useTranslation } from "react-i18next";

import { Grid, type TileProps } from "../src/grid/Grid";
import { makeEinzelgespraechLayouts } from "../src/grid/EinzelgespraechLayout";
import { OrisoWaitingContext } from "../src/oriso/waitingAlone";
import { NAME_SIZE_KEY, readNameSize } from "../src/oriso/nameSize";
import {
  defaultPipAlignment,
  defaultSpotlightAlignment,
} from "../src/grid/CallLayout";
import {
  type GridLayout,
  type OneOnOneLayout,
} from "../src/state/layout-types";
import { MediaView } from "../src/tile/MediaView";
import { videoNotesWidth } from "../src/oriso/videoNotesWidth";
import { EncryptionStatus } from "../src/state/MediaViewModel";
import {
  OrisoShapeStore,
  OrisoShapesContext,
  useOrisoShape,
} from "../src/oriso/useOrisoShape";
import { OrisoMobileMenu, OrisoToolbar } from "../src/oriso/OrisoToolbar";
import { OrisoNotes } from "../src/oriso/OrisoNotes";
import { Toast } from "../src/Toast";
import { type OrisoIdentity, shownNameFor } from "../src/oriso/identity";
import { OrisoHeader } from "../src/oriso/OrisoHeader";
import { OrisoGuestFab } from "../src/oriso/OrisoGuestFab";
import { useOrisoGuestsInPlay } from "../src/oriso/useOrisoGuestsInPlay";
import { type InviteLinkReply } from "../src/oriso/inviteLink";
import { readTopic, stageTitle } from "../src/oriso/stageTitle";
import { WaveBand } from "../src/oriso/WaveBand";
import { formatCallDuration } from "../src/oriso/useCallDuration";
import { OrisoStageContext } from "../src/oriso/useOrisoIdentities";
import { makeOneOnOneLayout } from "../src/grid/OneOnOneLayout";
import {
  followsHostAppearance,
  orisoHeaderTone,
} from "../src/oriso/hostAppearance";
import styles from "../src/room/InCallView.module.css";
import de from "../locales/de/app.json";
import en from "../locales/en/app.json";
import "../src/index.css";
// oriso-theme.css comes with index.css, inside layer(compound.custom) as in
// the app; imported again here unlayered it would outrank the brand tag.
import { getUrlParams } from "../src/UrlParams";
import { applyBrandTheme } from "../src/oriso/theme/applyBrandTheme";
import { type LegibilityReport, legibility } from "../src/oriso/legibleText";
import { followVisibleFrame } from "../src/oriso/visibleFrame";

// German, as the call runs for ORISO's people; English where a key is missing.
void i18n.use(initReactI18next).init({
  lng: new URLSearchParams(window.location.search).get("lang") ?? "de",
  fallbackLng: "en",
  defaultNS: "app",
  keySeparator: ".",
  nsSeparator: false,
  resources: { de: { app: de }, en: { app: en } },
  interpolation: { escapeValue: false },
});

const params = new URLSearchParams(window.location.search);
/** ?nameSize=normal|gross|sehrGross — the name size setting (#245). */
const nameSize = readNameSize(params.get("nameSize"));
try {
  // The layouts read it from the setting, as the call does.
  localStorage.setItem(NAME_SIZE_KEY, nameSize);
} catch {
  // A harness without storage keeps the default.
}
// As main.tsx does: the Träger's colours and logo from the call address
// (`orisoPrimary`, `orisoAccent`, `orisoSignal`, `orisoLogo`, read from the
// hash like the real call).
// Applied on load: the Vite dev server injects each CSS import as a <style>
// after the last one it inserted, which would land the default theme after
// the brand tag. The built call loads its CSS as <link>s in <head> first.
const brand = getUrlParams();
window.addEventListener("load", () => applyBrandTheme(brand));
// The rendered legibility check (src/oriso/legibility.rendered.test.ts)
// measures the page through this.
(
  window as unknown as { orisoLegibility: () => LegibilityReport }
).orisoLegibility = (): LegibilityReport => legibility(document.body);
const speaking = params.get("speaking") ?? "first";
const muted = params.get("muted");
const waiting = params.get("waiting");
const callKind = params.get("call");
const video = callKind === "video";
// #2233 (D1/D5): the cameras decide the 1:1, not the call's intent.
const videoStage = video && params.get("camera") !== "off";
const showHeader = params.get("header") === "1";
const chrome = params.get("chrome");
const hostShare = params.get("hostShare") === "1";
const invite = params.get("invite") === "1";
const names = params.get("names");
const noArtwork = params.get("artwork") === "none";
const mobile = params.get("mobile") === "1";
const remoteCamera = params.get("remoteCamera");
const startsAlone = params.get("alone") === "1";
const arriveAfter = params.get("arrive");
// #210: how long I have been waiting alone already, in seconds.
const waitedFor = Number(params.get("waited") ?? "0");
const waitingSince = Date.now() - waitedFor * 1000;

/*
 * ORISO-Frontend#1134: with `?scheme=` the page follows the person's scheme
 * and contrast as every ORISO call does — the same helpers as InCallView.
 */
const hostScheme: "light" | "dark" | null =
  params.get("scheme") === "dark"
    ? "dark"
    : params.get("scheme") === "light"
      ? "light"
      : null;
const hostContrast = params.get("contrast");
const hostContrastLevel: "standard" | "medium" | "high" =
  hostContrast === "medium" || hostContrast === "high"
    ? hostContrast
    : "standard";
const followsHost = followsHostAppearance(hostScheme !== null);
const themeClass = (fallback: string): string =>
  hostScheme === null
    ? fallback
    : `cpd-theme-${hostScheme}${hostContrast === "high" ? "-hc" : ""}`;
// As useTheme does in the call: the scheme class on the body, so the
// canvas behind the stage is the scheme's too.
if (hostScheme !== null) document.body.classList.add(themeClass(""));
if (
  hostScheme !== null &&
  (hostContrast === "medium" || hostContrast === "high")
)
  document.body.dataset.orisoContrastLevel = hostContrast;
/** `?shareFailed=system|blocked|failed`: the notice a failed share shows. */
const shareFailed = params.get("shareFailed");
/** `?hand=first|second`: that person's hand is up, raised 1:40 ago. */
const hand = params.get("hand");
const handRaisedAt = new Date(Date.now() - 100_000);

const PEOPLE: Record<
  string,
  { name: string; login: string; identity: OrisoIdentity }
> = {
  remote: {
    name: "ruhiger Fuchs 432",
    login: "hugo.simpson_at_trail.ist",
    identity: {
      kind: "animal",
      file: "fox.svg",
      bg: "#62937A",
      ink: "#FBF4D3",
      name: "ruhiger Fuchs 432",
    },
  },
  local: {
    name: "Beratung · Frau Keller",
    login: "krusty.clown_at_openresilience.cc",
    identity: {
      kind: "animal",
      file: "hedgehog.svg",
      bg: "#EAD9C2",
      ink: "#4D4000",
      name: "Beratung · Frau Keller",
    },
  },
};

/** What the tile is given, as `GridTile` would resolve it. */
function resolved(id: string): { name: string; identity: OrisoIdentity } {
  const person = PEOPLE[id];
  const identity: OrisoIdentity = {
    ...person.identity,
    ...(noArtwork ? { file: "not-deployed.svg" } : {}),
    ...(names === "bare" ? { name: undefined } : {}),
  };
  if (names === null) return { name: person.name, identity };
  const userId = `@${person.login}:oriso.test`;
  return {
    name: shownNameFor(person.login, identity, userId, "Teilnehmende Person"),
    identity,
  };
}

const seat = (
  id: string,
  talking: boolean,
  micOff = false,
): {
  id: string;
  media$: BehaviorSubject<{
    id: string;
    speaking$: BehaviorSubject<boolean>;
    audioEnabled$: BehaviorSubject<boolean>;
  }>;
} => ({
  id,
  media$: new BehaviorSubject({
    id,
    speaking$: new BehaviorSubject(talking),
    audioEnabled$: new BehaviorSubject(!micOff),
  }),
});

const model = {
  type: "one-on-one",
  remote: seat("remote", speaking === "first", muted === "first"),
  local: seat("local", speaking === "second", muted === "second"),
} as unknown as OneOnOneLayout;
/** #210: the same me, before the other person is there. */
const aloneModel = {
  type: "grid",
  grid: [model.local],
  setVisibleTiles: () => {},
} as unknown as GridLayout;

/*
 * The other person's camera, for `?remoteCamera=`: a painted picture, upright
 * like a phone held in the hand or wide like a laptop's, so the stage can be
 * seen with a real picture shape. Same minimal track reference as
 * `pointer.tsx`.
 */
function cameraStream(width: number, height: number): MediaStream {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const paint = (): void => {
    ctx.fillStyle = "#c9c2b8";
    ctx.fillRect(0, 0, width, height);
    const unit = Math.min(width, height);
    const cx = width / 2;
    const cy = height * 0.42;
    ctx.fillStyle = "#3d5a73";
    ctx.beginPath();
    ctx.ellipse(cx, height, unit * 0.45, unit * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d9a27e";
    ctx.beginPath();
    ctx.ellipse(cx, cy, unit * 0.17, unit * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2d2c28";
    ctx.font = `600 ${Math.round(unit * 0.05)}px Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(`Kamera ${width}×${height}`, cx, height * 0.08);
    requestAnimationFrame(paint);
  };
  requestAnimationFrame(paint);
  return canvas.captureStream(15);
}

function cameraRef(width: number, height: number): TrackReference {
  const stream = cameraStream(width, height);
  const source = Track.Source.Camera;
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
    trackSid: "TR_camera",
    source,
    kind: "video",
    isMuted: false,
    isSubscribed: true,
    track,
    dimensions: { width, height },
  };
  const participant = {
    sid: "PA_remote",
    identity: "remote",
    isLocal: false,
    on(): unknown {
      return participant;
    },
    off(): unknown {
      return participant;
    },
    getTrackPublication: (): unknown => publication,
  };
  return { participant, publication, source } as unknown as TrackReference;
}

const remoteCameraRef =
  videoStage && remoteCamera === "phone"
    ? cameraRef(720, 1280)
    : videoStage && remoteCamera === "laptop"
      ? cameraRef(1280, 720)
      : undefined;

function Tile({
  ref,
  className,
  style,
  targetWidth,
  targetHeight,
  model: tile,
}: TileProps<{ id: string }, HTMLDivElement>): React.ReactNode {
  const person = resolved(tile.id);
  const shape = useOrisoShape(tile.id);
  const off = muted === (tile.id === "remote" ? "first" : "second");
  const Mic = off ? MicOffSolidIcon : MicOnSolidIcon;
  return (
    <MediaView
      ref={ref}
      className={classNames(className, styles.tile)}
      style={style}
      targetWidth={targetWidth}
      targetHeight={targetHeight}
      video={tile.id === "remote" ? remoteCameraRef : undefined}
      videoFit="cover"
      mirror={false}
      userId={`@${tile.id}:oriso.test`}
      videoEnabled={tile.id === "remote" && remoteCameraRef !== undefined}
      unencryptedWarning={false}
      encryptionStatus={EncryptionStatus.Okay}
      nameTagLeadingIcon={
        <Mic width={20} height={20} aria-hidden data-muted={off} />
      }
      displayName={person.name}
      mxcAvatarUrl={undefined}
      focusable
      primaryButton={
        <button aria-label="Optionen">
          <OverflowVerticalIcon aria-hidden width={20} height={20} />
        </button>
      }
      orisoIdentity={person.identity}
      orisoShape={shape}
      orisoSpeaking={
        (tile.id === "remote" && speaking === "first") ||
        (tile.id === "local" && speaking === "second")
      }
      orisoParentUrl={window.location.origin}
      orisoOwn={tile.id === "local"}
      raisedHandTime={
        hand === (tile.id === "remote" ? "first" : "second")
          ? handRaisedAt
          : undefined
      }
    />
  );
}

const notesParam = new URLSearchParams(window.location.search).get("notes");
const notesLayout = notesParam === "docked" ? "docked" : "sheet";
const startedAt = Date.now();

function Footer({
  notesOpen,
  onToggleNotes,
}: {
  notesOpen: boolean;
  onToggleNotes: () => void;
}): React.ReactNode {
  const [audioMuted, setAudioMuted] = useState(muted === "second");
  const [videoMuted, setVideoMuted] = useState(true);
  const [hand, setHand] = useState(false);
  const title = useHarnessTitle();
  return (
    <OrisoToolbar
      compact={mobile}
      roomTitle={title}
      inviteRequest={inviteRequest}
      participants={invite ? harnessParticipants : undefined}
      className={styles.orisoToolbar}
      audioMuted={audioMuted}
      onToggleAudio={() => setAudioMuted((m) => !m)}
      videoMuted={videoMuted}
      onToggleVideo={() => setVideoMuted((m) => !m)}
      handRaised={hand}
      onToggleHand={() => setHand((h) => !h)}
      onToggleNotes={onToggleNotes}
      notesOpen={notesOpen}
      onHangup={() => {}}
      participantCount={2}
      onToggleScreenShare={() => {}}
      sharingScreen={false}
      showVideo={callKind !== "audio"}
      screenShareInBar
      onOpenSoundSettings={() => {}}
      onOpenSettings={() => {}}
    />
  );
}

/** The host's answer to `org.oriso.call.invite_link`, without a host. */
const INVITED = "oriso-harness-invited";
const inviteRequest = invite
  ? async (): Promise<InviteLinkReply> => {
      // Asking for the link is inviting: InCallView marks guests in play.
      window.dispatchEvent(new Event(INVITED));
      return Promise.resolve({ url: "https://dev.oriso.org/call/j/Xk3p9Q" });
    }
  : null;

/** The guest button, as InCallView draws it once guests are in play. */
function GuestFab(): React.ReactNode {
  const waitingCount = Number(waiting ?? 0);
  const { inPlay, markInviting } = useOrisoGuestsInPlay(
    "harness",
    waitingCount,
  );
  const [knock, setKnock] = useState(true);
  useEffect(() => {
    window.addEventListener(INVITED, markInviting);
    return (): void => window.removeEventListener(INVITED, markInviting);
  }, [markInviting]);
  if (!inPlay || (inviteRequest === null && waiting === null)) return null;
  return (
    <OrisoGuestFab
      inviteRequest={inviteRequest}
      knock={waiting === null ? null : knock}
      onKnockChange={waiting === null ? null : setKnock}
      waitingCount={waitingCount}
      compact={mobile}
      followCallAppearance={video}
      style={{ "--oriso-footer-h": `${FOOTER_BLOCK}px` } as CSSProperties}
    />
  );
}

/** Who the participants panel lists. */
const harnessParticipants = [
  { userId: "@remote:oriso.test", displayName: "Fuchs" },
  { userId: "@local:oriso.test", displayName: "Beratung" },
];

/** What `InCallView` subtracts for its footer before handing on the stage. */
const FOOTER_BLOCK = mobile ? 104 : 144;
/** The ORISO header's height, when it is shown; a phone's band under it. */
const HEADER_BLOCK = mobile ? 72 + 64 : showHeader ? 64 : 0;

/** Who the band names (R27), as `orisoSpeaker$` would. */
const speaker =
  speaking === "first" || speaking === "second"
    ? {
        userId: `@${speaking === "first" ? "remote" : "local"}:oriso.test`,
        displayName: resolved(speaking === "first" ? "remote" : "local").name,
      }
    : null;

/** ORISO-Frontend's share button (`.element-call-share`): 32px, 2px in. */
function HostShareButton(): React.ReactNode {
  // As ORISO-Frontend `.element-call-share`: on a phone right of the ⋮, in the
  // header's 44px slot, drawn in "difference" so it reads on either tone.
  const style: React.CSSProperties = mobile
    ? {
        position: "absolute",
        top: 12,
        right: chrome === "call" ? 16 + 44 + 8 : 16 + 96,
        width: 44,
        height: 44,
        boxSizing: "border-box",
        borderRadius: "50%",
        border: `1px solid rgb(255 255 255 / ${hostContrastLevel === "standard" ? 25 : 45}%)`,
        color: "#fff",
        mixBlendMode: "difference",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 100,
      }
    : {
        position: "absolute",
        top: 2,
        left: 2,
        width: 32,
        height: 32,
        borderRadius: "50%",
        background: "rgb(0 0 0 / 60%)",
        zIndex: 100,
      };
  return (
    <span aria-hidden="true" data-testid="host-share-button" style={style}>
      {mobile && (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <path d="M18 16.1c-.8 0-1.4.3-2 .8l-7.1-4.2c.1-.2.1-.5.1-.7s0-.5-.1-.7L16 7.2c.5.5 1.2.8 2 .8 1.7 0 3-1.3 3-3s-1.3-3-3-3-3 1.3-3 3c0 .2 0 .5.1.7L8 9.8C7.5 9.3 6.8 9 6 9c-1.7 0-3 1.3-3 3s1.3 3 3 3c.8 0 1.5-.3 2-.8l7.1 4.2c-.1.2-.1.4-.1.6 0 1.6 1.3 2.9 2.9 2.9s2.9-1.3 2.9-2.9-1.2-2.9-2.8-2.9z" />
        </svg>
      )}
    </span>
  );
}

/** Legacy host controls: close and minimise on phones, four on desktop. */
function HostCornerButtons(): React.ReactNode {
  const corners: [number, string][] = mobile
    ? [
        [10, "×"],
        [50, "–"],
      ]
    : [
        [10, "×"],
        [50, "⤢"],
        [90, "⛶"],
        [130, "–"],
      ];
  return (
    <>
      {corners.map(([right, label]) => (
        <span
          key={right}
          aria-hidden="true"
          data-testid="host-corner-button"
          style={{
            position: "absolute",
            top: 10,
            right,
            width: 32,
            height: 32,
            borderRadius: "50%",
            background: "rgb(0 0 0 / 60%)",
            color: "#fff",
            display: "grid",
            placeItems: "center",
            zIndex: 100,
          }}
        >
          {label}
        </span>
      ))}
    </>
  );
}

/*
 * #2233 R6: the title the call builds from the host's topic
 * (`?topic=Schuldnerberatung`), through the same `stageTitle` and strings.
 */
function useHarnessTitle(): string {
  const { t } = useTranslation();
  const parts = stageTitle({
    roomName: "",
    defaultRoomName: t("oriso_call_title"),
    callType: "single",
    topic: readTopic(params.get("topic")),
    group: false,
  });
  return parts.kind === "one-on-one" && parts.topic !== null
    ? t("oriso.one_on_one_title", { topic: parts.topic })
    : t("oriso.view_one_on_one");
}

function Header({ alone }: { alone: boolean }): React.ReactNode {
  const title = useHarnessTitle();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return (): void => clearInterval(timer);
  }, []);
  return (
    <OrisoHeader
      className={styles.header}
      logo={brand.orisoLogo}
      compact={mobile}
      tone={
        hostScheme === null
          ? videoStage
            ? "dark"
            : "light"
          : orisoHeaderTone(followsHost, hostScheme, videoStage)
      }
      title={title}
      encrypted
      meta={
        // #210: as InCallView, no duration while I wait for the other one.
        (videoStage && !mobile) || alone ? undefined : (
          <span>{formatCallDuration(now - startedAt + 724_000)}</span>
        )
      }
      actions={
        mobile ? (
          <>
            <OrisoMobileMenu
              roomTitle={title}
              participantCount={2}
              inviteRequest={inviteRequest}
              participants={invite ? harnessParticipants : undefined}
              onToggleNotes={() => {}}
              onHangup={() => {}}
              onToggleScreenShare={() => {}}
              sharingScreen={false}
              onOpenSoundSettings={() => {}}
              onOpenSettings={() => {}}
              onToggleWindow={(): void => {}}
              fullscreen
            />
          </>
        ) : (
          <>
            {videoStage && (
              <button type="button" className={styles.videoNotesButton}>
                Notizen
              </button>
            )}
          </>
        )
      }
      onWindow={chrome === "call" ? (): void => {} : null}
      hostShare={hostShare ? (mobile ? "header" : "corner") : null}
      fullscreen={false}
      // R27: condensed in the middle of a desktop header, the 1:1 included.
      // #210: nobody to name while I wait alone.
      speaker={
        mobile || alone ? undefined : (
          <WaveBand
            variant="header"
            tone={hostScheme ?? (video ? "dark" : "light")}
            speaker={speaker}
          />
        )
      }
    />
  );
}

/*
 * The height the call really has, as main.tsx keeps it (#208): the frame's
 * visible part when a host (an iPhone's 100vh frame) cuts it, else the window.
 */
function useViewHeight(): number {
  const [visible, setVisible] = useState<number | null>(null);
  const [inner, setInner] = useState(window.innerHeight);
  useEffect(() => followVisibleFrame(window, setVisible), []);
  useEffect(() => {
    const onResize = (): void => setInner(window.innerHeight);
    window.addEventListener("resize", onResize);
    return (): void => window.removeEventListener("resize", onResize);
  }, []);
  return visible ?? inner;
}

function Call(): React.ReactNode {
  const shapes = useMemo(() => new OrisoShapeStore(), []);
  const viewHeight = useViewHeight();
  const [notesOpen, setNotesOpen] = useState(notesParam !== null);
  const docked = notesOpen && notesLayout === "docked";
  const compact = window.innerWidth <= 400;
  const [notesRef, notesBounds] = useMeasure();
  // InCallView's grid gives the card its room the same way: the docked
  // card's width, or the in-view card's height plus 12px of air.
  const width =
    window.innerWidth -
    (docked
      ? videoStage
        ? videoNotesWidth(window.innerWidth) + 16
        : 352 + 32
      : 0) -
    (videoStage ? 2 * (mobile ? 12 : 20) : 0);
  const height =
    viewHeight -
    FOOTER_BLOCK -
    HEADER_BLOCK -
    (notesOpen && !docked && notesBounds.height > 0
      ? notesBounds.height + 12
      : 0);
  const bounds$ = useMemo(
    () => new BehaviorSubject({ width, height }),
    // Created once; the effect below moves it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => bounds$.next({ width, height }), [bounds$, width, height]);
  const layout = useMemo(() => {
    const inputs = {
      minBounds$: bounds$,
      spotlightAlignment$: new BehaviorSubject(defaultSpotlightAlignment),
      pipAlignment$: new BehaviorSubject<typeof defaultPipAlignment>(
        // #2233 (D1): my own picture is a circle at the bottom left.
        videoStage ? { inline: "start", block: "end" } : defaultPipAlignment,
      ),
    };
    const einzel = makeEinzelgespraechLayouts(inputs);
    return {
      pair: videoStage
        ? makeOneOnOneLayout({ ...inputs, fillStage: true })
        : einzel.pair,
      alone: einzel.alone,
    };
  }, [bounds$]);
  // #210: alone until the other person arrives (?alone=1&arrive=<ms>).
  const [alone, setAlone] = useState(startsAlone);
  useEffect(() => {
    if (!startsAlone || arriveAfter === null) return;
    const timer = setTimeout(() => setAlone(false), Number(arriveAfter));
    return (): void => clearTimeout(timer);
  }, []);
  const stage = useMemo(
    () => ({
      identities: new Map(),
      parentUrl: window.location.origin,
      enabled: true,
      audioOnly: callKind === "audio",
      rectangular: videoStage,
      // #210: alone with my camera on, my picture is the stage.
      ownFull: videoStage && alone,
    }),
    [alone],
  );
  const waitingContext = useMemo(
    () => ({
      video: videoStage,
      since: alone ? waitingSince : null,
      inviteRequest,
    }),
    [alone],
  );
  const gutter = videoStage ? (mobile ? 12 : 20) : 0;
  return (
    <OrisoStageContext value={stage}>
      <OrisoShapesContext value={shapes}>
        <div
          className={styles.inRoom}
          data-oriso="true"
          data-oriso-video-stage={videoStage ? "true" : undefined}
          data-oriso-name-size={nameSize}
          data-notes-docked={docked ? "true" : undefined}
          style={
            {
              "--oriso-header-h": `${HEADER_BLOCK}px`,
              "--oriso-footer-h": `${FOOTER_BLOCK}px`,
              ...(videoStage && {
                "--oriso-stage-gutter": `${gutter}px`,
                "--oriso-video-notes-width": `${videoNotesWidth(window.innerWidth)}px`,
                "--oriso-video-notes-inset": `${videoNotesWidth(window.innerWidth) + 16}px`,
              }),
            } as CSSProperties
          }
        >
          {chrome === "host" && <HostCornerButtons />}
          {hostShare && <HostShareButton />}
          {/* #2233 (D2): no atmosphere for two people. */}
          {(showHeader || mobile) && <Header alone={alone} />}
          <OrisoWaitingContext value={waitingContext}>
            <Grid
              className={styles.scrollingGrid}
              style={{
                marginBlockEnd:
                  viewHeight - FOOTER_BLOCK - HEADER_BLOCK - height,
              }}
              model={alone ? aloneModel : model}
              Layout={alone ? layout.alone.scrolling : layout.pair.scrolling}
              Tile={Tile as never}
            />
          </OrisoWaitingContext>
          <div className={classNames(styles.footer, styles.orisoFooter)}>
            <Footer
              notesOpen={notesOpen}
              onToggleNotes={() => setNotesOpen((o) => !o)}
            />
          </div>
          <GuestFab />
          <OrisoNotes
            ref={notesRef}
            open={notesOpen}
            onClose={() => setNotesOpen(false)}
            layout={notesLayout}
            compact={notesLayout === "sheet" && compact}
            startedAt={startedAt}
            // As InCallView: following the person, the paper takes their contrast.
            personalContrast={followsHost ? hostContrastLevel : undefined}
            style={
              {
                "--oriso-notes-top": `${HEADER_BLOCK + (videoStage && docked ? 0 : 16)}px`,
                "--oriso-notes-dock-bottom": videoStage
                  ? `${FOOTER_BLOCK}px`
                  : undefined,
                "--oriso-footer-h": `${FOOTER_BLOCK}px`,
                "--oriso-toolbar-h": mobile
                  ? "72px"
                  : compact
                    ? "56px"
                    : "64px",
              } as CSSProperties
            }
          />
        </div>
      </OrisoShapesContext>
    </OrisoStageContext>
  );
}

// `animated` is imported so the spring host is registered before Grid.
void animated;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TooltipProvider>
      <div
        className={themeClass("cpd-theme-dark")}
        data-oriso-follow-host={
          (hostScheme === null ? video : followsHost) || undefined
        }
        style={{ height: "100%" }}
      >
        <Call />
        {shareFailed !== null && (
          <Toast open onDismiss={() => {}} modal={false}>
            {shareFailed === "system"
              ? i18n.t("oriso.share_failed_system")
              : shareFailed === "blocked"
                ? i18n.t("oriso.share_failed_blocked")
                : i18n.t("oriso.share_failed")}
          </Toast>
        )}
      </div>
    </TooltipProvider>
  </StrictMode>,
);
