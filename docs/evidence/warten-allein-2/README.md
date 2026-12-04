# Warten allein, zweite Runde (#210)

Aufnahmen aus `harness/einzelCall.tsx` (Chromium, 2x), kein laufender Anruf:
kein LiveKit, kein Matrix, keine echte Kamera.

| Platte                                 | Inhalt                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `01-phone-dark-audio-waiting.png`      | Ganzer Kreis ohne roten Rand, Warte-Zeile mit „seit 12:07“ und „Link teilen“; keine Gesprächsdauer im Kopf.        |
| `02-phone-dark-muted.png`              | Mikrofon aus: durchgestrichenes Mikro statt stiller Balken.                                                        |
| `03-desktop-light-audio-waiting.png`   | Desktop, hell.                                                                                                     |
| `04-desktop-video-alone-camera-on.png` | Videoanruf, eigene Kamera an: eigenes Bild über die ganze Bühne (das Harness hat kein Video, daher die Initialen). |
| `05-phone-video-alone-camera-on.png`   | Dasselbe auf dem Handy.                                                                                            |
| `06-phone-light-no-invite.png`         | Wer keinen Link teilen darf, bekommt keinen Knopf.                                                                 |
| `07-phone-invite-open.png`             | „Link teilen“, wenn der Browser nicht kopieren darf: die Karte über der Zeile.                                     |
