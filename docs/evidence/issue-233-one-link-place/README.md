# #233: one place for the call's link

Local harness screenshots, 8 Dec 2026: `harness/einzelCall.html` from
`origin/dev` (9872774b, "before") and from this branch ("after"). No server,
no real people; names and animals are the harness's made-up ones.

| File                               | URL parameters                             | Shows                                                       |
| ---------------------------------- | ------------------------------------------ | ----------------------------------------------------------- |
| `01-before-desktop-menu.png`       | `?invite=1&waiting=1&hostShare=1&header=1` | ⋮ with "Einladelink senden", "Gäste" button with 1 knocking |
| `01-after-desktop-menu.png`        | same                                       | ⋮ without the link entry; no "Gäste" button                 |
| `02-after-desktop-knock-count.png` | same                                       | the knock count is now on ⋮                                 |
| `03-before-phone-menu.png`         | same, `&mobile=1`                          | phone ⋮ with "Einladelink senden"                           |
| `03-after-phone-menu.png`          | same, `&mobile=1`                          | phone ⋮ without it                                          |
| `04-before-waiting-line.png`       | `?alone=1&invite=1&hostShare=1&header=1`   | waiting line with "Link teilen"                             |
| `04-after-waiting-line.png`        | same                                       | waiting line without it                                     |

The host's share button itself is drawn by ORISO-Frontend (#2900) and is not
part of these harness pages.
