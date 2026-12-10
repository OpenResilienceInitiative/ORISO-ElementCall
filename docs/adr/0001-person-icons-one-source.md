# ADR 0001: A person's icon has one source, one loader and two renderers

- Status: accepted (Frank, 8 Dec 2026)
- Context issue: [#234](https://github.com/OpenResilienceInitiative/ORISO-ElementCall/issues/234)
  (laser pointer with the person's icon), parent [#221](https://github.com/OpenResilienceInitiative/ORISO-ElementCall/issues/221)

## Problem

A call shows people in many places: the tiles, the Einzelgespräch circle, the
participants list, and since #234 the laser pointer. Each place needs the same
answer to "what does this person look like here?": their animal or motif in
their colour, as the chat shows it, or — while the drawing is not there yet,
or if it never arrives — their letters.

Two things go wrong when each place answers on its own:

1. **An empty circle.** A place that draws `identity.initials ?? ""` shows a
   coloured circle with nothing in it while the drawing loads, and for good if
   the host is unreachable. People read that as a broken call.
2. **The wrong letters.** A place that takes letters from the Matrix display
   name puts "HS" for `hugo.simpson_at_…` on screen: the advice seeker's real
   initials, in a service built around anonymity.

Before this ADR the participants list had its own copy of the drawing logic,
and the pointer prototype had a third. Each copy was correct when written; the
next change to one of them would not have reached the others.

## Decision

| Step       | The one place                                       | What it guarantees                                                                                               |
| ---------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Source     | `useOrisoIdentity(userId, displayName)`             | The published identity, or `fallbackIdentity`: letters in a colour from the user id. Never an animal it guessed. |
| Loader     | `useArtwork(identity, parentUrl)`                   | The drawing from the host, as an `<img>` URL, or `null` while it is not there.                                   |
| Letters    | `lettersFor(identity)`                              | The record's letters, else the letters of the name it carries, else `?`. Never empty, never from a login name.   |
| Renderer 1 | `OrisoFace` (`src/oriso/OrisoFace.tsx`)             | Stage forms: lift, lean, halo, camera in place of the drawing.                                                   |
| Renderer 2 | `OrisoPersonIcon` (`src/oriso/OrisoPersonIcon.tsx`) | Small flat circles: a list row, a pointer.                                                                       |

Rules:

1. **Nobody builds an identity.** A place that draws a person gets it from
   `useOrisoIdentity`. If ORISO is off (`undefined`), the place either uses
   upstream's Matrix avatar (tiles) or `fallbackIdentity` (the pointer, which
   only exists in ORISO calls) — never something of its own.
2. **Nobody loads a drawing.** Only the two renderers call `useArtwork`.
3. **The placeholder ladder is fixed:** drawing → `lettersFor` → `?`. A
   renderer never shows an empty circle.
4. **Pass the identity through, not its parts.** A tile hands the identity to
   `MediaView`, which hands it to `OrisoFace`; nobody in between picks out
   `bg` or `initials` to draw something of their own.
5. **A new place is added here first.** `src/oriso/personIconSites.test.ts`
   fails when a file starts or stops drawing a person; its message points
   here.

## Inventory

Every place in `src/` that draws a person, or decides what a person looks
like. `personIconSites.test.ts` keeps this list honest.

### ORISO

| File                                      | What it draws                                     | How                                                                                |
| ----------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `src/oriso/useOrisoIdentities.ts`         | — (source)                                        | `useOrisoIdentity`, `shownNameOnStage`; both fall back to `fallbackIdentity`       |
| `src/oriso/identity.ts`                   | — (source)                                        | `fallbackIdentity`, `initialsFor`                                                  |
| `src/oriso/artwork.ts`                    | — (loader)                                        | `useArtwork`                                                                       |
| `src/oriso/OrisoFace.tsx`                 | Renderer 1: the person's form on the stage        | `useArtwork`, `lettersFor`                                                         |
| `src/oriso/OrisoPersonIcon.tsx`           | Renderer 2: a small flat circle                   | `useArtwork`, `lettersFor`                                                         |
| `src/tile/MediaView.tsx`                  | Every tile: grove, fields, spotlight, 1:1, circle | `<OrisoFace>` with the identity it is given; upstream `<Avatar>` when ORISO is off |
| `src/tile/GridTile.tsx`                   | — (passes through)                                | `useOrisoIdentity` → `MediaView`                                                   |
| `src/tile/SpotlightTile.tsx`              | — (passes through, twice)                         | `useOrisoIdentity` → `MediaView`                                                   |
| `src/oriso/OrisoParticipantsPanel.tsx`    | "Teilnehmende": one icon per person, 36 px        | `useOrisoIdentity` → `<OrisoPersonIcon>`                                           |
| `src/oriso/pointer/SharePointerLayer.tsx` | Laser pointer: the icon inside the drop, 26 px    | `useOrisoIdentity` (or `fallbackIdentity`) → `<OrisoPersonIcon>`                   |
| `src/oriso/WaveBand.tsx`                  | No icon: the speaker's name and colour            | `useOrisoIdentity`                                                                 |
| `src/oriso/KreisCentre.tsx`               | No icon: the speaker's name                       | `useOrisoIdentity`                                                                 |

### Upstream (Matrix avatars, not ORISO identities)

These draw compound-web's `Avatar` from the Matrix profile. They are listed so
nobody has to search for them again.

| File                                                                    | What it draws                                     | In an ORISO call?                                       |
| ----------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------- |
| `src/tile/TileAvatar.tsx`                                               | Wrapper around `Avatar` for tiles and the preview | via the two rows below                                  |
| `src/room/VideoPreview.tsx`                                             | My own avatar in the lobby preview                | only if the host turns the lobby on (`skipLobby=false`) |
| `src/room/InCallView.tsx`                                               | The callee in the "ringing" overlay               | only in a ringing DM call (`waitForCallPickup`)         |
| `src/Header.tsx`                                                        | The room's avatar (a room, not a person)          | no (an ORISO call draws its own header)                 |
| `src/UserMenu.tsx`                                                      | My avatar in the standalone app's user menu       | no (standalone app only)                                |
| `src/home/CallList.tsx`                                                 | Room avatars on the standalone home screen        | no (standalone app only)                                |
| `src/input/AvatarInputField.tsx`, `src/settings/ProfileSettingsTab.tsx` | Editing my own avatar in the settings             | no (profile settings are hidden in the widget)          |

**Open:** if the lobby or the ringing overlay is ever shown in an ORISO call,
they show letters from the Matrix profile — rule 1 is broken there. Route them
through `useOrisoIdentity` + `OrisoPersonIcon` before turning either on.

## Example

Adding a person's icon to a new place, say a "who is speaking" toast:

- **With this ADR:** `const identity = useOrisoIdentity(userId, displayName);`
  then `<OrisoPersonIcon identity={identity} size={24} parentUrl={parentUrl} />`
  (with the `fallbackIdentity` stand-in where ORISO may be off), and add the
  file to the inventory above and to `personIconSites.test.ts`. The toast gets
  the animal, the letters while it loads, the right colour and the
  anonymity-safe letters for free.
- **Without it:** the toast would read the record from the stage context,
  fetch the SVG itself, decide what to show while it loads, pick letters from
  the display name, pick a colour for people who published nothing — and every
  one of those five decisions can drift from the tiles. The first visible
  symptom would be an empty circle or a login name's initials in production.

## Enforcement

- `src/oriso/personIconSites.test.ts` scans `src/` for the markers above
  (`<OrisoFace`, `<OrisoPersonIcon`, `useArtwork(`, `lettersFor(`,
  `useOrisoIdentity(`, `fallbackIdentity(`, `<Avatar`, `<TileAvatar`,
  `<AvatarInputField`) and compares the files with its list. A new file fails
  the test until it is added there and here; the test also checks that every
  listed file is named in this document.
- `OrisoPersonIcon.test.tsx` and `OrisoFace.test.tsx` pin the placeholder
  ladder: drawing, then letters, never empty.

## Consequences

- A change to the placeholder (e.g. a different letter size) is made once.
- The participants list and the pointer look the same for the same person.
- The inventory test is a small cost on every new place: one line in the test
  and one row here.
