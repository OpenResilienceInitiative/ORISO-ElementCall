/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * The group stage, whole (slices S5–S7): the real `OrisoHeader` with the
 * real view rail and atmosphere popover, the real `Grid` with the real
 * `OrisoGroveLayout` (Kreis, Hain, Felder, Kacheln), real `MediaView` tiles,
 * the real control bar with its menu and the real docked notes card.
 *
 * Still no LiveKit and no Matrix: who speaks, whose hand is up and who is
 * muted come from the URL, and there is no camera picture — a video call
 * shows its rail and its capsules, but the forms carry the animal, because
 * there is no video track to put into them.
 *
 *   ?n=<count>                    people on the stage (default 9); under three
 *                                 it is a 1:1 whatever the type (#2233, D7):
 *                                 two hand over to einzelCall.html, one is
 *                                 the person waiting alone, under the 1:1's
 *                                 rules (no view rail, no atmosphere)
 *   ?view=kreis|hain|felder|kacheln   the arrangement (default from the plan)
 *   ?call=audio|video             the call intent (default audio)
 *   ?type=group|single            `orisoCallType` (default group)
 *   ?speaking=<i>                 index of the person speaking (default 0)
 *   ?hand=<i>[,<i>]               raised hands, up for 1:40 and 0:12
 *   ?muted=<i>[,<i>]              microphones off
 *   ?pinned=<i>                   pinned ("Anheften — bleibt groß")
 *   ?open=atmosphere|tilemenu     a popover open for the picture
 *                                 (tilemenu: the first person's ⋮); the call
 *                                 menu is opened by clicking its ⋮
 *   ?notes=1                      the notes card docked on the right
 *   ?names=dezent|popout          "Namen & Symbole" (set in the settings)
 *   ?nameSize=normal|gross|sehrGross   the name size (#245, set in the settings)
 *   ?atmosphere=<motif>|traeger   the person's stored choice
 *   ?invite=1|error               guests are part of the call: the guest
 *                                 button (#170) with the link; the fake
 *                                 host answers with a link, or with an error
 *   ?scheme=light|dark            the person's own scheme, as the host sends
 *                                 it (`theme=`): every ORISO call follows it
 *                                 (ORISO-Frontend#1134). Left out, the page
 *                                 keeps its older fixed look
 *   ?contrast=medium|high         the person's contrast level with ?scheme
 *   ?mobile=1                     the phone's full screen (S9, 5b): compact
 *                                 header with ⋮, wave band, short bar;
 *                                 ?notes=1 then opens the bottom sheet
 */
import {
  type CSSProperties,
  type FC,
  StrictMode,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import useMeasure from "react-use-measure";
import { BehaviorSubject } from "rxjs";
import { animated } from "@react-spring/web";
import { Menu, ToggleMenuItem, TooltipProvider } from "@vector-im/compound-web";
import {
  MicOffSolidIcon,
  MicOnSolidIcon,
  OverflowVerticalIcon,
  PinIcon,
} from "@vector-im/compound-design-tokens/assets/web/icons";
import classNames from "classnames";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import { Grid, type TileProps } from "../src/grid/Grid";
import { makeOrisoGroveLayout } from "../src/grid/OrisoGroveLayout";
import {
  defaultPipAlignment,
  defaultSpotlightAlignment,
} from "../src/grid/CallLayout";
import { type GridLayout } from "../src/state/layout-types";
import { MediaView } from "../src/tile/MediaView";
import { EncryptionStatus } from "../src/state/MediaViewModel";
import {
  OrisoShapeStore,
  OrisoShapesContext,
  useOrisoShape,
} from "../src/oriso/useOrisoShape";
import { Atmosphere, DEFAULT_ATMOSPHERE } from "../src/oriso/Atmosphere";
import { NAME_SIZE_KEY, readNameSize } from "../src/oriso/nameSize";
import { AtmospherePicker } from "../src/oriso/AtmospherePicker";
import {
  type AtmosphereChoice,
  readAtmosphereChoice,
  resolveAtmosphere,
} from "../src/oriso/atmosphereChoice";
import { readNameStyle } from "../src/oriso/nameStyle";
import { OrisoMobileMenu, OrisoToolbar } from "../src/oriso/OrisoToolbar";
import { OrisoGuestFab } from "../src/oriso/OrisoGuestFab";
import { type InviteLinkReply } from "../src/oriso/inviteLink";
import { WaveBand } from "../src/oriso/WaveBand";
import { speakerBandPlace } from "../src/oriso/speakerBand";
import { kreisCentreNamesSpeaker } from "../src/oriso/kreis";
import { useStageScrolled } from "../src/oriso/useStageScrolled";
import { OrisoNotes } from "../src/oriso/OrisoNotes";
import { OrisoHeader } from "../src/oriso/OrisoHeader";
import { ViewSwitcher, type StageView } from "../src/oriso/ViewSwitcher";
import { KachelnPager } from "../src/oriso/KachelnPager";
import { type OrisoIdentity } from "../src/oriso/identity";
import { OrisoStageContext } from "../src/oriso/useOrisoIdentities";
import {
  OrisoPinsContext,
  OrisoViewContext,
  type OrisoView,
} from "../src/oriso/useOrisoView";
import {
  arrangementFor,
  isGroupPlan,
  stagePlan,
} from "../src/oriso/stageViews";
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
// As main.tsx and einzelCall do: the Träger's colours from the call address
// (`#?orisoPrimary=f9a825`), applied on load so the dev server's later CSS
// injections cannot land after the brand tag.
const brand = getUrlParams();
window.addEventListener("load", () => applyBrandTheme(brand));
// The rendered legibility check (src/oriso/legibility.rendered.test.ts)
// measures the page through this.
(
  window as unknown as { orisoLegibility: () => LegibilityReport }
).orisoLegibility = (): LegibilityReport => legibility(document.body);
const indices = (name: string): Set<number> =>
  new Set(
    (params.get(name) ?? "")
      .split(",")
      .filter((v) => v !== "")
      .map(Number),
  );
const count = Number(params.get("n") ?? 9);
const intent = params.get("call") === "video" ? "video" : "audio";
const callType = params.get("type") === "single" ? "single" : "group";
const speakingIndex = Number(params.get("speaking") ?? 0);
const hands = indices("hand");
const muted = indices("muted");
const pinnedIndex = params.get("pinned");
const open = params.get("open");
const notesShown = params.get("notes") === "1";
const nameStyle = readNameStyle(params.get("names"));
const invite = params.get("invite");
const mobile = params.get("mobile") === "1";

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

/** The host's side of `org.oriso.call.invite_link`, faked. */
const fakeInvite = async (): Promise<InviteLinkReply> =>
  invite === "error"
    ? { error: "This call has no link to share" }
    : { url: "https://app.oriso.org/call/join/7f3a9c2e" };

/** The design's group (2a): one counsellor, the rest animals. */
const CAST: { name: string; identity: OrisoIdentity }[] = [
  {
    name: "ruhiger Fuchs 432",
    identity: {
      kind: "animal",
      file: "fox.svg",
      bg: "#62937A",
      ink: "#FBF4D3",
    },
  },
  {
    name: "Susanne P. · Beraterin",
    identity: { kind: "initials", bg: "#A5000A", ink: "#fff", initials: "SP" },
  },
  {
    name: "wacher Igel 118",
    identity: {
      kind: "animal",
      file: "hedgehog.svg",
      bg: "#EAD9C2",
      ink: "#4D4000",
    },
  },
  {
    name: "stilles Pferd 907",
    identity: {
      kind: "animal",
      file: "horse.svg",
      bg: "#E5C66B",
      ink: "#3D2E00",
    },
  },
  {
    name: "heitere Lerche 24",
    identity: {
      kind: "animal",
      file: "lark.svg",
      bg: "#B5D6A7",
      ink: "#1E3A12",
    },
  },
  {
    name: "weiter Bär 651",
    identity: {
      kind: "animal",
      file: "bear.svg",
      bg: "#B8A991",
      ink: "#2E2418",
    },
  },
  {
    name: "klarer Schwan 77",
    identity: {
      kind: "animal",
      file: "swan.svg",
      bg: "#C9D8E4",
      ink: "#1A2B4C",
    },
  },
  {
    name: "naher Otter 303",
    identity: {
      kind: "animal",
      file: "otter.svg",
      bg: "#F2C7C0",
      ink: "#5C1A12",
    },
  },
  {
    name: "später Kauz 512",
    identity: {
      kind: "animal",
      file: "owl.svg",
      bg: "#4F8A6E",
      ink: "#FBF4D3",
    },
  },
  {
    name: "feiner Dachs 255",
    identity: { kind: "animal", file: "okapi.svg", bg: "#4F284B", ink: "#fff" },
  },
  {
    name: "klare Biene 641",
    identity: {
      kind: "animal",
      file: "bee.svg",
      bg: "#EAD56B",
      ink: "#1a1a1a",
    },
  },
  {
    name: "warmer Hase 962",
    identity: {
      kind: "animal",
      file: "hare.svg",
      bg: "#F6DE9B",
      ink: "#1a1a1a",
    },
  },
  // Up to 18 people (the Storybook's slider), everybody somebody else: at 18
  // the list used to wrap round and the circle had two "ruhiger Fuchs 432".
  {
    name: "munterer Frosch 88",
    identity: {
      kind: "animal",
      file: "frog.svg",
      bg: "#9CC59A",
      ink: "#1E3A12",
    },
  },
  {
    name: "stiller Hirsch 219",
    identity: {
      kind: "animal",
      file: "deer.svg",
      bg: "#C7B8DC",
      ink: "#2E1F4A",
    },
  },
  {
    name: "kleiner Käfer 730",
    identity: {
      kind: "animal",
      file: "ladybird.svg",
      bg: "#BFE0E6",
      ink: "#5C1A12",
    },
  },
  {
    name: "flinkes Eichhorn 46",
    identity: {
      kind: "animal",
      file: "squirrel.svg",
      bg: "#E8B48A",
      ink: "#3D1F00",
    },
  },
  {
    name: "ruhiger Pinguin 377",
    identity: {
      kind: "animal",
      file: "penguin.svg",
      bg: "#D5DCE2",
      ink: "#1a1a1a",
    },
  },
  {
    name: "sanfter Panda 590",
    identity: {
      kind: "animal",
      file: "panda.svg",
      bg: "#E4E1D8",
      ink: "#1a1a1a",
    },
  },
];

/**
 * Everybody on the stage, each with a name of their own. Past the cast the
 * names repeat with a new number, so no two people ever read alike.
 */
const people = Array.from({ length: count }, (_, i) => {
  const person = CAST[i % CAST.length];
  const round = Math.floor(i / CAST.length);
  return round === 0
    ? person
    : {
        ...person,
        name: /\d$/.test(person.name)
          ? `${person.name}${round}`
          : `${person.name} ${round + 1}`,
      };
});
const idOf = (i: number): string => `p${i}`;
// "Teilnehmende" (#2233): the same people as Matrix users, named as the
// stage names them. The ids are username-shaped, so the published name wins.
const participants = people.map((_, i) => ({
  userId: `@${idOf(i)}:oriso.test`,
  displayName: `@${idOf(i)}:oriso.test`,
}));
const identities = new Map(
  people.map((person, i) => [
    `@${idOf(i)}:oriso.test`,
    { ...person.identity, name: person.name },
  ]),
);
const indexOf = (id: string): number => Number(id.slice(1));

// What `OrisoGroveLayout` subscribes to on each tile: the media's id, its
// user, the name, whether that person speaks, and the hand and microphone
// beside the name.
const model: GridLayout = {
  type: "grid",
  grid: people.map((person, i) => ({
    id: idOf(i),
    media$: new BehaviorSubject({
      id: idOf(i),
      userId: `@${idOf(i)}:oriso.test`,
      displayName$: new BehaviorSubject(person.name),
      speaking$: new BehaviorSubject(i === speakingIndex),
      handRaised$: new BehaviorSubject(hands.has(i) ? new Date() : null),
      audioEnabled$: new BehaviorSubject(!muted.has(i)),
    }),
  })) as unknown as GridLayout["grid"],
  setVisibleTiles: () => {},
};

const startedAt = Date.now();

const Tile: FC<TileProps<{ id: string }, HTMLDivElement>> = ({
  ref,
  className,
  style,
  targetWidth,
  targetHeight,
  model: tile,
}) => {
  const i = indexOf(tile.id);
  const person = people[i];
  const shape = useOrisoShape(tile.id);
  const off = muted.has(i);
  const Mic = off ? MicOffSolidIcon : MicOnSolidIcon;
  const handAt = hands.has(i)
    ? new Date(startedAt - ([...hands].indexOf(i) === 0 ? 100_000 : 12_000))
    : undefined;
  return (
    <MediaView
      ref={ref}
      className={classNames(className, styles.tile)}
      style={style}
      targetWidth={targetWidth}
      targetHeight={targetHeight}
      video={undefined}
      videoFit="cover"
      mirror={false}
      userId={`@${tile.id}:oriso.test`}
      videoEnabled={false}
      unencryptedWarning={false}
      encryptionStatus={EncryptionStatus.Okay}
      nameTagLeadingIcon={
        <Mic width={20} height={20} aria-hidden data-muted={off} />
      }
      displayName={person.name}
      mxcAvatarUrl={undefined}
      focusable
      primaryButton={
        // The same composition as `GridTile`'s menu: Compound's menu with
        // the ORISO "Anheften" entry first (S6).
        <Menu
          open={open === "tilemenu" && i === 0}
          onOpenChange={() => {}}
          title={person.name}
          trigger={
            <button aria-label="Optionen">
              <OverflowVerticalIcon aria-hidden width={20} height={20} />
            </button>
          }
          side="right"
          align="start"
        >
          <ToggleMenuItem
            Icon={PinIcon}
            label={i18n.t("oriso.participant_pin")}
            checked={pinnedIndex !== null && Number(pinnedIndex) === i}
            onSelect={() => {}}
          />
        </Menu>
      }
      raisedHandTime={handAt}
      orisoIdentity={person.identity}
      orisoShape={shape}
      orisoSpeaking={i === speakingIndex}
      orisoParentUrl={window.location.origin}
    />
  );
};

function Stage(): React.ReactNode {
  const shapes = useMemo(() => new OrisoShapeStore(), []);
  const plan = stagePlan({ people: count, callType, intent });
  const requested = params.get("view") as StageView | null;
  const [view, setView] = useState<StageView>(
    requested !== null && plan.offer.includes(requested)
      ? requested
      : plan.fallback,
  );
  const orisoView: OrisoView = arrangementFor(view, plan);
  // The rail and the atmosphere come with a group plan only, as in InCallView.
  const group = isGroupPlan(plan);
  const [choice, setChoice] = useState<AtmosphereChoice>(
    readAtmosphereChoice(params.get("atmosphere")),
  );
  const atmosphere = resolveAtmosphere(
    choice,
    DEFAULT_ATMOSPHERE,
    followsHost ? (hostScheme ?? undefined) : undefined,
  );
  const tone = orisoHeaderTone(followsHost, hostScheme ?? "light", false);
  const [atmosphereOpen, setAtmosphereOpen] = useState(open === "atmosphere");
  const [notesOpen, setNotesOpen] = useState(notesShown);
  const pins = useMemo(
    () => ({
      pinned: new Set(pinnedIndex === null ? [] : [idOf(Number(pinnedIndex))]),
      toggle: (): void => {},
    }),
    [],
  );

  // On a phone the header carries the wave band under it (5b).
  const HEADER = mobile ? 72 + 64 : 72;
  const FOOTER = mobile ? 104 : 144;
  const DOCK = 352 + 32;
  const [sheetRef, sheetBounds] = useMeasure();
  const width = window.innerWidth - (notesOpen && !mobile ? DOCK : 0);
  const height =
    window.innerHeight -
    HEADER -
    FOOTER -
    (mobile && notesOpen && sheetBounds.height > 0
      ? sheetBounds.height + 12
      : 0);
  const bounds$ = useMemo(
    () => new BehaviorSubject({ width, height }),
    // Created once; the effect below moves it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => bounds$.next({ width, height }), [bounds$, width, height]);
  const layout = useMemo(
    () =>
      makeOrisoGroveLayout({
        minBounds$: bounds$,
        spotlightAlignment$: new BehaviorSubject(defaultSpotlightAlignment),
        pipAlignment$: new BehaviorSubject(defaultPipAlignment),
      }),
    [bounds$],
  );
  // As InCallView decides it (R27).
  const band = speakerBandPlace({
    enabled: true,
    pip: false,
    headerShown: true,
    mobile,
    view,
    kreisNamesSpeaker: kreisCentreNamesSpeaker({ width, height }),
  });
  const speaker =
    speakingIndex >= 0 && speakingIndex < count
      ? {
          userId: idOf(speakingIndex),
          displayName: CAST[speakingIndex % CAST.length].name,
        }
      : null;
  const [stageScrolled, onStageScroll] = useStageScrolled();
  const stage = useMemo(
    () => ({
      identities,
      parentUrl: window.location.origin,
      enabled: true,
      audioOnly: intent === "audio",
      rectangular: false,
    }),
    [],
  );

  return (
    <OrisoStageContext value={stage}>
      <OrisoShapesContext value={shapes}>
        <OrisoViewContext value={orisoView}>
          <OrisoPinsContext value={pins}>
            <div
              className={styles.inRoom}
              onScroll={onStageScroll}
              data-stage-scrolled={stageScrolled ? "true" : undefined}
              data-oriso="true"
              data-oriso-follow-host={followsHost || undefined}
              data-notes-docked={notesOpen && !mobile ? "true" : undefined}
              data-oriso-names={intent === "video" ? "popout" : nameStyle}
              data-oriso-name-size={nameSize}
            >
              <div className={styles.orisoBackdrop} aria-hidden="true">
                {group && <Atmosphere palette={atmosphere} />}
              </div>
              {mobile ? (
                <div className={styles.orisoMobileHeader}>
                  <OrisoHeader
                    compact
                    tone={tone}
                    title="Suchtberatung · Gruppe"
                    encrypted
                    meta={
                      <span>
                        {i18n.t("oriso.participants_count", { count })}
                      </span>
                    }
                    onWindow={(): void => {}}
                    fullscreen
                    actions={
                      <>
                        <OrisoMobileMenu
                          participantCount={count}
                          onToggleNotes={() => setNotesOpen((o) => !o)}
                          onHangup={() => {}}
                          onToggleScreenShare={() => {}}
                          sharingScreen={false}
                          onOpenSoundSettings={() => {}}
                          onOpenSettings={() => {}}
                          views={
                            group
                              ? {
                                  offer: plan.offer,
                                  active: view,
                                  onChange: setView,
                                }
                              : undefined
                          }
                          onToggleWindow={(): void => {}}
                          fullscreen
                        />
                      </>
                    }
                  />
                  {band === "phone" && (
                    <WaveBand tone={tone} speaker={speaker} />
                  )}
                </div>
              ) : (
                <OrisoHeader
                  className={styles.header}
                  tone={tone}
                  title="Gruppengespräch"
                  encrypted
                  meta={<span>{count} Teilnehmende</span>}
                  onWindow={(): void => {}}
                  fullscreen={false}
                  speaker={
                    band === "header" ? (
                      <WaveBand
                        variant="header"
                        tone={tone}
                        speaker={speaker}
                      />
                    ) : undefined
                  }
                  actions={
                    <>
                      {group && (
                        <>
                          <AtmospherePicker
                            choice={choice}
                            current={atmosphere}
                            onChoose={setChoice}
                            open={atmosphereOpen}
                            onOpenChange={setAtmosphereOpen}
                          />
                          <ViewSwitcher
                            tone={tone}
                            active={view}
                            offer={plan.offer}
                            onChange={setView}
                          />
                        </>
                      )}
                    </>
                  }
                />
              )}
              <Grid
                className={styles.scrollingGrid}
                model={model}
                Layout={layout.scrolling}
                Tile={Tile as never}
              />
              {/* The fixed layer, as InCallView draws it: the shared screen
                  and the Kacheln's pager (#2233) stay put over the sheet. */}
              <Grid
                className={styles.fixedGrid}
                style={{ insetBlockStart: HEADER, height }}
                model={model}
                Layout={layout.fixed}
                Tile={Tile as never}
              />
              <div className={classNames(styles.footer, styles.orisoFooter)}>
                {view === "kacheln" && <KachelnPager count={count} />}
                <Footer
                  compact={mobile}
                  notesOpen={notesOpen}
                  onToggleNotes={() => setNotesOpen((o) => !o)}
                  onOpenBackground={() => setAtmosphereOpen(true)}
                  backgroundLabel={
                    choice === "traeger"
                      ? i18n.t("oriso.atmosphere_carrier")
                      : i18n.t(`oriso.atmosphere_${choice}`)
                  }
                />
              </div>
              {invite !== null && (
                <OrisoGuestFab
                  inviteRequest={fakeInvite}
                  knock={null}
                  onKnockChange={null}
                  waitingCount={0}
                  compact={mobile}
                  style={{ "--oriso-footer-h": `${FOOTER}px` } as CSSProperties}
                />
              )}
              <OrisoNotes
                ref={sheetRef}
                open={notesOpen}
                onClose={() => setNotesOpen(false)}
                layout={mobile ? "sheet" : "docked"}
                compact={mobile && window.innerWidth <= 400}
                startedAt={startedAt}
                // As InCallView: following the person, the paper takes their contrast.
                personalContrast={followsHost ? hostContrastLevel : undefined}
                style={
                  {
                    "--oriso-notes-top": `${HEADER + 16}px`,
                    "--oriso-footer-h": `${FOOTER}px`,
                    "--oriso-toolbar-h": mobile ? "72px" : "64px",
                  } as CSSProperties
                }
              />
            </div>
          </OrisoPinsContext>
        </OrisoViewContext>
      </OrisoShapesContext>
    </OrisoStageContext>
  );
}

function Footer({
  compact,
  notesOpen,
  onToggleNotes,
  onOpenBackground,
  backgroundLabel,
}: {
  compact: boolean;
  notesOpen: boolean;
  onToggleNotes: () => void;
  onOpenBackground: () => void;
  backgroundLabel: string;
}): React.ReactNode {
  const [audioMuted, setAudioMuted] = useState(false);
  const [videoMuted, setVideoMuted] = useState(intent === "audio");
  const [hand, setHand] = useState(false);
  return (
    <OrisoToolbar
      className={styles.orisoToolbar}
      compact={compact}
      audioMuted={audioMuted}
      onToggleAudio={() => setAudioMuted((m) => !m)}
      showVideo={intent === "video"}
      videoMuted={videoMuted}
      onToggleVideo={() => setVideoMuted((m) => !m)}
      handRaised={hand}
      onToggleHand={() => setHand((h) => !h)}
      onToggleNotes={onToggleNotes}
      notesOpen={notesOpen}
      onHangup={() => {}}
      participantCount={count}
      participants={participants}
      inviteRequest={fakeInvite}
      backgroundLabel={backgroundLabel}
      onOpenBackground={onOpenBackground}
      onToggleScreenShare={() => {}}
      sharingScreen={false}
      screenShareInBar
      onOpenSoundSettings={() => {}}
      onOpenSettings={() => {}}
    />
  );
}

// `animated` is imported so the spring host is registered before Grid.
void animated;

/*
 * #2233 (D7): two people are a 1:1, whatever the conversation type — the
 * stage of a group starts with the third. This page has no camera picture,
 * so a video call of two is the split circle (D5).
 */
const oneOnOne = count === 2;
if (oneOnOne) {
  const to = new URLSearchParams({ header: "1" });
  if (intent === "video") {
    to.set("call", "video");
    to.set("camera", "off");
  }
  if (mobile) to.set("mobile", "1");
  if (notesShown) to.set("notes", mobile ? "sheet" : "docked");
  for (const key of ["lang", "names"]) {
    const value = params.get(key);
    if (value !== null) to.set(key, value);
  }
  window.location.replace(
    `einzelCall.html?${to.toString()}${window.location.hash}`,
  );
}

if (!oneOnOne)
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <TooltipProvider>
        <div
          className={themeClass("cpd-theme-light")}
          style={{ height: "100vh" }}
        >
          <Stage />
        </div>
      </TooltipProvider>
    </StrictMode>,
  );
