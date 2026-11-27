# R3 Codex Luna Follow-up Summary (2026-11-24)

- **Agent / Model:** Codex `0.171.0` + `gpt-6-luna` (medium reasoning, ChatGPT subscription)
- **Counted runs:** 24/24 (3/3 per cell, 0 crashes, 0 timeouts)
- **Active excluded runs:** 3 (archived `git`-flagged runs: G7/A0 n3, G7/A1 n1, G7/A1 n4)
- **Historical A1 0.21.41 relay archive:** 7 sanitized runs preserved in `results/sanitized-archive-a1-0.21.41/`
- **Modeled API cost:** $0.213038 (24 counted) / $0.248668 (all 27 active non-pilot)

## G5 — Pull to refresh (12/12 counted fixed)

| Arm | Counted | Fixed | Median wall (s) | Median calls | Median input | Median output | Median cost ($) |
|---|---:|---:|---:|---:|---:|---:|---:|
| `A0` | 3/3 | 3/3 | 49.43 | 10 | 216,352 | 1,393 | $0.005195 |
| `A1` | 3/3 | 3/3 | 94.03 | 17 | 415,436 | 2,503 | $0.009009 |
| `A2` | 3/3 | 3/3 | 79.85 | 15 | 446,845 | 2,142 | $0.011460 |
| `A3` | 3/3 | 3/3 | 51.90 | 15 | 271,512 | 1,330 | $0.005903 |

## G7 — Persisted state (0/12 counted fixed; neutral A0–A3 order)

0/12 counted runs fixed G7. Time and cost below reflect how long `gpt-6-luna` (medium) tried before giving up, not tool efficiency.

| Arm | Counted | Fixed | Median wall (s) | Median calls | Median input | Median output | Median cost ($) |
|---|---:|---:|---:|---:|---:|---:|---:|
| `A0` | 3/3 | 0/3 | 68.31 | 15 | 337,081 | 2,307 | $0.008527 |
| `A1` | 3/3 | 0/3 | 99.23 | 14 | 301,909 | 2,851 | $0.006157 |
| `A2` | 3/3 | 0/3 | 84.73 | 21 | 759,858 | 2,834 | $0.012135 |
| `A3` | 3/3 | 0/3 | 62.55 | 17 | 303,351 | 1,887 | $0.007161 |
