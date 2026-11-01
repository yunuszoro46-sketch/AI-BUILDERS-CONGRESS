# QuakeShield test log

Record only what was actually run. Every row needs a date, a phone, and a screenshot filename.

## Test phones
| Phone | Model | Android | Chrome | Chrome flag set | Notes |
|---|---|---|---|---|---|
| P1 | | | | | |
| P2 | | | | | |

## Spike (by hand, before T01)
| # | Test | P1 | P2 | Notes / screenshot |
|---|---|---|---|---|
| S1 | SW registers, geolocation prompts, randomUUID works | | | |
| S2 | Gateway option chosen: ___ ; hotspot IP: ___ ; walk-away range: ___ m | | | |
| S3 | Airplane + Wi-Fi on, joined 10 min, stays connected | | | |
| S4 | PMTiles from cache offline with Range | | | |
| S5 | Bangla as tile label vs HTML marker (photo both) | | | |
| S6 | osmnx graph counts: nodes ___ edges ___ | | | |
| S7 | Two phones hit gateway at once, both < 5 s | | | |

## Acceptance tests (Sun 9 – Mon 10 Nov)
| # | Test | Target | Measured | Pass | Screenshot |
|---|---|---|---|---|---|
| T1 | Airplane cold start | map < 3 s, 0 packets | | | |
| T2 | SOS survives force-close + reboot | present, amber, save < 10 s | | | |
| T3 | 3 queued reports sync | all blue < 30 s | | | |
| T4 | 10 POSTs same id | 1 row, 10 identical receipts | | | |
| T5 | Kill gateway mid-sync | 0 lost, 0 dup | | | |
| T6 | Confirm → reroute; wrong PIN | < 500 ms; 401 | | | |
| T7 | Gateway off | chips unchanged, last-seen shown | | | |
| T8 | Confirm one direction | both excluded | | | |
| T9 | Confirmed + reported same edge | stays confirmed | | | |
| T10 | Walk test | farthest sync: ___ m, conditions: ___ | | | |
| T11 | Model key removed | all Tier 1 pass, "unclassified" | | | |
| T12 | Gateway runtime | ___ h on ___ (device) | | | |
| T13 | Malformed report in queue | others sync, 400 marked | | | |
| T14 | Clear a confirmed hazard | route restores, reason stored | | | |

## Bangla string sign-off
Signed off by: ___ on ___
