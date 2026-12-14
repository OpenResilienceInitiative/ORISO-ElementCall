/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/**
 * ORISO call glass (#250, docs/design/call-glass.md): every floating surface
 * of the call in every look, side by side — the proof page ORISO-Frontend's
 * Storybook embeds (`yarn build:harness`).
 *
 * Each cell is the REAL call harness (`einzelCall.html`, `buehne.html`) in
 * an iframe with the person's scheme and contrast; the page then opens the
 * surface the row is about, as a person would (a click, a right click).
 *
 *   ?surface=<id>   one row only (ids below), e.g. ?surface=phone-menu
 */
import { type FC, type ReactNode, StrictMode, useRef } from "react";
import { createRoot } from "react-dom/client";

interface Look {
  id: string;
  label: string;
  query: string;
}

/**
 * The person's look: two schemes, each in three contrast levels (#250
 * review, point 4). "Standard" is a contrast level, not a scheme: without a
 * host the call looks like "Hell, Standard".
 */
const SCHEMES = [
  { id: "light", label: "Hell" },
  { id: "dark", label: "Dunkel" },
] as const;
const CONTRASTS = [
  { id: "standard", label: "Standard" },
  { id: "medium", label: "Mittel" },
  { id: "high", label: "Hoch" },
] as const;
const LOOKS: readonly (Look & { scheme: string })[] = SCHEMES.flatMap(
  (scheme) =>
    CONTRASTS.map((contrast) => ({
      id: `${scheme.id}-${contrast.id}`,
      scheme: scheme.label,
      label: `${scheme.label} · ${contrast.label}`,
      query:
        `&scheme=${scheme.id}` +
        (contrast.id === "standard" ? "" : `&contrast=${contrast.id}`),
    })),
);

/**
 * The backdrop behind the group stage (#250 review, point 6): every menu
 * must work on the calm sky as well as on the pastel clearing.
 *   ?atmosphere=wolken | lichtung (the default)
 */
const pageParams = new URLSearchParams(window.location.search);
const atmosphere = pageParams.get("atmosphere");

interface Surface {
  id: string;
  label: string;
  page: string;
  phone: boolean;
  /** Opens the surface inside the cell, as a person would. */
  open?: (doc: Document) => void;
}

const click = (doc: Document, selector: string): void =>
  doc.querySelector<HTMLElement>(selector)?.click();

const SURFACES: readonly Surface[] = [
  {
    id: "bar",
    label: "Leiste + Interagieren im Call (Desktop)",
    page: "einzelCall.html?header=1",
    phone: false,
    open: (doc) =>
      doc
        .querySelector('[data-testid="incall_raise_hand"]')
        ?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })),
  },
  {
    id: "menu",
    label: "⋮-Menü (Desktop)",
    page: "buehne.html?view=felder&n=6",
    phone: false,
    open: (doc) => click(doc, '[data-testid="incall_menu"]'),
  },
  {
    id: "people",
    label: "Teilnehmende (Desktop)",
    page: "buehne.html?view=felder&n=6",
    phone: false,
    open: (doc) => {
      click(doc, '[data-testid="incall_menu"]');
      setTimeout(() => click(doc, '[data-entry="participants"]'), 200);
    },
  },
  {
    id: "atmosphere",
    label: "Hintergrund (Desktop)",
    page: "buehne.html?view=felder&n=6&open=atmosphere",
    phone: false,
  },
  {
    id: "waiting",
    label: "Warte-Zeile, Sprech-Anzeige, Ansicht",
    page: "einzelCall.html?alone=1&header=1",
    phone: false,
  },
  {
    id: "phone-menu",
    label: "⋮-Menü als Blatt (Telefon)",
    page: "buehne.html?view=felder&n=6&mobile=1",
    phone: true,
    open: (doc) => click(doc, '[data-testid="oriso-mobile-menu"]'),
  },
  {
    id: "phone-people",
    label: "Teilnehmende als Blatt (Telefon)",
    page: "buehne.html?view=felder&n=6&mobile=1",
    phone: true,
    open: (doc) => {
      click(doc, '[data-testid="oriso-mobile-menu"]');
      setTimeout(() => click(doc, '[data-entry="participants"]'), 200);
    },
  },
  {
    id: "phone-hand",
    label: "Interagieren im Call als Blatt (Telefon)",
    page: "einzelCall.html?mobile=1&header=1",
    phone: true,
    open: (doc) =>
      doc
        .querySelector('[data-testid="incall_raise_hand"]')
        ?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true })),
  },
];

const only = pageParams.get("surface");

const Cell: FC<{ surface: Surface; look: Look }> = ({ surface, look }) => {
  const ref = useRef<HTMLIFrameElement>(null);
  const [w, h, scale] = surface.phone ? [390, 780, 0.5] : [1280, 800, 0.3];
  const sep = surface.page.includes("?") ? "&" : "?";
  return (
    <figure style={{ margin: 0 }}>
      <figcaption
        style={{ font: "500 12px/1.4 Inter, sans-serif", marginBlockEnd: 4 }}
      >
        {look.label}
      </figcaption>
      <div
        style={{
          inlineSize: w * scale,
          blockSize: h * scale,
          overflow: "hidden",
          borderRadius: 8,
          boxShadow: "0 0 0 1px rgb(0 0 0 / 10%)",
        }}
      >
        <iframe
          ref={ref}
          title={`${surface.label} — ${look.label}`}
          src={`./${surface.page}${sep}lang=de${look.query}${
            atmosphere !== null && surface.page.startsWith("buehne")
              ? `&atmosphere=${encodeURIComponent(atmosphere)}`
              : ""
          }`}
          width={w}
          height={h}
          loading="lazy"
          style={{
            border: 0,
            transform: `scale(${scale})`,
            transformOrigin: "0 0",
          }}
          onLoad={() => {
            const doc = ref.current?.contentDocument;
            if (doc && surface.open) setTimeout(() => surface.open?.(doc), 900);
          }}
        />
      </div>
    </figure>
  );
};

function Page(): ReactNode {
  return (
    <main style={{ padding: 24 }}>
      <h1 style={{ font: "600 20px/1.3 Inter, sans-serif", margin: "0 0 4px" }}>
        ORISO-Glas im Call
      </h1>
      <p style={{ margin: "0 0 24px", maxInlineSize: 760, lineHeight: 1.5 }}>
        Jede schwebende Fläche des Calls, hell und dunkel in je drei
        Kontraststufen (#250, docs/design/call-glass.md). Im Hellen sind Menüs
        und Blätter mit Text die deckende Dialogfläche, nur Leiste, Streifen und
        Pillen sind Glas; im Dunkeln ist alles Glas. Aktives sitzt auf der
        Linse, hoher Kontrast ist deckend mit Kante und Ring, am Telefon kommen
        Menüs als Blatt von unten.
      </p>
      {SURFACES.filter((s) => only === null || s.id === only).map((surface) => (
        <section
          key={surface.id}
          style={{ marginBlockEnd: 32 }}
          data-surface={surface.id}
        >
          <h2
            style={{
              font: "600 15px/1.3 Inter, sans-serif",
              margin: "0 0 8px",
            }}
          >
            {surface.label}
          </h2>
          {SCHEMES.map((scheme) => (
            <div
              key={scheme.id}
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 16,
                marginBlockEnd: 16,
              }}
            >
              {LOOKS.filter((look) => look.scheme === scheme.label).map(
                (look) => (
                  <Cell key={look.id} surface={surface} look={look} />
                ),
              )}
            </div>
          ))}
        </section>
      ))}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
