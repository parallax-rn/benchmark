# R4: one task across agents (plan 0056)

The claim is within each agent: with Parallax (A3) against its own means (A0). Agents are never ranked against each other.

- **Agents:** Claude Code and Codex at their latest release, logged in with the maintainer's subscriptions, no API keys (Gemini dropped at step 0: Antigravity is not available in the maintainer's location). Pins, models and list prices are in `cutoff.json` (DRAFT until the counted block; frozen before it).
- **Task H1** (`tasks/H1`): the cart API answers `{ data: { items } }`, the app reads `body.items` and silently shows an empty cart. The truth is only in the real response; the API's source is never in the project (`mock-api.mjs` is sent to `node -` on stdin). The known fix is the R4 overlay (`app/`).
- **Arms** (every agent gets the same prompt bytes and the same skills in an arm: `bench.mjs` `prompt`, `armSkills`):
  - A0, a shell with AXe 2.0.4 and `simctl` (Claude Code directly; Codex through R3's filesystem relay, since its sandbox blocks CoreSimulator).
  - A1, agent-device 0.21.46: the CLI by its pinned path (Codex: an execpolicy `prefix_rule` for that path) and its official skill; warm start `doctor` + `prepare ios-runner` before the clock, the daemon stopped and the simulator rebooted after (R3c).
  - A2, Argent 0.36.0: `argent mcp` and the 19 skills of one `argent init` (stub HOME, init's rules not given); its tool-server warmed with the agent's HOME and one screenshot before the clock; after the turn the harness checks the agent used that server, stops it and any server Argent spawned, and reboots if Argent left anything in the simulator's launchd (R3c).
  - A3, the pinned Parallax package over MCP with its skill, the same archive for both agents.
- **Isolation:** Claude Code with R1's isolation (HOME, a fresh `CLAUDE_CONFIG_DIR`, the user's CLAUDE.md off, `--strict-mcp-config`, git denied); Codex with a fresh `CODEX_HOME`, only the arm's MCP server, git forbidden by an execpolicy rule checked before every run. Codex's sandbox has network access in R4 (the task's API is on localhost and Claude Code's shell reaches it).
- **Matrix** (`cutoff.json` `matrix`): 2 agents x 4 arms x 3 runs = 24 counted runs, one block per agent (`~/Documents/Pet/ParallaxBench/r4/run-block.sh`), arms rotated per n. A counted run refuses if any harness file differs from the hashes frozen in the cutoff.
- **Per run:** the reboot, the reset, the API and Metro, the recording, the agent, the check by R3's AXe checker after a fresh launch, the final sources, `tsc`, the transcript scan, tokens, wall time, the estimate (tokens times the list price; Claude Code's own `total_cost_usd` kept beside it), the subscription's windows as the agent's own stream or session log reports them (`usage`: first and last percent used), a subscription limit (`limitHit`: never counts, replaced after the window resets), the arm's MCP calls (`mcp-calls.jsonl`, from the transcript: Parallax keeps no log of its own calls; Argent's own log is kept in `argent-home/`).

```sh
node bench/r4/run.mjs --plan --agent claude --arm A3                       # no device
node bench/r4/run.mjs --prove --udid <bench udid> --times 3               # known-fix proof, no agent
node bench/r4/run.mjs --run --agent codex --arm A0 --udid <bench udid> --n 1 --round0
node --test bench/r4/r4.test.mjs
```

Every `--prove` and `--run` needs the maintainer's word in the Researcher's terminal.
