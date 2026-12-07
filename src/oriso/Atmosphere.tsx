/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import * as React from "react";
import { useObservableEagerState } from "observable-hooks";

import { cpuConstrained$ } from "./scenes/cpuPressure";

/*
 * `orisoScene.js` registers <oriso-scene> at module load, and registering a
 * custom element means `class ... extends HTMLElement`, which throws in a
 * DOM-less environment. So the import is dynamic and happens from an effect,
 * which only runs where there is a document. The element upgrades a tick
 * after mount; until then the tag carries the right attributes already.
 */
let registered = false;

const registerScene = (): void => {
  if (registered || typeof HTMLElement === "undefined") return;
  registered = true;
  void import("./scenes/orisoScene.js");
};

/**
 * The backdrops a person or a carrier can choose: two places, each by day
 * and by night. The names of the first two are kept from the earlier pond
 * presets, so a stored or carrier choice of "lichtung" or "lagerfeuer" still
 * means the same place.
 */
export const ATMOSPHERE_NAMES = [
  "lichtung",
  "lagerfeuer",
  "wolken",
  "sterne",
] as const;

export type AtmosphereName = (typeof ATMOSPHERE_NAMES)[number];

/** What a group stage shows when nobody chose otherwise. */
export const DEFAULT_ATMOSPHERE: AtmosphereName = "lichtung";

export const isAtmosphereName = (value: string): value is AtmosphereName =>
  (ATMOSPHERE_NAMES as readonly string[]).includes(value);

/** Which place each motif draws, and whether by day or by night. */
export const ATMOSPHERE_LOOKS: Record<
  AtmosphereName,
  { scene: "wald" | "himmel"; tone: "light" | "dark" }
> = {
  lichtung: { scene: "wald", tone: "light" },
  lagerfeuer: { scene: "wald", tone: "dark" },
  wolken: { scene: "himmel", tone: "light" },
  sterne: { scene: "himmel", tone: "dark" },
};

export interface AtmosphereProps {
  palette: AtmosphereName;
  /** People in the call: the more, the calmer the backdrop. */
  people?: number;
  /** The stage view; views whose tiles cover the backdrop get less motion. */
  layout?: string;
  device?: "desktop" | "phone";
  className?: string;
}

/**
 * The living backdrop behind a group call stage.
 *
 * How lively it is, the element decides itself from these attributes, the
 * person's motion preference, the tab's visibility, whether the browser has
 * a GPU and how the device copes (see `scenes/orisoScene.js`). This wrapper
 * adds the one signal only the call knows: LiveKit reporting that the camera
 * encoder is starved of CPU, which stills the backdrop for good.
 *
 * Motif, people and layout change by ATTRIBUTE, never by remounting: a new
 * motif fades in over the old one, and a remount would restart the scene.
 *
 * Hidden from assistive technology: it carries no information, and
 * announcing it would be noise between a counsellor and what they need.
 */
export const Atmosphere: React.FC<AtmosphereProps> = ({
  palette,
  people = 0,
  layout,
  device = "desktop",
  className,
}) => {
  React.useEffect(() => {
    registerScene();
  }, []);
  const overloaded = useObservableEagerState(cpuConstrained$);
  const look = ATMOSPHERE_LOOKS[palette];

  return (
    <oriso-scene
      class={className}
      scene={look.scene}
      tone={look.tone}
      people={String(people)}
      layout={layout}
      device={device}
      overloaded={overloaded ? "" : undefined}
      aria-hidden="true"
      style={{ position: "absolute", inset: 0 }}
    />
  );
};

/*
 * React 19 moved the JSX namespace onto the React module, so augmenting the
 * old global `JSX` no longer reaches the type checker.
 */
declare module "react" {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      "oriso-scene": React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement>,
        HTMLElement
      > & {
        class?: string;
        scene?: string;
        tone?: string;
        people?: string;
        layout?: string;
        device?: string;
        overloaded?: string;
      };
    }
  }
}
