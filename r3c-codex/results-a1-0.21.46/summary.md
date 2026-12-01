# R3c-A1-0.21.46 Codex Luna summary (2026-12-01)

- Only A1 rerun: agent-device 0.21.46 with the official skill of tag v0.21.46, prefix_rule on the pinned absolute path, warm start (`doctor` + `prepare ios-runner`), the device set linked in HOME. Everything else as R3c: Codex 0.171.0 + gpt-6-luna (medium), the same tasks, scorer, prices and simulator.
- Cutoff: bench/r3-codex/cutoff-r3c-a1-0.21.46.json, frozen 2026-12-01T12:53:30Z; corrected at 15:10Z before any run (the Argent and Parallax pins copied unchanged from R3c, which the harness requires in every round).
- Counted runs: 6/7; excluded by the transcript scanner: G5 n3 (the word "git" in Xcode build settings that an `rg` printed; no git command ran), replaced by a clean run with the next n. Device Hub opened 0.
- Modeled API cost (counted): $0.067855.

## A1: R3 (0.21.42, 2026-11-24), R3c (0.21.42, 2026-11-29), today (0.21.46)

| Series | Task | Counted | Fixed | Median wall (s) | Median calls | Median gestures | Failed gestures | Chained calls (ran, exit 0) | Wrong-path calls | Median input | Median output | Median cost ($) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| R3, 0.21.42 | G5 | 3 | 3/3 | 93.76 | 17 | 2 | 2 | 1 | 0 | 415,436 | 2,503 | $0.009009 |
| R3c, 0.21.42 | G5 | 3 | 3/3 | 109.80 | 22 | 3 | 5 | 1 | 1 | 374,766 | 2,827 | $0.008558 |
| today, 0.21.46 | G5 | 3 | 3/3 | 60.73 | 11 | 3 | 5 | 0 | 0 | 229,315 | 1,613 | $0.006596 |
| R3, 0.21.42 | G7 | 3 | 0/3 | 99.06 | 14 | 3 | 5 | 0 | 0 | 301,909 | 2,851 | $0.006157 |
| R3c, 0.21.42 | G7 | 3 | 0/3 | 89.08 | 20 | 2 | 2 | 0 | 1 | 462,992 | 3,100 | $0.009257 |
| today, 0.21.46 | G7 | 3 | 0/3 | 125.14 | 25 | 6 | 7 | 0 | 4 | 571,022 | 4,490 | $0.012070 |

## Today per run

No agent-device call was refused by the sandbox or the prefix_rule in any series. Chained: two pinned calls joined with && in one command; both ran. Wrong path: the agent typed `…/tools/agent-device` (no version folder) instead of the pinned path; zsh answers 127 and the call never reaches the rule or the tool.

| Run | Counts | Fixed | agent-device ran | agent-device calls | Non-zero exit | Chained calls (ran, exit 0) | Wrong-path calls | Pull-to-refresh calls | Their host time (ms) | Settled after (ms, agent-device) |
|---|---|---|---|---:|---:|---:|---:|---|---|---|
| G5 n1 | yes | yes | 0.21.46 | 7 | 0 | 0 | 0 | scroll refresh / scroll refresh / scroll refresh | 2034 / 3659 / 5967 | - / 1871 / 3965 |
| G7 n1 | yes | no | 0.21.46 | 26 | 8 | 0 | 3 | - | - | - |
| G5 n2 | yes | yes | 0.21.46 | 3 | 0 | 0 | 0 | scroll refresh | 6102 | 4072 |
| G7 n2 | yes | no | 0.21.46 | 16 | 4 | 0 | 1 | - | - | - |
| G5 n3 | no (1 flag) | yes | 0.21.46 | 6 | 1 | 0 | 0 | scroll refresh | 6053 | 4012 |
| G7 n3 | yes | no | 0.21.46 | 9 | 1 | 0 | 0 | - | - | - |
| G5 n4 | yes | yes | 0.21.46 | 13 | 2 | 0 | 0 | scroll refresh / scroll refresh / scroll refresh / scroll refresh / scroll refresh | 6251 / 5670 / 4863 / 2444 / 6040 | 3933 / 3891 / 2836 / 640 / 4013 |

Caveats: only A1 was rerun, on another day than R3 and R3c, so this is a cross-day comparison; n = 3 per task; the changes in 0.21.43 to 0.21.46 are the maintainers' own (pull-to-refresh intents, settle on a deadline, faster coordinate taps, the shell-literal ref format). The new skill line on hosts that allow agent-device by command name does not apply here: our rule allows the absolute path, as in R3 and R3c.
