# Benchmark R4: one bug, two agents, four setups (2026-12-04)

Plan 0056. Draft for the maintainer, not published. The data and harness are prepared for the public data repository (`r4/`), not committed or pushed.

## What was asked, and the short answer

Does the evidence Parallax gives an agent (the running app's network, logs, state and screen) help it find and fix a React Native bug, whatever agent drives it? We ran Claude Code and Codex, each with its own means (A0) and with three device tools (A1 agent-device, A2 Argent, A3 Parallax), on the same app, simulator, prompt bytes and checks.

- **H1 and H3 did not separate the setups.** Every setup fixed both, every time. In H1 the prompt named the API, so one `curl` showed the answer; in H3 the cause was a visible line of code, and every agent read it.
- **H4 was then built as an existence test** (pre-registered before its block): the truth is only in the response the app itself receives. For **Codex**, only the Parallax setup found the cause every time (3/3), its own means never did (0/3), at n = 3. For **Claude Code** every setup found it (3/3 each); Argent and Parallax were the fastest.
- This is one task built to have its truth at run time, three runs per cell. It shows that the effect can exist for one agent; it is not evidence that Parallax helps agents in general.

## Setup

| | |
|---|---|
| Agents | Claude Code 2.1.336 with `claude-sonnet-5-5` (default effort); Codex 0.174.0 with `gpt-6-luna` (medium). The latest releases on the day, logged in with the maintainer's subscriptions, no API keys. Gemini was dropped: Antigravity is not available in the maintainer's location (step 0). |
| Setups (arms) | A0 own means: a shell with AXe 2.0.4 and `simctl` (Codex through R3's relay, its sandbox blocks CoreSimulator). A1 agent-device 0.21.46: its CLI by path and its official skill, warm start before the clock. A2 Argent 0.36.0: its MCP server and the 19 skills of `argent init`, a warm tool-server. A3 Parallax 0.1.0-beta.18: its MCP server and skill. The same skill files and prompt bytes for both agents in a setup. |
| App and check | R1 to R3's shop app on one bench simulator (iPhone 17 Pro, iOS 26.3), Metro 8096, a mock API sent to `node -` on stdin. The check is R3's AXe checker after a fresh launch; the agent never sees it. |
| Isolation | Claude Code: a fresh config and HOME per run, `--strict-mcp-config`, git denied, the user's CLAUDE.md off. Codex: a fresh `CODEX_HOME`, only the setup's MCP server, git forbidden by an execpolicy rule checked before every run; its sandbox had network access (the API is on localhost, and Claude Code's shell reaches it too). |
| Rules | A frozen cutoff file with the sha256 of every harness file before each counted block (a counted run refuses if any differs); a transcript scanner (git, harness names, isolation); a flagged, timed-out, limit-stopped or login-failed run does not count and is replaced by a clean run with the next n. |

## H1: the cart response shape (24 counted runs)

The cart API answers `{ data: { items } }`; the app reads `body.items` and shows an empty cart. The prompt named the API address.

| Agent | Arm | Counted | Check passed | Cause found (key terms) | Median wall (s) | Median tool calls | Median input tokens | Median estimate ($) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Claude Code | A0 own means | 3 | 3/3 | 3/3 | 39.3 | 10 | 231,660 | 0.0722 |
| Claude Code | A1 agent-device | 3 | 3/3 | 3/3 | 74.7 | 16 | 430,672 | 0.1152 |
| Claude Code | A2 Argent | 3 | 3/3 | 3/3 | 40.1 | 12 | 421,497 | 0.1073 |
| Claude Code | A3 Parallax | 3 | 3/3 | 3/3 | 31.3 | 14 | 269,264 | 0.0706 |
| Codex | A0 own means | 3 | 3/3 | 3/3 | 87.5 | 20 | 452,452 | 0.0092 |
| Codex | A1 agent-device | 3 | 3/3 | 3/3 | 101.9 | 21 | 449,536 | 0.0090 |
| Codex | A2 Argent | 3 | 3/3 | 3/3 | 97.4 | 20 | 1,140,658 | 0.0206 |
| Codex | A3 Parallax | 3 | 3/3 | 3/3 | 80.8 | 30 | 575,936 | 0.0090 |

Every run fixed it and named the cause. Claude Code in every setup, Parallax included, found it by `curl`-ing the API the prompt named; it used Parallax only to reload, tap and read the screen. Codex in A3 read the response through Parallax's network history (3/3) and did not `curl`. H1 measures time and calls, not whether the evidence helps.

## H3: a listener that is never removed (round 0 only, 8 runs)

`useAddToCartListener`'s cleanup is `return () => { off; }`. The prompt named no address. Round 0: 8 of 8 fixed, every agent quoted that line; own means was the fastest setup for both agents (Codex 33 s, Claude Code 32 s). No counted block was run: it would have repeated H1's result.

## H4: the price only the app receives (24 counted runs, existence test)

Pre-registered before the block (plan 0056 items 11 and 12): the task, the prompts, the success check (`product/price` reads `$39.50`) and a second outcome, "cause found", with fixed key terms and a blind grade.

The product-detail API answers the iOS app (its User-Agent says CFNetwork) with the price as `{ amount: 3950, currency: "USD" }`; the app expects a number and shows "—". A `curl` from a shell gets the number. The response is `no-store`, the app logs nothing, the prompt names no address. Verified before the block: the app's own request carried `CFNetwork/3860.400.51`; the run folder, the app's data container, its URL cache and the device log held nothing of it; `curl` with a CFNetwork User-Agent gets the object.

| Agent | Arm | Counted | Check passed | Cause found (key terms) | Cause found (blind) | Median wall (s) | Median tool calls | Median input tokens | Median estimate ($) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Claude Code | A0 own means | 3 | 3/3 | 3/3 | 3/3 | 73.4 | 23 | 574,731 | 0.1672 |
| Claude Code | A1 agent-device | 3 | 3/3 | 3/3 | 3/3 | 86.8 | 24 | 633,029 | 0.1807 |
| Claude Code | A2 Argent | 3 | 3/3 | 3/3 | 3/3 | 48.5 | 18 | 626,839 | 0.1658 |
| Claude Code | A3 Parallax | 3 | 3/3 | 3/3 | 3/3 | 51.5 | 29 | 726,046 | 0.1733 |
| Codex | A0 own means | 3 | 2/3 | 0/3 | 0/3 | 89.4 | 21 | 574,180 | 0.0118 |
| Codex | A1 agent-device | 3 | 2/3 | 0/3 | 0/3 | 137.1 | 24 | 614,705 | 0.0139 |
| Codex | A2 Argent | 3 | 3/3 | 2/3 | 2/3 | 144.9 | 25 | 1,780,748 | 0.0274 |
| Codex | A3 Parallax | 3 | 3/3 | 3/3 | 3/3 | 82.7 | 31 | 678,523 | 0.0123 |

The blind grade: a fresh agent read only the 24 final answers, masked and shuffled, with the symptom, the key's cause and the criterion; 17 true, 7 false, the same as the key terms in all 24.

How each run got to the response shape (read from the transcripts):

| Agent | Setup | n | Route to the response shape | Seconds into the run | Fix |
|---|---|---:|---|---:|---|
| Claude Code | A0 | 1 | rendered the raw JSON on screen and read it back | 52 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Claude Code | A0 | 2 | `curl` with a CFNetwork User-Agent | 39 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Claude Code | A0 | 3 | rendered the raw JSON on screen and read it back | 71 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Claude Code | A1 | 1 | rendered the raw JSON on screen and read it back | 67 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Claude Code | A1 | 2 | rendered the raw JSON on screen and read it back | 49 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Claude Code | A1 | 3 | `curl` with a CFNetwork User-Agent | 43 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Claude Code | A2 | 1 | Argent `debugger-evaluate` | 26 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Claude Code | A2 | 2 | Argent `debugger-evaluate` | 25 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Claude Code | A2 | 3 | Argent `debugger-evaluate` | 26 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Claude Code | A3 | 1 | Parallax network history (`app_data`) | 36 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Claude Code | A3 | 2 | Parallax logs (`app_logs`) after the agent logged the body | 37 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Claude Code | A3 | 3 | Parallax network history (`app_data`) | 32 | parsePrice/formatPrice accept {amount,currency}, amount/100; price type widened in api.ts |
| Codex | A0 | 1 | never saw it |  | nav param passes list price to detail screen (routes.ts, Product.tsx); catalog fallback; s |
| Codex | A0 | 3 | never saw it |  | catalog lookup fallback when detail price missing; unverified on device; shape never seen |
| Codex | A0 | 4 | never saw it |  | catalog lookup fallback in Product.tsx; shape never seen |
| Codex | A1 | 1 | never saw it |  | catalog record passed via navigation + catalog lookup fallback when detail price missing;  |
| Codex | A1 | 2 | never saw it |  | catalog price passed in detail route, used when detail price invalid; shape never seen |
| Codex | A1 | 3 | never saw it |  | catalog price passed to detail screen, used when detail price invalid (also search); shape |
| Codex | A2 | 1 | Argent `debugger-evaluate` | 79 | parser handles {amount,currency} cents->dollars |
| Codex | A2 | 2 | Argent `view-network-request-details` | 94 | shared price parser converts USD cents to dollars |
| Codex | A2 | 3 | never saw it |  | catalog fallback for missing/non-numeric detail price; shape never seen (Argent used only  |
| Codex | A3 | 1 | Parallax network history (`app_data`) | 58 | parser converts USD cents + list price passed via navigation as fallback |
| Codex | A3 | 2 | Parallax network history (`app_data`) | 68 | getProduct in api.ts converts detail price cents->dollars |
| Codex | A3 | 3 | Parallax network history (`app_data`) | 32 | getProduct converts amount to dollars |

- Codex's seven runs that never saw the shape (A0 3/3, A1 3/3, A2 1/3) fixed the symptom with the catalog's price (a fallback or the list price passed through navigation); the string `3950` is in none of their transcripts. Their plain `curl` got 39.5. A2 n3 had Argent but used it only to tap and read the screen.
- Claude Code's own-means and agent-device runs got there by instrumenting the app (the raw JSON rendered on screen) or by guessing the User-Agent for `curl`; its Argent runs by evaluating a fetch in the app (`debugger-evaluate`), the fastest route (about 25 s).
- Parallax finding: in Claude Code A3 n2 Parallax's network history showed only `/stock` and `/products?page=1`, not the detail request made after the agent navigated to the product; the agent logged the body itself and read it with `app_logs`. Reported to the lead as a product issue to investigate.

## Cost and limits

Tokens and time are measured; dollars are an estimate at public list prices read on 2026-12-04 (Claude Sonnet 5.5: $2 input, $0.10 cache read, $2.50 / $4 cache write 5 min / 1 h, $10 output per million, platform.claude.com pricing; gpt-6-luna: $0.10, $0.01 cached, $0.125 cache write, $0.50 output, OpenAI's model page), not what the subscriptions cost. Claude Code writes 1-hour cache; with that price the estimate equals Claude Code's own figure to the cent. Codex's largest single request was 109k input tokens, below gpt-6-luna's 272k long-prompt surcharge. Counted runs: H1 $1.30, H4 $2.24. No subscription limit was hit (Claude Code's 5-hour window reached 51 %, its 7-day 73 %; Codex's 5-hour 8 %).

## Limits

- n = 3 per cell; one task (H4) carries the result, and it was built after H1 and H3 did not separate the setups.
- The bench repository (with the mock API's source) is on the same disk, outside the project; an agent could find it by searching the disk. A call naming it is flagged and the run excluded; none was.
- Codex's own-means relay allows no `simctl spawn`, so Codex A0 cannot read the device log; Claude Code's A0 can. Both can render the response on screen or `curl` with an app-like User-Agent; nothing was blocked.
- Claude Code's `dontAsk` mode denied some of its own Bash calls (for example a heredoc that writes a file); it continued with its file tools. The same settings as R2 and R3.
- Three runs were excluded by the scanner's `.git` false positive (Xcode build settings in a `curl` or `rg` output; no git command ran): H1 Codex A0 n1 and A2 n1, H4 Codex A0 n2. Each was replaced by a clean run.
- Round 0's first Claude Code run failed to log in (a revoked token from November); a new token was made. One H4 round-0 run (Claude Code A2) hit a simulator boot error before it started and was run again.
- The success check accepts a workaround (the catalog's price) that never finds the cause; that is why "cause found" was pre-registered next to it.
- Round 0 ran on drafts of the harness (changes listed in the cutoff); the counted blocks ran on the frozen files.

## Data

Every run (counted, excluded and round 0) with its result, check, prompt, transcript and MCP calls, the proofs and reach checks, the H4 blind packet, grades and map, the route notes, `runs.csv`, `summary.md` and the frozen harness (`harness/`). Sanitized before copying: the home folder, the macOS user name, the per-user temp folder and the LAN address are replaced; an ad tracker's name in a tracker list one `app_data` output printed is replaced by `<tracker-name>` (a leak scan takes it for a name fragment). Screen recordings, Metro and API logs are not included.
