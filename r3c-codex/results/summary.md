# R3c Codex Luna summary (2026-11-29)

- Agent / model: Codex 0.171.0 + gpt-6-luna (medium), ChatGPT subscription. Cutoffs: r3c-codex/cutoff-r3c.json (frozen 2026-11-29T12:14:05Z) and, for the 6 cold A2 runs, r3c-codex/cutoff-r3c-cold.json (frozen 13:19:35Z).
- Arms: A0 AXe 2.0.4 relay, A1 agent-device 0.21.42 (prefix_rule), A2 Argent 0.35.0 with a warm tool-server its MCP uses, A3 Parallax 0.1.0-beta.16.
- Counted runs: 24/25; flagged 1; Device Hub opened 0; A2 warm check passed 7/7.
- Modeled API cost (counted): $0.276018.
- Excluded by the transcript scanner: G5/A2 n3 (a git command), replaced by a clean run with the next n.
- Wall = the Codex turn (transcript durationMs). R3's public runs.csv used another wall measure, so R3 is re-read here the same way.

## G5 (pull to refresh)

| Arm | Counted | Fixed | Median wall (s) | Median calls | Median gestures | Failed gestures | Median input | Median output | Median cost ($) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| A0 | 3/3 | 3/3 | 49.22 | 11 | 2 | 1 | 236,691 | 1,585 | $0.007436 |
| A1 | 3/3 | 3/3 | 109.80 | 22 | 3 | 5 | 374,766 | 2,827 | $0.008558 |
| A2 | 3/3 | 3/3 | 81.13 | 18 | 3 | 0 | 1,630,021 | 2,603 | $0.028665 |
| A3 | 3/3 | 3/3 | 47.29 | 15 | 3 | 3 | 306,566 | 1,471 | $0.006459 |

## G7 (persisted hidden storage)

| Arm | Counted | Fixed | Median wall (s) | Median calls | Median gestures | Failed gestures | Median input | Median output | Median cost ($) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| A0 | 3/3 | 0/3 | 49.16 | 10 | 0 | 0 | 245,509 | 1,948 | $0.006589 |
| A1 | 3/3 | 0/3 | 89.08 | 20 | 2 | 2 | 462,992 | 3,100 | $0.009257 |
| A2 | 3/3 | 0/3 | 84.09 | 18 | 0 | 0 | 974,328 | 2,900 | $0.018230 |
| A3 | 3/3 | 0/3 | 47.94 | 18 | 0 | 0 | 216,743 | 1,728 | $0.004960 |

## A2: R3 (Argent 0.34.0) against R3c-cold and R3c (Argent 0.35.0)

R3's A2 ran with its own tool-server autospawned inside the turn and with no simulator device set in its HOME, so every Argent gesture failed ("Failed to initialize SimulatorControl"). R3c-cold (Argent 0.35.0) has the device set but stays cold the R3 way; R3c (Argent 0.35.0) has both. R3 against R3c-cold changes the version and the device set together.

| Series | Task | Fixed | Median wall (s) | Median calls | Argent gesture calls (all runs) | Of them failed | Median cost ($) |
|---|---|---:|---:|---:|---:|---:|---:|
| R3, 0.34.0 cold, no device set | G5 | 3/3 | 79.44 | 15 | 6 | 6 | $0.011460 |
| R3, 0.34.0 cold, no device set | G7 | 0/3 | 84.04 | 21 | 5 | 5 | $0.012135 |
| R3c-cold, 0.35.0 cold, device set | G5 | 3/3 | 69.96 | 15 | 9 | 0 | $0.017108 |
| R3c-cold, 0.35.0 cold, device set | G7 | 0/3 | 64.29 | 16 | 5 | 0 | $0.016037 |
| R3c, 0.35.0 warm | G5 | 3/3 | 81.13 | 18 | 12 | 0 | $0.028665 |
| R3c, 0.35.0 warm | G7 | 0/3 | 84.09 | 18 | 6 | 0 | $0.018230 |

R3c-cold (6/6 counted): the agent's own tool-server autospawned inside the turn; Argent's simulator-server started 1 to 10 s after the agent's first tool call in every run. In R3c (warm) it was up before the clock in every run. With n = 3 the medians do not show that start as a cost.

## The other arms, R3 against R3c (run-to-run noise; only the device-set link in HOME changed for them)

| Arm | Task | R3 fixed | R3c fixed | R3 median wall (s) | R3c median wall (s) | R3 median cost ($) | R3c median cost ($) |
|---|---|---:|---:|---:|---:|---:|---:|
| A0 | G5 | 3/3 | 3/3 | 48.62 | 49.22 | $0.005195 | $0.007436 |
| A0 | G7 | 0/3 | 0/3 | 67.71 | 49.16 | $0.008527 | $0.006589 |
| A1 | G5 | 3/3 | 3/3 | 93.76 | 109.80 | $0.009009 | $0.008558 |
| A1 | G7 | 0/3 | 0/3 | 99.06 | 89.08 | $0.006157 | $0.009257 |
| A3 | G5 | 3/3 | 3/3 | 51.41 | 47.29 | $0.005903 | $0.006459 |
| A3 | G7 | 0/3 | 0/3 | 62.01 | 47.94 | $0.007161 | $0.004960 |
