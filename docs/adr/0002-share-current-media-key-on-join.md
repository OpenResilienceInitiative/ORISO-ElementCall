# ADR 0002: Share the current media key with newcomers instead of rotating

- Status: accepted; the default since ADR 0003 lets the platform choose otherwise
- Date: 8 December 2026
- Decided by: the ORISO product owner
- Applies to: the `keyRotationGracePeriodMs` join option in `enterRTCSession` (`src/state/CallViewModel/localMember/LocalMember.ts`) and the key re-sends in `.yarn/patches/matrix-js-sdk-npm-43.0.0-oriso.patch` (`RTCEncryptionManager`)

## Context

In an encrypted call, every person encrypts their camera and microphone with their own media key. Element Call sends that key to every other device in the call as an encrypted to-device message.

matrix-js-sdk changes the key in two situations:

- **Someone leaves.** Every remaining person makes a new key and sends it to the others. The person who left cannot read what is sent afterwards. This stays.
- **Someone joins.** Upstream, every person makes a new key if their current key is older than 10 seconds, so the newcomer cannot read what was sent before they joined.

A new key is used only after `use_key_delay_ms` (3 s on Dev), so that slow deliveries still arrive in time. While everybody switches keys, two things happen that people notice:

- The newcomer sees the others' video only once they switch to the new key, up to 3 s later.
- Each sender briefly pauses its camera and microphone while it loads its new key. After that pause the video encoder has to restart, and the others see frozen video for seconds.

ORISO calls are often small groups: a counsellor and an advice seeker, then an interpreter or a supervisor joins. In those calls, every join froze the video of the people already talking.

## Decision

A join never changes the key. The newcomer gets each person's current key. Every leave still changes the key, for everybody who stays.

Because a join no longer sends a fresh key to everybody, it can no longer repair a key that got lost on its way. So every key that is sent, to a newcomer or to everybody after a leave, is sent again after 3, 10 and 30 seconds to whoever is still in the call. A change of key that fails before the key is in use is undone, so the next change of membership tries again.

This replaces the earlier rule from #227, which shared the current key only in a call of two.

## Consequences

Better:

- Nobody's video or audio freezes when someone joins. See "Evidence".
- The newcomer no longer has to wait for the others to switch to a new key (up to `use_key_delay_ms`). In the 3 measured runs this did not show up as a faster first picture: how fast the first key reaches a brand-new device decided that, and it varied from 2 to 12 seconds with both rules (see "Evidence").
- Fewer key messages per join: each person sends their key to the newcomer only, not to everybody again.

Worse, and accepted:

- A newcomer receives the key that has been in use since the last leave. Anyone who had recorded the encrypted media since that leave, for example from the media server, and then joins, can decrypt that recording. Media from before the last leave stays protected, because every leave changes the key.
- The person who left can read media for up to `use_key_delay_ms` (3 s) after their leave, as before. This decision does not change that.
- More key messages per leave: each person sends the new key again three times to everybody who stays.
- This differs from upstream Element Call. Since matrix-js-sdk 43 the join rule needs no patch: the app passes an unlimited `keyRotationGracePeriodMs`, and the SDK handles a leave before it looks at this value. The key re-sends still live in the yarn patch and have to be carried over on every matrix-js-sdk upgrade. `src/state/CallViewModel/localMember/LocalMember.test.ts` fails if the option is lost, and `src/e2ee/rtcKeyReshare.test.ts` fails if the SDK stops honouring it or the re-sends are lost.

## Alternatives considered

- **Keep the upstream rule (change the key on a join after 10 s).** Strongest protection of earlier media against newcomers. Every join freezes everybody's video for seconds.
- **Share only in a call of two (#227).** The second person learns nothing new, because a call of two has only the remaining person's media since the last leave. Group calls keep freezing on every join.
- **Give the newcomer a ratcheted key.** Upstream notes this as the future approach: the newcomer would get a key derived from the current one and could not decrypt earlier frames. matrix-js-sdk 39.4.0 has no way to hand out a ratcheted key over to-device messages. Revisit when upstream supports it.

## Evidence

Measured locally: Synapse 1.158.0, LiveKit SFU 1.13.5, Chromium, ORISO design, `use_key_delay_ms` 3000. A joins, B joins 3 s later, C joins after 15 s, and C leaves 15 s after that. 3 runs per variant. Values for the 12 s after C joins. When C leaves, both rules change the key, and the measurements match.

| When C joins (6 sender/receiver pairs)                  | Change the key on a join (#227) | Share the current key (this decision) |
| ------------------------------------------------------- | ------------------------------- | ------------------------------------- |
| Sender pauses its media                                 | median 16 ms                    | 0                                     |
| Frozen video at the receiver (WebRTC freeze time)       | median 0.30 s, up to 3.06 s     | 0 in all runs                         |
| Missing audio at the receiver                           | median 52 ms                    | 0                                     |
| Key messages from A and B                               | 6 target devices, 11.1 KB       | 4 target devices, 7.6 KB              |
| Newcomer's first decrypted frame after opening the call | median 6.6 s (4.7 to 9.4 s)     | median 8.9 s (2.0 to 12.4 s)          |

The newcomer's wait depends mostly on whether the first key sent to a brand-new device is accepted. When it is not, the re-share after 3 or 10 seconds delivers it. That happens with both rules, and 3 runs each are too few to tell the two apart. It is tracked separately.

Tests: `src/e2ee/rtcKeyReshare.test.ts`, "share-on-join (ORISO patch, ADR 0002)".
