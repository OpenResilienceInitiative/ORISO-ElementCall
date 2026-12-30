# ADR 0003: The platform chooses when media keys change

- Status: accepted
- Date: 24 December 2026
- Decided by: the ORISO product owner (ORISO-Frontend#3128)
- Applies to: the `orisoKeyRotation` URL parameter, `src/e2ee/keyRotation.ts` and `.yarn/patches/matrix-js-sdk-npm-43.0.0-oriso.patch`

## Context

ADR 0002 keeps the key on a join, so that nobody's video freezes. The price is that a newcomer could decrypt media recorded since the last leave. Some platform operators do not want to pay it; others would rather have no interruption at all.

## Decision

The platform admin chooses one value for the whole platform. ORISO-Frontend passes it to every call it starts.

| Value             | New key on join | New key on leave |
| ----------------- | --------------- | ---------------- |
| `JOIN_AND_LEAVE`  | yes             | yes              |
| `LEAVE` (default) | no              | yes              |
| `JOIN`            | yes             | no               |
| `NEVER`           | no              | no               |

The admin can also set a group size (`orisoKeyRotationJoinLimit`, suggested 10, 0 = off). From that many devices in the call on, a join keeps the key; a leave behaves as chosen. In large calls a key change costs one message per device and freezes more often. The price: above that size a newcomer could decrypt media recorded before they joined. Every device counts the same membership list, so they agree apart from short sync delays.

While our own new key is on its way, the call shows "Sharing new keys …".

## Consequences

- With `JOIN_AND_LEAVE` and `JOIN`, a join can freeze video for up to the key delay, as measured in ADR 0002.
- With `JOIN` and `NEVER`, somebody who left can still decrypt later media if they can get hold of it (until the next join with `JOIN`).
- A change applies to calls opened afterwards. Somebody who enters a running call after a change uses the new value for their own key. The call still works, because each sender's key carries its own index.
- The patch to matrix-js-sdk gains `rotateKeyOnLeave`, and no longer replaces a first key that was made a moment ago when the grace period is 0.
