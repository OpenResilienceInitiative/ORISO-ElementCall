/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

import { type CSSProperties, type FC } from "react";
import classNames from "classnames";

import { useArtwork } from "./artwork";
import { lettersFor } from "./OrisoFace";
import { type OrisoIdentity } from "./identity";
import styles from "./OrisoPersonIcon.module.css";

/** Share of the icon the drawing fills: 24px of the list's 36px circle. */
const ARTWORK_SHARE = 2 / 3;
/** Letters, as a share of the icon: 13px of the list's 36px circle. */
const LETTERS_SHARE = 0.36;

interface Props {
  /**
   * Who this is, from `useOrisoIdentity` — never built here. A person
   * without a published identity already arrives as `fallbackIdentity`
   * (initials in a colour from their user id), so there is always something
   * to draw.
   */
  identity: OrisoIdentity;
  /** Side of the circle in px. */
  size: number;
  /** The host's origin, for the drawing (`useArtwork`). */
  parentUrl: string | null;
  className?: string;
}

/**
 * A person's small, flat icon: their animal or motif in their colour, or
 * their letters while the drawing is not there.
 *
 * One of the call's two renderers of a person's icon; `OrisoFace` is the
 * other, for the forms on the stage that lift, lean and glow. Everything
 * small and flat — a list row, a laser pointer — uses this one, so the
 * placeholder rule lives in one place: the drawing once `useArtwork` has
 * it, `lettersFor` until then and for good if it never comes, and never an
 * empty circle. docs/adr/0001-person-icons-one-source.md lists every place
 * that draws a person.
 */
export const OrisoPersonIcon: FC<Props> = ({
  identity,
  size,
  parentUrl,
  className,
}) => {
  const artwork = useArtwork(identity, parentUrl);
  const style: CSSProperties = {
    inlineSize: size,
    blockSize: size,
    background: identity.bg,
    color: identity.ink,
    fontSize: Math.round(size * LETTERS_SHARE),
  };
  const inner = Math.round(size * ARTWORK_SHARE);
  return (
    <span
      className={classNames(styles.icon, className)}
      style={style}
      aria-hidden="true"
      data-testid="oriso-person-icon"
      data-kind={identity.kind}
    >
      {artwork === null ? (
        <span data-testid="oriso-person-letters">{lettersFor(identity)}</span>
      ) : (
        // An <img>, never inlined markup: see OrisoFace for why.
        <img
          className={styles.artwork}
          src={artwork}
          width={inner}
          height={inner}
          alt=""
          draggable={false}
          data-testid="oriso-person-artwork"
        />
      )}
    </span>
  );
};
