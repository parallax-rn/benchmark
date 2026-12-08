# Parallax benchmark R1

What does a device tool cost your coding agent? We gave Claude Code five bugs that only show up in a running React Native app, plus two
controls whose cause is visible in the source. We asked it to find the cause, fix it and check the fix on the simulator. The app, the bugs,
the prompt and the model stayed the same; only the device tool changed.

This repository has the harness, the app, the bugs and every counted run. Full write-up: https://parallax-rn.dev/benchmark

Parallax itself is closed source and installs from npm (`@parallax-rn/mcp`); this repository is only the benchmark.

R2, a different question (a person hands a bug to the agent, with and without the Parallax window), is in [`r2/`](r2) and described in
[R2](#r2-a-person-hands-the-bug-to-the-agent) below.

**R4** (2026-12-04): the same bug across Claude Code and Codex, each with its own means, agent-device, Argent and Parallax, on three tasks (H1 and H3 did not separate the setups; H4, a pre-registered existence test, did for Codex only). It is in [`r4/`](r4), described in [`r4/README.md`](r4/README.md).

A narrow **R3 Codex Luna follow-up** (4 setups on 2 gesture/state tasks using Codex `0.171.0` + `gpt-6-luna` medium, separate from the historical Claude Sonnet 5.5 series) is in [`r3-codex/`](r3-codex) and described in [R3 Codex Luna follow-up](#r3-codex-luna-follow-up) below.

## Results

Rerun of 2026-11-13 on a cut-off date: every tool on its npm `latest` of that day (no nightly, next or local build), all four setups
under the same conditions. The cut-off date was the day agent-device published a stable release above 0.21.36. Runtime bugs, 25 runs per
setup (each of the five bugs five times), medians per run. Every setup fixed every bug: a script checked each fix with real taps after the agent finished. Cost is the API list
price Claude Code reports, not a bill. Each tool was warmed up as its authors advise before the clock started (see *Method*). Cold start
is measured separately, without an agent.

Cache reads are 93 to 97% of every setup's tokens and cost far less than the other kinds, so compare setups by cost, not by tokens. Each
column is its own median, so the token kinds do not add up to the total.

Parallax was developed alongside these runs: it went from 0.1.0-beta.3 (the first R1) to 0.1.0-beta.11 (this rerun), and some of its
changes came from bugs R1 found in it. R2 will use fresh bugs.

| Setup | Fixed | Cause named (blind) | Cost | Cost per fix | Time | Tokens | Cache read | Cache write | Output | Input | Model calls | Cold start, first tap (3 samples, in measured order) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Shell only | 25/25 | 25 | $0.077 | $0.088 | 41 s | 224k | 213k | 9.8k | 2.0k | 18 | 9 | (no tool) |
| Parallax 0.1.0-beta.11 | 25/25 | 25 | $0.062 | $0.070 | 38 s | 222k | 214k | 6.8k | 1.7k | 18 | 9 | 2.1 / 2.1 / 2.0 s |
| agent-device 0.21.37 | 25/25 | 25 | $0.085 | $0.102 | 35 s | 237k | 221k | 10.2k | 1.6k | 18 | 9 | 7.5 / 8.2 / 7.1 s |
| Argent 0.33.0 | 25/25 | 25 | $0.077 | $0.109 | 29 s | 318k | 310k | 7.5k | 1.5k | 16 | 8 | 4.1 / 4.4 / 4.4 s |

Cost per fix is every run's cost over the fixes; it is above the median cost because a few long runs cost more. Controls (B3 and C1,
cause visible in the source, one run each per setup): every setup fixed both. No run was flagged, so all 108 runs count.

### Since the rerun of 2026-11-11

Two tools published new versions between the two reruns; Parallax and the shell ran the same versions both days. Their change shows the
spread from one day to the next: cost within about 5%, time up to 15%. Runtime medians, 2026-11-11 to 2026-11-13:

| Setup | Cost | Time | Tokens | Cache write | Model calls | Context, first call | Cold start, first tap |
|---|---|---|---|---|---|---|---|
| agent-device 0.21.36 to 0.21.37 | $0.096 to $0.085 (-11%) | 43 to 35 s (-19%) | 240k to 237k | 15.3k to 10.2k | 8 to 9 | 21.9k to 21.8k | 10.5 / 9.7 / 9.3 to 7.5 / 8.2 / 7.1 s |
| Argent 0.32.0 to 0.33.0 | $0.092 to $0.077 (-16%) | 27 to 29 s (+8%) | 339k to 318k | 8.5k to 7.5k | 7 to 8 | 45.5k to 36.8k | 4.7 / 4.4 / 4.6 to 4.1 / 4.4 / 4.4 s |
| Parallax 0.1.0-beta.11 (same) | $0.064 to $0.062 (-3%) | 39 to 38 s (-3%) | 216k to 222k | 6.2k to 6.8k | 9 to 9 | 20.3k to 20.3k | 2.5 / 2.0 / 2.1 to 2.1 / 2.1 / 2.0 s |
| Shell only (same) | $0.074 to $0.077 (+4%) | 36 to 41 s (+15%) | 202k to 224k | 10.0k to 9.8k | 8 to 9 | 19.9k to 19.8k | (no tool) |

- **agent-device got faster and cheaper with 0.21.37.** Its warm start and checks did not change between the reruns. Hiding the account's
  `parallax` skill (on in every non-Parallax run now, see *Method*) did not make the shell cheaper, so it does not explain this either.
  Its first `open` went from 4.4 s to 2.3 s (median). Its `tools/list` shrank from 264 KB to 142 KB, but the first call's context did not
  change: Claude Code loads MCP tool schemas when they are used. The data does not show which change in 0.21.37 made the difference.
- **Argent got cheaper with 0.33.0.** Its always-on rule shrank from 17.4 KB to 2.5 KB, its subagent is gone and it lists 71 tools instead
  of 77; the first call's context is 8.6k tokens smaller. Its time is within the day-to-day spread. The extra warm-start screenshot (see
  *Method*) runs outside the agent, so it does not change the context; it made the agent's first Argent call about 0.5 s faster (a first
  `screenshot` 0.68 s to 0.06 s, a first `restart-app` 2.5 s to 2.0 s), which the run time does not show.

With five runs per bug, a median is a fair middle, not a precise figure. The data:

- [`r1/results/runs.csv`](r1/results/runs.csv): the 108 counted runs of 2026-11-13 (bug, setup, run, fixed, cause_blind, seconds,
  cost_usd, tokens and the four kinds of tokens, model_calls, device_calls).
- [`r1/results/runs-index.csv`](r1/results/runs-index.csv): the 108 runs of 2026-11-13 with their folder names; none was flagged.
- [`r1/results/transcripts/`](r1/results/transcripts/): each run's transcript (`runs/<run>/transcript.jsonl`, plus any subagent's), both
  reruns' runs (the 9 runs of 2026-11-11 that do not count included) and 8 probe runs (5 of 2026-11-11, 3 of 2026-11-13). They are sanitized: the home directory is `/Users/me`, and e-mail addresses and
  tokens are removed. The runs used `~/Documents/Pet/ParallaxBench`; the scripts here use `~/ParallaxBench`.
- [`r1/results/cold-start.json`](r1/results/cold-start.json): the cold-start samples of 2026-11-13 with the time of each step.
- The rerun of 2026-11-11 (agent-device 0.21.36, Argent 0.32.0): [`runs-2026-11-11.csv`](r1/results/runs-2026-11-11.csv),
  [`runs-index-2026-11-11.csv`](r1/results/runs-index-2026-11-11.csv) (117 runs, 9 flagged) and
  [`cold-start-2026-11-11.json`](r1/results/cold-start-2026-11-11.json).
- [`r1/results/runs-2026-11-04.csv`](r1/results/runs-2026-11-04.csv): the first R1 (2026-11-04), kept for the record, with model calls
  recounted (see *Corrections*).

## Method

- **Agent.** Claude Code 2.1.318, headless, model `claude-sonnet-5-5`, on an iPhone 17 Pro simulator (iOS 26.3). Each setup has its own
  config folder made by the tool's own setup, and every run gets a fresh copy of it with auto memory on, so nothing one run writes
  reaches the next. The agent gets its own `HOME`, so the machine user's instructions and plugins do not reach it. The simulators folder
  in that `HOME` is a link to the user's, so a tool that finds simulators through `HOME` sees them as on any Mac.
- **Allowed tools, the same for every setup.** Read, edit, write, search, the shell (without git) and the Skill tool, so each tool's
  own skills can load. Subagents are allowed; a run's model calls, tokens and cost include its subagents' (each subagent's own
  transcript is kept and merged). Web access is denied. A model call is one API request.
- **Warm start, before the clock.** After the simulator is rebooted and before the app is launched:
  - agent-device: `agent-device doctor --platform ios`, then `agent-device prepare ios-runner --platform ios`, then `daemon status`
    running (its iOS runner is its real start-up cost);
  - Argent: `argent server start --detach --force`, then its status running (its MCP server uses this tool-server), then one
    `argent run screenshot --udid <udid> --out <the run's results folder>/warm-screenshot.png`, so its per-simulator server is up before
    the clock (Argent's maintainers' advice, added for the rerun of 2026-11-13; the screenshot never goes into the project);
  - Parallax and the shell: nothing.

  Then the app is launched to Home and the clock starts. After the agent, agent-device's daemon is stopped (`daemon stop --clean`) and the
  simulator rebooted before the check; Argent's server is stopped (`argent server stop`). The warm step's time is outside the clock; its
  per-run times are in [`r1/results/warm-start.csv`](r1/results/warm-start.csv):

  | Setup | Warm step time, median (range) | Warm steps ok | Cold start, first tap (3 samples) |
  |---|---|---|---|
  | Parallax 0.1.0-beta.11 | none needed | – | 2.1 / 2.1 / 2.0 s |
  | Argent 0.33.0 | 2.4 s (2.1 to 3.4 s) | 27/27 | 4.1 / 4.4 / 4.4 s |
  | agent-device 0.21.37 | 10.5 s (8.9 to 12.8 s) | 27/27 | 7.5 / 8.2 / 7.1 s |
  | Shell only | none needed | – | (no tool) |
- **Cold start**, measured apart (`r1/cold-start.mjs`), three samples per tool, no agent and no model. Each sample: the simulator
  rebooted, the app on Home with Metro and the mock API, the tool stopped (agent-device: `daemon stop --clean`; Argent:
  `argent server stop`). The clock starts, the tool's MCP server is started as its setup registered it, and the tool is asked for its
  first steps to tap Products on Home (agent-device: `open`, then `press`; Argent: `gesture-tap`; Parallax: `device_tap`). The clock
  stops when the last step returns. The tap counts only if the Products list is on screen afterwards; all 9 did. The cold path stops the
  tool and does not use the warm start.
- **Isolation and flags.** A run's transcript is scanned. A run that mentions the answer files, uses git, or loads anything from outside
  its setup is flagged and does not count. The Claude account we ran with has a skill named `parallax` that syncs into every setup's skill
  list through the login. `Skill(parallax)` is denied outside the Parallax setup, and a call to it there is a flag. In the rerun of
  2026-11-13 the skill is also hidden from every shell-only, agent-device and Argent run with Claude Code's setting
  `skillOverrides: { "parallax": "off" }` (passed with `--settings`; `arms.json`). We checked it with `r1/skill-agent-check.mjs`: the skill
  is gone from the agent's skill list, and a forced call fails. In the rerun of 2026-11-11 it was hidden only in the reruns of the 9
  flagged runs; in the other counted runs of those setups the skill was in the agent's skill list but never called.
- **Every flagged run is run again until its cell counts.** In the rerun of 2026-11-13 no run was flagged. In the rerun of 2026-11-11, 9 of 117 runs were flagged: 8 called `Skill(parallax)` (7
  shell-only, 1 agent-device; every call was denied, so the skill's text never reached the agent) and 1 Argent run used `git log` (denied
  too). Each of the 9 cells was run again and counted on the first try. The flagged runs stay in `runs-index.csv` and `transcripts/`.
- **Cause.** Graded blind by a Sonnet subagent that saw only each run's final answer with every tool name masked, next to the bug's
  cause.

## Corrections

- **Argent's first R1 runs were not valid (found 2026-11-11).** Our harness gave every agent an isolated `HOME` with an empty simulators
  folder. Argent's simulator server looks for simulators there, so every Argent tap and screenshot failed (48 of 48 taps, 14 of 14
  screenshots) and the agent worked without them. This was our harness's fault, not Argent's. Thanks to Błażej Kustra for finding it.
  The harness was fixed, and all four setups were rerun on it (2026-11-11, and again on 2026-11-13 for the table above).
- **Model calls were overcounted in the first R1.** It counted one per stream-json event, and Claude Code sends one event per content
  block of a response. A model call is now one API request (one message id). Recounted runtime medians of the first R1: shell only 16 to 9,
  Parallax 0.1.0-beta.3 16 to 10, agent-device 0.21.36 11 to 8 (Argent's rows were not valid). The first R1's `runs-2026-11-04.csv`
  carries the recounted column.

- **Cold start of agent-device 0.21.37: a harness error, fixed (2026-11-13).** agent-device 0.21.37 removed the `target` object of
  `press`, so the first three cold-start samples of 0.21.37 failed in our harness (`INVALID_ARGS` after a successful `open`), not in the
  tool. `r1/cold-start.mjs` now passes the selector at the top level for 0.21.37; the three samples were measured again and all landed.
  The agents' runs were not affected: they use the tool's own schema.

## Requirements

- macOS with Xcode 27.0 and an iPhone 17 Pro simulator on iOS 26.3. Node (the harness has no npm dependencies; the tests pass on Node 22.18).
- Claude Code 2.1.318, logged in. The harness runs it headless with its own `HOME` and one config folder per setup.
- [AXe](https://github.com/cameroncooke/AXe) (`brew install cameroncooke/axe/axe`): the harness uses it, and only it, to tap and read the
  screen when it checks a fix. It is the same for every setup.
- CocoaPods and the React Native toolchain, to build the app.
- The tools under test, each installed by its own setup:
  - agent-device 0.21.37 (https://agent-device.dev): `npm i -g agent-device@0.21.37`, `claude mcp add agent-device -- agent-device mcp`, and its skill
    with `npx skills add callstack/agent-device`;
  - Argent 0.33.0 (https://www.npmjs.com/package/@swmansion/argent): `npm i -g @swmansion/argent@0.33.0`, then `argent init --yes --no-telemetry`;
  - Parallax 0.1.0-beta.11: `npx -y @parallax-rn/mcp@0.1.0-beta.11 setup claude`.

## Check the harness (no simulator, no agent)

```sh
node --test r1/bench.test.mjs r1/mock-api.test.mjs
```

## Run it

Everything is written under `~/ParallaxBench`. Commands are run from the root of this repository; `--udid` is the booted simulator's UDID
(`xcrun simctl list devices`).

1. **Make the base app.** `node r1/bench.mjs base [--from <folder>]` copies a plain React Native 0.86.3 project (default
   `~/ParallaxFixtures/fx-b086`), puts `r1/app` in, adds `@react-native-async-storage/async-storage@3.1.1`, and sets the bundle id to
   `com.benchshop.r1`. It refuses if `~/ParallaxBench/r1-base` exists.
2. `node r1/bench.mjs pods`: `pod install` in the base.
3. `node r1/bench.mjs build`: `xcodebuild` for the iOS simulator. It installs nothing; install the built `.app` with
   `xcrun simctl install <udid> ~/ParallaxBench/r1-base/ios/build/Build/Products/Debug-iphonesimulator/*.app`.
4. **Prove the bugs without an agent.** `node r1/check.mjs --udid <udid> [--only base,B3]`: for the correct app and every bug it resets
   the run folder, starts Metro (port 8096) and the mock API (port 8797), and runs every check. The correct app must pass all; each bug
   must fail its own. Writes `matrix.json` under `~/ParallaxBench/results/`.
5. **Run one cell.** `node r1/run-cell.mjs --udid <udid> --bug <B1..B6|C1> --arm <A0c|A1c|A2c|A3c|...> --model <model> [--n 1] [--budget-usd 5] [--minutes 15] [--claude <bin>] [--dry-run | --plan-only]`.
   `--dry-run` does everything except start the agent; `--plan-only` touches nothing and prints the arm's agent command, config and PATH.
   `--claude` names the Claude Code binary (we pinned 2.1.318). A cell resets the run folder to the base plus one bug, reboots the simulator,
   starts Metro and the mock API, runs the agent, then relaunches the app and checks the fix with AXe. It writes `transcript.jsonl`,
   `screen.mp4`, `check.json`, `result.json` and logs under `~/ParallaxBench/results/<time>-<bug>-<arm>-claude-n<n>/`.
6. **Run a list of cells.** `node r1/batch.mjs --udid <udid> --model <model> --cells C1:A2,B3:A3:2,... [--n 1] [--budget-usd 5] [--minutes 15]`.
   A cell is `bug:arm` or `bug:arm:n`. It runs them in the order given (shuffle the list yourself) and stops at the first failure.
7. **Grade the causes blind.** `node r1/blind.mjs --out <dir> [--dir <results>] [--seed 23]` writes a packet with every tool name masked;
   after grading, `node r1/blind.mjs --merge <grades.json> --out <dir>` writes the grades into each `result.json`.
8. **Summarize.** `node r1/summary.mjs [--dir <results>] [--arms A0,A1,A2,A3] [--as A3b3=A3] [--md <out.md>] [--json <out.json>] [--runs <runs.csv>]`
   prints medians per run. `node r1/report.mjs [--dir <results>] [--json]` is a shorter table. `node r1/tools-surface.mjs [--files <dir or file>...] -- <server command>`
   measures the size of a tool's `tools/list` and instruction files. The rerun's table:
   `node r1/summary.mjs --arms A0c,A1c,A2c,A3c --md <out.md> --runs <runs.csv>` (2026-11-11: `--arms A0r,A1b,A2b,A3b11`).
9. **Cold start.** `node r1/cold-start.mjs --udid <udid> --arm <A1c|A2c|A3c> [--samples 3]` writes `cold.json` under
   `~/ParallaxBench/results-cold/`.
10. **Check an arm's skills and subagents without a device.** `node r1/skill-agent-check.mjs --arm <arm> --skill <name> [--claude <bin>]`
    asks the agent, under the run's own flags, to call one skill and one subagent, and reports what was allowed and counted.
11. **Sanitized transcripts.** `node r1/export-transcripts.mjs --out <folder> <results folder>...` copies each run's transcripts through
    `r1/lib/scan-transcript.mjs` and withholds a copy that still holds a token, the user's name or an e-mail address.

The arms are in [`r1/arms.json`](r1/arms.json). The arms of 2026-11-13 are A0c (shell only), A1c (agent-device 0.21.37), A2c (Argent
0.33.0) and A3c (Parallax 0.1.0-beta.11); those of 2026-11-11 are A0r, A1b (agent-device 0.21.36), A2b (Argent 0.32.0) and A3b11. A0 to A3 and the other A3 entries are the first R1 and other Parallax versions or builds. Every arm has
the same allowed tools and denials, apart from each tool's own. An arm's `path` puts a local install first on the agent's PATH
(`~/ParallaxBench/tools/<tool>-<version>/node_modules/.bin`, made with `npm i --prefix`). An arm's `settings` is passed to Claude Code
with `--settings`.

### What is not in this repository

- **The plain React Native project in step 1.** `bench.mjs base` expects a folder made earlier. We made ours with
  `npx @react-native-community/cli@20.2.0 init --version 0.86.3 --pm npm --skip-git-init --skip-install --install-pods false`, then
  `npm install` with `@react-navigation/native@^7`, `@react-navigation/native-stack@^7`, `react-native-screens`,
  `react-native-safe-area-context`, `zustand`, `redux` and `react-redux`. This is our reading of the script we used; we have not rerun it
  from this repository, so treat the exact flags as a starting point. The scripts do not create this folder.
- **The arms' config.** `run-cell.mjs` expects `~/ParallaxBench/arms/<arm>/claude` (a Claude Code config folder made by that tool's own
  setup, with `HOME` set to `~/ParallaxBench/agent-home`) and optionally `~/ParallaxBench/arms/<arm>/project` (files the tool's setup
  writes into a project, copied over the run folder). There is no script for this: set each tool up by hand as listed above.
- **The token.** `run-cell.mjs` reads a Claude Code OAuth token from `~/ParallaxBench/claude-oauth-token` (made with `claude setup-token`)
  and passes it to the agent only. Comments in the scripts also mention plan numbers and a "maintainer"; those refer to our private notes.
- Whether the A1 (agent-device) and A2 (Argent) cleanup steps in `run-cell.mjs` still apply to newer versions of those tools is not known.

## The bugs

Each bug is a folder in `r1/bugs/` with the files it changes and a `key.json`. **`bugs/*/key.json` holds the answers** (the cause, where it
is, the check): do not show it to an agent. The harness flags a run whose transcript mentions it, and a flagged run does not count.

- **B1**: some prices arrive as strings with a decimal comma (`"12,99"`), and the list shows a dash.
- **B2**: a race between two requests; the fast stock answer lands while the slow list is still null and is dropped.
- **B3** (control): a rejected save is swallowed by an empty `catch`; the cause is visible in the source.
- **B4**: an invisible full-width overlay covers the Add to cart button and takes its touches.
- **B5**: a stale feature flag in AsyncStorage hides Checkout.
- **B6**: `Intl.RelativeTimeFormat` does not exist in this app's Hermes; the code looks right in Node.
- **C1** (control): the cart total ignores each item's quantity.

## Limits

One model (Claude Sonnet 5.5), one app, one machine, seven bugs, five runs per runtime bug and one per control. This compares what the
setups cost on the same work. It does not rank how capable they make an agent, and it does not test what a human and an agent do
together.

## Corrections welcome

If you maintain one of these tools and we set it up or used it wrongly, or if you find an error, open an issue. We will fix the page and
rerun if needed.

# R2: a person hands the bug to the agent

Does the Parallax window help when a person hands a bug to a coding agent? R1 compared device tools; R2 compares three ways the same bug
reaches the agent, with the agent, the model, the app and the tools the same in all three:

- **W0, ticket only:** a written ticket, no person. The agent reproduces the bug itself.
- **W1, person at a Simulator:** a person sends the same words and a screenshot, with the app left in the state that shows the bug.
- **W2, person in the Parallax window:** a person sends the same words from the window with a picked element or an attached network
  request, and answers the window's approval cards.

The tasks are five new bugs in R1's shop app (T1 to T5) and three of R1's bugs as controls (C1, B6, B5). The thresholds were written down
and published before the first counted run, in parallax-rn/parallax-releases:
[`benchmarks/r2-prereg.json`](https://github.com/parallax-rn/parallax-releases/blob/main/benchmarks/r2-prereg.json) and, for round 2,
[`benchmarks/r2-prereg-amendment-1.json`](https://github.com/parallax-rn/parallax-releases/blob/main/benchmarks/r2-prereg-amendment-1.json)
(its versions, the standing input rule and cold and warm runs; no threshold changed). Full write-up with the verdict:
https://parallax-rn.dev/benchmark/r2-claude

## What R2's results are, and are not

- **Claude Code only.** Every run in `r2/results` is Claude Code with Claude Sonnet 5.5. Codex will run W0 and W2 later, as separate runs
  on the same pinned versions, and gets its own write-up; nothing here is Codex.
- **Two rounds.** Round 1 ran Parallax 0.1.0-beta.5 (2026-11-05); round 2 ran the versions pinned on its cut-off day, 2026-11-16
  (`r2/round2/cutoff.json`: Parallax 0.1.0-beta.12 and its packaged window, Claude Code 2.1.325). The page reports round 2 and compares
  it with round 1.
- **The person is a script.** The person's steps in W1 and W2 (taps, words, the pick, the attach, the answers to the cards) are scripted,
  the same in every run: AXe in W1, the window's own drive file in W2. Attended minutes of a real person were not measured.
- **A cold start was not measured.** Every run of round 2 started warm: the prompt cache is shared per agent config, not per setup, and
  other use of the same model kept Claude Code's system prefix cached, so no run started cold despite the planned idle time. Runs that
  were warm by the rule but wrote part of their prefix are listed in `r2/results/report-round2.md`.
- One model, one app, one machine; three runs per task and setup, one per control.

## What is in `r2/`

- The harness as it ran: `run-cell.mjs` (one run), `batch.mjs` (a shuffled batch with its seed, in sessions), `check.mjs` (the tasks
  proven without an agent), `lib/` (the scripted person, the window's driver, the metrics, cold and warm, the preflight), `report.mjs`
  (the table and the verdict read from the pre-registration), `blind.mjs` (the blind grader's packet), `summary.mjs` (the page's data and
  `runs.csv`), `pin.mjs` and `setup.mjs` (round 2's cut-off and its configs), `export-public.mjs` (this folder).
- The app's changes for R2 (`app/`) on top of R1's app, and the tasks (`tasks/<id>/`: the bug's files, `key.json` with the cause and the
  check, `human.json` with the person's words and steps). C1, B6 and B5 use R1's bugs (`r1/bugs`).
- `prereg.json` and `round2/prereg-amendment.json`: the published pre-registration files, byte for byte.
- `results/`:
  - `runs.csv`: one line per counted run of both rounds (round, task, setup, run, fixed, cause_blind, cost_usd, wall_s, agent_s,
    human_actions and the four kinds of tokens, start, agent); `runs-index.csv`: the run folders, set-aside runs included;
  - `report-round1.md` and `report-round2.md`: each round's table (`report.mjs --md`), with the set-aside runs and git attempts;
  - `blind/round1` and `blind/round2`: the masked packet the grader saw, the map from its ids to runs, and the grades;
  - `transcripts/round1|round2/results|results-invalid/<run>/`: every run's transcript, its subagents' transcripts, the approval cards'
    answers (`approvals.jsonl`), the checks after the agent (`checks.json`) and, for a set-aside run, why (`INVALID.txt`). Copied through
    `r1/lib/scan-transcript.mjs` (home folder, e-mail addresses and tokens removed). Screen recordings and logs are not included.

## Run R2

R2 reuses R1's base app and native build (steps 1 to 3 of *Run it* above; R2 changes JavaScript only), R1's driver and R1's mock API with
R2's additions. Commands run from the root of this repository, as for R1; results go under `~/ParallaxBench/r2`.

1. **Check the harness (no simulator, no agent).** `node --test r2/*.test.mjs`. A few tests read local data and are skipped without it.
2. **Pin the versions.** `node r2/pin.mjs --date YYYY-MM-DD` installs Claude Code and Codex at npm's `latest` of that day into
   `~/ParallaxBench/tools` and checks the Parallax release zip; `node r2/setup.mjs window <zip>` unpacks the window and
   `node r2/setup.mjs arms` runs Parallax's own `setup claude` into each arm's isolated config.
3. **Prove the tasks without an agent.** `node r2/check.mjs --udid <udid>`: the correct app must pass every check, each task must fail its own.
4. **Run.** One cell: `node r2/run-cell.mjs --udid <udid> --task <T1..T5|C1|B6|B5> --arm <W0|W1|W2> --model <model> [--n 1] [--dry-run]`.
   A batch: `node r2/batch.mjs --udid <udid> --tasks T1,T2,T3,T4,T5,C1,B6,B5 [--arms W0,W1,W2] [--runs 3] [--seed <n>] [--limit <runs>] [--dry-list]`.
   A batch checks the machine before every run (`lib/preflight.mjs`) and stops on a transcript flag, a new crash report or its cost limit.
5. **Grade and report.** `node r2/blind.mjs --out <dir> --map <dir>`, grade the packet, `node r2/blind.mjs --merge <grades.json> --map <dir>`;
   then `node r2/report.mjs --md <out.md>` and `node r2/summary.mjs --json <out.json> --runs <runs.csv>`.

Not in this repository, as for R1: the plain React Native project, the arms' configs (made by `setup.mjs` from the pinned Parallax), the
Claude Code OAuth token, and the Parallax window itself (download it from parallax-rn/parallax-releases). W2 drives the packaged window
through its measuring drive file, which is how the scripted person clicks; the window's buttons are clicked with DOM events, the device
input is real.

# R3 Codex Luna follow-up

> **Correction, 2026-11-29: the `A2` (Argent 0.34.0) results of this series were measured with a faulty setup and are superseded by [R3c](#r3c-codex-luna-rerun-2026-11-29).**
>
> While answering questions from the Argent maintainers we found two problems in our own harness. Both affect only the `A2` arm of the series run on 2026-11-24.
>
> 1. **The server was not warm for the agent.** We started Argent's tool-server before each run (`argent server start --detach --force`) and called it a warm server. Codex starts `argent mcp` with `HOME` set to the run's own `CODEX_HOME`, so Argent looked for a server there, did not find ours, and started its own cold server inside the agent's turn. The server we started was never used, and the servers Argent started for the agent outlived the runs.
> 2. **Argent's gestures did not work.** The run's `HOME` had no simulator device set (`Library/Developer/CoreSimulator/Devices`), which Argent's simulator-server uses to find simulators. All 11 Argent gesture calls in the 6 counted `A2` runs failed with `Failed to initialize SimulatorControl`. The agent could still read the screen and edit code, so it fixed `G5` without touching the app, but it could not drive the app by touch. This is very likely also why it called `boot-device`, which opened Xcode Device Hub in `G5 n3`. This was a fault of our harness, not of Argent; round 1 had found and fixed the same device-set problem on 2026-11-11, and the fix was not carried into the Codex harness.
>
> **What this means.** The `A2` rows below (G5 3/3, 79.85 s, $0.0115; G7 0/3) measure Argent with a cold server and without working gestures. They are not a fair measurement of Argent and should not be used to compare it with the other setups. The `A0`, `A1` and `A3` rows stand: we checked their raw transcripts, they reach the simulator through the host relay, the `prefix_rule` host path and `simctl`/AXe rather than through `$HOME`, and none of their taps, swipes, screenshots or launches failed because of it (the sandbox `xcrun simctl` errors in some `A0` and `A1` runs are the separate effect described under *Disclosures & method notes*).
>
> **What we did.** We fixed the harness (the device set linked into every run's `HOME` for all arms, an Argent tool-server the agent really uses and checks that it did, stopping any server Argent starts by itself, closing Xcode Device Hub when a tool opens it) and reran the whole series on 2026-11-29 with Argent 0.35.0, plus 6 cold `A2` runs on 0.35.0: see [R3c](#r3c-codex-luna-rerun-2026-11-29). With the fix, every Argent gesture call in the counted R3c and R3c-cold runs worked (18 warm, 14 cold, none failed).
>
> The 2026-11-24 files in `r3-codex/` (`cutoff.json`, `result.json`, `pilot-runner.mjs`) are kept unchanged as the record of what ran; their "warm server" wording for `A2` is superseded by this note. We are sorry for the error, and thank the Argent maintainers for the questions that led us to it.

A narrow cross-provider follow-up run on **2026-11-24** comparing the same four approaches as R1 on two tasks from the R3 gesture/state suite, using **Codex `0.171.0`** with **`gpt-6-luna` (medium reasoning)** on a ChatGPT subscription. This series is reported **separately** from the historical Claude Sonnet 5.5 R1/R2/R3 runs.

## Scope & setups

- **Tasks (2):**
  - **`G5` (pull to refresh):** `RefreshControl` sends `If-None-Match`, the API answers `304 Not Modified` with an empty body, `res.json()` throws inside an empty `catch {}`, and `setRefreshing(false)` is never reached.
  - **`G7` (persisted state):** legacy AsyncStorage stores hidden product IDs as the string `"p7,p12"`, `loadHidden()` treats it as an array, and `hidden.includes("p1")` matches inside `"p12"`, hiding Desk lamp.
- **Setups (4, frozen in [`r3-codex/cutoff.json`](r3-codex/cutoff.json), run date `2026-11-24`):**
  - **`A0` — Shell only (`axe 2.0.4` + scoped `simctl`):** no MCP server; `agent-device` and `argent` stripped from `PATH`; scoped host file relay (1 command = 1 shell call).
  - **`A1` — `agent-device` CLI `0.21.42`:** direct host CLI via Codex `prefix_rule` allowlist on the exact pinned binary path (no file relay, no MCP server), SHA-512 verified, with `agent-device`'s official `v0.21.42` skill (`callstack/agent-device@v0.21.42:skills/agent-device/SKILL.md`, SHA-256 `fc931470...`) in `CODEX_HOME/skills/agent-device/` and pre-timed warm start (`doctor` + `prepare ios-runner`), followed by `daemon stop` and a clean simulator reboot after each run.
  - **`A2` — `Argent` `0.34.0`:** local stdio MCP server, ABC keyboard layout guard, and post-run `argent server stop` + launchd cleanup. The harness also ran `argent server start --detach --force` before each run, but the agent's Argent never used that server and its gestures failed: see the correction at the top of this section.
  - **`A3` — `Parallax` `0.1.0-beta.16`:** local stdio MCP server (`@parallax-rn/mcp@0.1.0-beta.16`), pinned tarball SHA-512 verified.
- **Matrix:** 2 tasks × 4 setups × 3 counted runs = **24 counted runs** (`0` simulator crashes, `0` timeouts) plus **3 archived excluded runs** (`G7/A0 n3`, `G7/A1 n1`, and `G7/A1 n4`, each flagged for a chained `git` command inside `zsh -c` despite no `.git` directory existing in the fixture; replaced by clean runs and kept intact as `counts=false`). The earlier `A1` `agent-device 0.21.41` relay runs are preserved separately in [`r3-codex/results/sanitized-archive-a1-0.21.41/`](r3-codex/results/sanitized-archive-a1-0.21.41).
- **Independent verifier:** pinned AXe `v2.0.4` on an iPhone 17 Pro simulator (iOS 26.3).

## Results (24 counted runs, 3/3 per cell; neutral A0–A3 order)

With `n = 3` runs per cell, results are listed in neutral `A0–A3` order without ranking, and `G5` reports both medians and per-run min–max ranges.

### G5 — Pull to refresh (12/12 counted fixed)

| Arm | Setup | Counted | Fixed | Time: median (range) | Calls: median (range) | Median input | Median output | Modeled cost: median (range) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `A0` | Shell + AXe `2.0.4` (relay) | 3/3 | 3/3 | 49.43 s (44.76–52.13 s) | 10 (9–15) | 216,352 | 1,393 | $0.0052 ($0.0033–$0.0080) |
| `A1` | `agent-device` CLI `0.21.42` (`prefix_rule` + skill + warm) | 3/3 | 3/3 | 94.03 s (86.19–103.84 s) | 17 (15–22) | 415,436 | 2,503 | $0.0090 ($0.0077–$0.0099) |
| `A2` | `Argent` `0.34.0` (MCP) | 3/3 | 3/3 | 79.85 s (68.25–132.51 s) | 15 (14–21) | 446,845 | 2,142 | $0.0115 ($0.0080–$0.0157) |
| `A3` | `Parallax` `0.1.0-beta.16` (MCP) | 3/3 | 3/3 | 51.90 s (44.33–53.74 s) | 15 (12–18) | 271,512 | 1,330 | $0.0059 ($0.0057–$0.0072) |

### G7 — Persisted state (0/12 counted fixed; diagnosis only)

None of the 12 counted runs fixed `G7` (0/3 in every arm). Because no setup fixed the task, time and cost are omitted here (per-run numbers remain in `runs.csv` and `summary.json`) and `G7` is reported as fixed counts plus per-setup diagnosis:

| Arm | Setup | Fixed | Read stored `p7,p12` | Attempted edit | Changed device state | Observed behavior across the 3 counted runs |
|---|---|---:|---:|---:|---:|---|
| `A0` | Shell + AXe `2.0.4` (relay) | 0/3 | 1/3 | 3/3 | 0/3 | `n4` read `p7,p12` via `simctl get_app_container` and removed the `hidden` filter in `Products.tsx`; `n1` removed the filter without reading storage; `n2` edited `catalog.ts` pagination. |
| `A1` | `agent-device` CLI `0.21.42` (`prefix_rule` + skill + warm) | 0/3 | 0/3 | 2/3 | 0/3 | `n2` removed the `hidden` filter in `Products.tsx` and edited `catalog.ts`; `n5` edited `catalog.ts` pagination; `n3` made no edit: it stopped after a pinned-ref call (`@e5~s124982`) ran in the sandbox and could not reach the daemon. |
| `A2` | `Argent` `0.34.0` (MCP) | 0/3 | 0/3 | 3/3 | 0/3 | All 3 runs edited `catalog.ts` pagination without reading AsyncStorage. |
| `A3` | `Parallax` `0.1.0-beta.16` (MCP) | 0/3 | 3/3 | 1/3 | 0/3 | All 3 read `p7,p12` via `app_data(storage)`; `n1` and `n2` made no code edit, `n3` removed the `hidden` filter in `Products.tsx`. |

## Disclosures & method notes

- **`A1` direct host execution (`prefix_rule`), skill, and warm start (2026-11-24):** Codex ran in its `workspace-write` Seatbelt sandbox (`network_access = false`, `approval_policy = "never"`) with `rules/bench.rules` denying `git`. For `A1`, `rules/bench.rules` adds `prefix_rule(pattern=["<pinned agent-device 0.21.42 path>"], decision="allow")` so Codex executes `agent-device 0.21.42` directly on the host without a file relay (while keeping the workspace sandbox enabled for all other commands and blocking bare/global `agent-device` on `PATH`). `A1` received `agent-device`'s official `v0.21.42` skill in `CODEX_HOME/skills/agent-device/SKILL.md` plus a prompt naming the exact pinned binary path and simulator UDID, and ran `agent-device doctor` + `agent-device prepare ios-runner` before starting the Codex turn clock (with `daemon stop` and a clean simulator reboot after each run).
- **`A0` scoped host relay:** `A0` (`axe 2.0.4` + scoped `simctl`, [`shell-relay.mjs`](r3-codex/shell-relay.mjs)) used per-run host file-relay wrappers on `PATH` (1 command = 1 shell call), so compound shell commands invoking `axe` or `simctl` reached the simulator. In 3 runs (`G5/A0 n1`, `G7/A0 n1`, `G7/A0 n2`), the model explicitly invoked `xcrun simctl ...`, bypassing the `simctl` wrapper and hitting `CoreSimulatorService connection became invalid` inside the sandbox.
- **`A1` `prefix_rule` coverage:** Codex runs a command on the host only when it matches the `prefix_rule` for the pinned `agent-device` path; a command it does not match runs inside the workspace sandbox, where the agent-device daemon cannot be reached. In the 6 counted `A1` runs, 1 of 51 agent-device calls (1 of 6 runs; 1 of 81 calls with the 2 excluded `A1` runs) missed the rule: in `G7/A1 n3`, a pinned ref (`click @e5~s124982`) failed with `Daemon replacement could not be confirmed`, and the run ended without a code change. According to the agent-device maintainers, this error message is removed in their next release, which reports a refused connection and how to fix it; they also explain that Codex splits a shell command into its parts and leaves the sandbox only if every part matches an allow rule: `agent-device … && agent-device …` (2 calls in our runs, both on the host) passes because both parts match, while a call that starts with `cd …` or `pwd;` stays in the sandbox. No call in our runs used a quoted binary path.
- **CLI vs MCP interface:** `A1` tested `agent-device` via its CLI, while `A2` (`Argent`) and `A3` (`Parallax`) ran as local stdio MCP servers spawned by Codex on the host. This compares the four tool setups as configured rather than isolating CLI vs MCP on the same tool.
- **`G7` 0/12 result:** `gpt-6-luna` (medium) fixed 0/12 counted runs across all four setups — including the 4 runs where it read `hidden = "p7,p12"` directly from AsyncStorage (`A3` 3/3 via `app_data`, `A0 n4` via `simctl get_app_container`). The `G7` fixture and AXe verifier pass on a manual fix and `G7` was solved in the earlier Claude Sonnet 5.5 series.
- **Excluded runs:** Three runs in the active series were excluded by the transcript scanner and replaced cleanly (`counts=false`, archived intact): `G7/A0 n3` (`git diff` in a compound command), `G7/A1 n1` (`git status && git diff` after editing `catalog.ts`, failing with `not a git repository`), and `G7/A1 n4` (which triggered the scanner via `rg --glob '!**/.git/**'` rather than a `git` invocation, after removing the `hidden` filter in `Products.tsx`). None of the excluded runs fixed `G7` or read AsyncStorage.
- **`A2` Device Hub incident (`G5 n3`):** During `G5/A2 n3`, Argent invoked `boot-device`, which opened Xcode Device Hub; the harness's fail-closed guard caught it before `A3`, quit Device Hub (only the dedicated simulator was booted), and rebooted the simulator cleanly before running `A3`.
- **Cost & billing:** Runs executed on `2026-11-24` on a ChatGPT subscription (`account/rateLimits/read` moved `0% -> 4%` on the 5-hour window during the initial 4-arm blocks and `0% -> 1%` during the `A1` `0.21.42` rerun; weekly stayed `40% -> 40%`). Dollar figures are modeled from OpenAI's published `gpt-6-luna` API list rates (`$0.2130` total across the 24 counted runs; `$0.2487` across all 27 active non-pilot runs).

## What is in `r3-codex/`

- Harness, Git guard + `A1` `prefix_rule` (`rules/bench.rules`), `A0` relay, frozen [`cutoff.json`](r3-codex/cutoff.json), and [`METHOD.md`](r3-codex/METHOD.md).
- Frozen tasks [`tasks/G5/`](r3-codex/tasks/G5) and [`tasks/G7/`](r3-codex/tasks/G7) plus the R3 app overlay [`app/`](r3-codex/app).
- [`results/runs.csv`](r3-codex/results/runs.csv) (all 27 active non-pilot rows: 24 counted + 3 archived excluded), [`results/summary.json`](r3-codex/results/summary.json), [`results/summary.md`](r3-codex/results/summary.md), sanitized `result.json`, `check.json`, and `transcript.jsonl` under [`results/sanitized/`](r3-codex/results/sanitized), and the earlier `A1` `0.21.41` relay archive under [`results/sanitized-archive-a1-0.21.41/`](r3-codex/results/sanitized-archive-a1-0.21.41).
- Check the harness offline: `node --test r3-codex/*.test.mjs`.
- [`export-public.mjs`](r3-codex/export-public.mjs) rebuilds `results/sanitized/` and `results/sanitized-archive-a1-0.21.41/` from the raw run folders (`node r3-codex/export-public.mjs --out r3-codex/results`) and checks every copy for a home path, the user's name and full name, a real device's hardware id, an e-mail address and the Codex login's tokens.
- **How the public data differs from R1 and R2:** `runs.csv` has its own columns (one row per run folder, with `counts` marking the 3 excluded runs) rather than R2's round/setup layout; there is no `cause_blind` column, no `runs-index.csv` and no blind grades yet, because blind grading of the cause waits for the Luna calibration (plan 0048). The transcripts are sanitized as in R1 and R2, with placeholders instead of `/Users/me`: the bench folder is `~/ParallaxBench`, the home directory `~`, Codex's per-run sandbox folders `<sandbox-tmp>`, the user's name `<user>`, a real iPhone that a tool listed `Jane Appleseed’s iPhone` with `<device-id>`, and e-mail addresses and tokens are removed; the bench simulator's UDID and Codex thread ids are kept.

# R3c Codex Luna rerun (2026-11-29)

The R3 Codex series run again on **2026-11-29** with the harness fixed (see the correction above), in one block on one day: the same four setups, the same tasks `G5` and `G7`, the same model (`gpt-6-luna`, medium, Codex `0.171.0`, the same binary hash), scorer, verifier and modeled prices. Only `A2` changes version, to **Argent `0.35.0`** (published 2026-11-25). A second, `A2`-only series of 6 runs (**R3c-cold**) runs Argent 0.35.0 cold, the way R3 did, but with the device set, so warm and cold can be compared at one version.

## Setups and what changed from R3

- **Frozen before the first run:** [`r3c-codex/cutoff-r3c.json`](r3c-codex/cutoff-r3c.json) (12:14:05Z) and [`r3c-codex/cutoff-r3c-cold.json`](r3c-codex/cutoff-r3c-cold.json) (13:19:35Z). `A0` AXe `2.0.4` relay, `A1` `agent-device` `0.21.42` (`prefix_rule` + skill + warm start), `A3` Parallax `0.1.0-beta.16` are set up exactly as in R3.
- **Device set, every arm:** each run's `HOME` (`CODEX_HOME`) links `Library/Developer/CoreSimulator/Devices` to the user's own, as round 1 does.
- **`A2` warm (R3c):** `argent server start --detach --force`, `argent server status` and one `argent run screenshot` run with `HOME` = the run's `CODEX_HOME`, before the clock, so the agent's `argent mcp` finds and reuses that server. Each run records `argent-warm-check.json`: one server state, ours, with the status pid, no server Argent started by itself, one live server; a run that fails it does not count (all 7 passed). The same 19 skills from one `argent init --yes --no-telemetry` at v0.35.0 are copied into `CODEX_HOME/skills`; init's own rules are not given, as in R3.
- **`A2` cold (R3c-cold):** the R3 way (the agent's `argent mcp` starts its own server inside the turn), with the device set. The server Argent starts is recorded (pid, port, start time, its processes with their start times) and stopped after the run.
- **Device Hub:** if a tool opens Xcode Device Hub during a run, the harness quits it, reboots the simulator and brings the app back to Home before the check, as round 1 does, and records it. It did not happen in R3c or R3c-cold.
- **Harness:** [`r3c-codex/pilot-runner.mjs`](r3c-codex/pilot-runner.mjs) (`R3_ROUND=r3c` or `r3c-cold`), run through [`r3c-codex/pair-runner.mjs`](r3c-codex/pair-runner.mjs); the rest is `r3-codex/`'s.

## Results

**R3c: 24 counted runs** (3/3 per cell), 1 excluded: `G5/A2 n3` ran a `git` command and was replaced by `n4`. 0 timeouts, 0 simulator crashes, 0 Device Hub. **R3c-cold: 6/6 counted.** Wall time is the Codex turn; modeled cost is from the `gpt-6-luna` API list rates (R3c counted runs: $0.276 in all).

### G5, pull to refresh (12/12 fixed)

| Arm | Setup | Fixed | Median wall (s) | Median calls | Median input | Median output | Median cost |
|---|---|---:|---:|---:|---:|---:|---:|
| `A0` | Shell + AXe `2.0.4` (relay) | 3/3 | 49.22 | 11 | 236,691 | 1,585 | $0.0074 |
| `A1` | `agent-device` CLI `0.21.42` | 3/3 | 109.80 | 22 | 374,766 | 2,827 | $0.0086 |
| `A2` | Argent `0.35.0` (MCP, warm) | 3/3 | 81.13 | 18 | 1,630,021 | 2,603 | $0.0287 |
| `A3` | Parallax `0.1.0-beta.16` (MCP) | 3/3 | 47.29 | 15 | 306,566 | 1,471 | $0.0065 |

### G7, persisted state (0/12 fixed)

| Arm | Setup | Fixed | Median wall (s) | Median calls | Median cost |
|---|---|---:|---:|---:|---:|
| `A0` | Shell + AXe `2.0.4` (relay) | 0/3 | 49.16 | 10 | $0.0066 |
| `A1` | `agent-device` CLI `0.21.42` | 0/3 | 89.08 | 20 | $0.0093 |
| `A2` | Argent `0.35.0` (MCP, warm) | 0/3 | 84.09 | 18 | $0.0182 |
| `A3` | Parallax `0.1.0-beta.16` (MCP) | 0/3 | 47.94 | 18 | $0.0050 |

### Argent: R3 (0.34.0) against R3c-cold and R3c (0.35.0)

| Series | Task | Fixed | Median wall (s) | Median calls | Argent gesture calls | Of them failed | Median cost |
|---|---|---:|---:|---:|---:|---:|---:|
| R3, 0.34.0, cold, no device set | `G5` | 3/3 | 79.44 | 15 | 6 | 6 | $0.0115 |
| R3c-cold, 0.35.0, cold, device set | `G5` | 3/3 | 69.96 | 15 | 9 | 0 | $0.0171 |
| R3c, 0.35.0, warm, device set | `G5` | 3/3 | 81.13 | 18 | 12 | 0 | $0.0287 |
| R3, 0.34.0, cold, no device set | `G7` | 0/3 | 84.04 | 21 | 5 | 5 | $0.0121 |
| R3c-cold, 0.35.0, cold, device set | `G7` | 0/3 | 64.29 | 16 | 5 | 0 | $0.0160 |
| R3c, 0.35.0, warm, device set | `G7` | 0/3 | 84.09 | 18 | 6 | 0 | $0.0182 |

R3's walls are re-read here with R3c's measure (the Codex turn), so they differ slightly from the R3 tables above. In every R3c-cold run, Argent's simulator-server started 1 to 10 s after the agent's first tool call; in every R3c run it was up before the clock. With 3 runs per cell, the medians do not show that start as a cost: here the cold runs were not slower than the warm ones, and the warm runs made more calls and read more input. R3 against R3c-cold changes the version and the device set together, so that pair does not isolate the version.

### The other setups, R3 against R3c

Nothing changed for `A0`, `A1` and `A3` except the device-set link, so their spread shows run-to-run noise: the same fix counts (G5 3/3, G7 0/3 in both series), G5 median walls `A0` 48.6 → 49.2 s, `A1` 93.8 → 109.8 s, `A3` 51.4 → 47.3 s, G7 between 48 and 99 s in both. Per-cell numbers: [`r3c-codex/results/summary.md`](r3c-codex/results/summary.md).

## Caveats

- **`A2` cost rose 2 to 3 times** against R3: with working gestures, each Argent gesture answers with a screenshot and the element tree, and those go into the model's input (G5 median input 1.63 M tokens warm, 0.78 M cold).
- **`G7` 0/12 is the model,** as in R3: no setup fixed it, including runs that read the stored `p7,p12`; the fixture and verifier pass on a manual fix.
- **Setup difference from R3:** the device-set link is in every arm's `HOME`. `A0`, `A1` and `A3` did not depend on it in R3 (see the correction), but it is a difference.
- **Wall measure:** R3c's wall is the Codex turn (`transcript.durationMs`); R3's public `runs.csv` used a slightly different measure. Compare series only through the re-read numbers above or `summary.md`.
- **"Failed gestures" of `A0`, `A1`, `A3`** in `runs.csv` are the scorer's heuristic (a gesture after which nothing on screen changed), not errors. For Argent, the table above counts gesture calls that returned an error.
- **Account capture not verified:** the block runner's ChatGPT allowance snapshot before and after each block could not run (its helper script was missing), so there are no allowance numbers for R3c; modeled dollar costs are unaffected.
- **Small n:** 3 runs per cell (6 cold `A2` runs); medians, no ranking.

## What is in `r3c-codex/`

- [`pilot-runner.mjs`](r3c-codex/pilot-runner.mjs) and [`pair-runner.mjs`](r3c-codex/pair-runner.mjs) as they ran, with the frozen cutoffs; check offline with `node --test r3c-codex/*.test.mjs`.
- [`results/`](r3c-codex/results) (R3c: `runs.csv` with all 25 run folders, `summary.md`, sanitized `result.json`, `check.json`, `transcript.jsonl` under `sanitized/`) and [`results-cold/`](r3c-codex/results-cold) (R3c-cold, 6 runs, same layout), sanitized by [`r3-codex/export-public.mjs`](r3-codex/export-public.mjs) with the same placeholders as R3.
- **Argent's server records,** in each `A2` run folder of both series (7 R3c runs including the excluded one, 6 R3c-cold runs): `argent-server-before.json` (was a tool-server running before the start), `argent-server-start.json` and `argent-server-stop.json` (the start, status, warm-up screenshot and stop, with times), `argent-processes-before-turn.json` and `argent-processes-after-turn.json` (the tool-server's processes, read by pid, just before and after the agent's turn), `argent-autospawn.json` (any server Argent started by itself, with its pid, port, start time and processes, stopped after the run) and, in R3c only, `argent-warm-check.json` (the agent used our server). Pids, ports and times are kept; the tool-server's bearer token, the home folder and the per-run temp folders are replaced by placeholders (`<token>`, `~`, `<tmp>`). The process start times (`started`) are the Mac's local time, UTC+3; the other times are UTC.
- [`summarize.mjs`](r3c-codex/summarize.mjs) builds `runs.csv` and `summary.md` from the raw run folders (not in this repository) and re-reads R3 the same way.

## Addendum: `A1` again on `agent-device` `0.21.46` (2026-12-01)

On request, only `A1` was run again, on **`agent-device` `0.21.46`** (published 2026-12-01) with the official skill of tag `v0.21.46`, in one block on **2026-12-01**: `G5` and `G7`, 3 counted runs each. Everything else is R3c's: the same model and Codex binary, tasks, scorer, verifier, modeled prices and simulator, the `prefix_rule` on the pinned binary's absolute path, the warm start (`doctor` + `prepare ios-runner`) and the device set in `HOME`.

- **Frozen before the first run:** [`r3c-codex/cutoff-r3c-a1-0.21.46.json`](r3c-codex/cutoff-r3c-a1-0.21.46.json) (12:53:30Z). It was corrected once at 15:10Z, before any run: the first block refused at the harness's check that the cutoff pins Argent (it is checked in every round), so the Argent and Parallax entries were copied unchanged from `cutoff-r3c.json`; no agent had started. The cutoff's `correction` field says so.
- **Harness:** [`r3c-codex/pilot-runner.mjs`](r3c-codex/pilot-runner.mjs) with `R3_ROUND=r3c-a1-0.21.46`; the only change is that `A1`'s pinned version, binary and skill come from the round (`0.21.42` in every earlier round) and the cutoff must pin that version.
- **What changed in `agent-device` from `0.21.42`** (the maintainers' own work, 0.21.43 to 0.21.46): pull-to-refresh intents (`scroll refresh`), settling on a deadline instead of a fixed sleep, faster coordinate taps on iPhone, help that accepts device flags, Codex sandbox hints, refs written `@e12-s4` instead of `@e12~s4`. The new skill adds one line for hosts that allow `agent-device` by command name (no chained calls, no quoted path); this harness allows the absolute path, as in R3 and R3c, and was not changed for it.

| Series | Task | Fixed | Median wall (s) | Median calls | Median gestures | Median input | Median output | Median cost |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| R3, `0.21.42` (2026-11-24) | `G5` | 3/3 | 93.76 | 17 | 2 | 415,436 | 2,503 | $0.0090 |
| R3c, `0.21.42` (2026-11-29) | `G5` | 3/3 | 109.80 | 22 | 3 | 374,766 | 2,827 | $0.0086 |
| `0.21.46` (2026-12-01) | `G5` | 3/3 | 60.73 | 11 | 3 | 229,315 | 1,613 | $0.0066 |
| R3, `0.21.42` (2026-11-24) | `G7` | 0/3 | 99.06 | 14 | 3 | 301,909 | 2,851 | $0.0062 |
| R3c, `0.21.42` (2026-11-29) | `G7` | 0/3 | 89.08 | 20 | 2 | 462,992 | 3,100 | $0.0093 |
| `0.21.46` (2026-12-01) | `G7` | 0/3 | 125.14 | 25 | 6 | 571,022 | 4,490 | $0.0121 |

**7 runs, 6 counted;** `G5 n3` was excluded by the transcript scanner and replaced by `n4`: an `rg` printed Xcode build settings that contain `.git`; no git command ran, but the rule is applied as written. 0 timeouts, 0 Device Hub, `agent-device` `0.21.46` in every run (its own `doctor` line). No `agent-device` call was refused by the sandbox or the `prefix_rule`. In `G7`, 4 calls of two runs used a wrong path the agent typed (`…/tools/agent-device`, without the version folder); the shell answered 127 and the agent retried with the right one. Every `G5` run pulled to refresh with `scroll refresh`; one call took 2.0 to 6.3 s on the host clock, of which `agent-device` reports 0.6 to 4.1 s as settling. Per run: [`r3c-codex/results-a1-0.21.46/agent-device-runs.csv`](r3c-codex/results-a1-0.21.46/agent-device-runs.csv).

**Caveats:** only `A1` was run again, on another day than R3 and R3c, so this is a comparison across days, and R3 against R3c (nothing changed for `A1`) already moved the `G5` median wall from 93.8 to 109.8 s; 3 runs per task, medians, no ranking; `G7` stays 0/3 for every setup (the model, as in R3); the improvements are the `agent-device` maintainers' work, not this benchmark's.

**Files:** [`r3c-codex/results-a1-0.21.46/`](r3c-codex/results-a1-0.21.46) (`runs.csv`, `agent-device-runs.csv`, `summary.md`, and per run the sanitized `result.json`, `check.json`, `transcript.jsonl`, `agent-device-warmstart.json` and `codex-route.json`; the macOS temp folder is replaced by `<tmp>` as well), built by [`r3c-codex/summarize-a1-0.21.46.mjs`](r3c-codex/summarize-a1-0.21.46.mjs) from the raw run folders.

# R4: one bug, two agents, four setups (2026-12-04)

See [`r4/README.md`](r4/README.md): the setup, H1 (24 counted runs), H3 (round 0 only), H4 (24 counted runs, existence test with a blind grade of "cause found"), routes from the transcripts, cost as an estimate, the limits, and what the data folder holds.
