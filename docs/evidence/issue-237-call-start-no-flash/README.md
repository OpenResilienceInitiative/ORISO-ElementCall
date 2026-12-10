# #237: no white page or grey scrim while a call opens

Frame strips from dev.oriso.org, 4 Dec 2026: a real counsellor → advice seeker
video call with synthetic test accounts, Chromium at 4x CPU, CDP screencast
with timestamps (seconds after the click). "Before" is a local build of
ORISO-ElementCall `dev`, "after" is this branch; both were served to the Dev
page through request routing. Nothing was deployed.

| Strip                                 | Shows                                                                                                                                          |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `01-before-dark-1440.png`             | Dark scheme, desktop: the call area turns white for about 1.2 s before the call paints.                                                        |
| `01-after-dark-1440.png`              | The same start with this branch: the call area stays dark.                                                                                     |
| `02-before-dark-390.png`              | Dark scheme, phone: the whole screen turns white.                                                                                              |
| `02-after-dark-390.png`               | The same start with this branch: dark from "Connecting" to the call.                                                                           |
| `03-before-light-1440-grey-scrim.png` | Light scheme, desktop: a grey scrim covers the call for one frame as the call view appears (the closed reconnect overlay fading out on mount). |

There is no light "after" strip of this branch alone: the light A/B run was
recorded together with a parked change (a dark stage while video loads), so
its strip would show more than this branch does. The scrim fix is covered by
`src/room/InCallView.test.tsx` (no scrim before a reconnect, an open scrim
while reconnecting), and the frame analysis counted 0 flashes at 1440 and 390
in light and dark with this branch.
