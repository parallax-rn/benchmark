# R3 Codex A1 simulator route

Codex stays in its `workspace-write` sandbox (`network_access = false`, `approval_policy = "never"`) with `rules/bench.rules` denying `git`. Because the macOS sandbox blocks CoreSimulator XPC and daemon sockets, **A1** uses a Codex `prefix_rule` allowlist targeting only the exact absolute path to the SHA-512-verified `agent-device@0.21.42` binary:

```python
prefix_rule(pattern = ["/path/to/agent-device-0.21.42/node_modules/.bin/agent-device"], decision = "allow")
```

This lets Codex execute the pinned `agent-device 0.21.42` CLI directly on the host without a file relay, while keeping the workspace sandbox enabled for all other commands and blocking bare/global `agent-device` on `PATH`. Each A1 run also receives `agent-device`'s official `v0.21.42` skill (`callstack/agent-device@v0.21.42:skills/agent-device/SKILL.md`) in `CODEX_HOME/skills/agent-device/` and runs a warm start (`agent-device doctor` + `agent-device prepare ios-runner`) against the dedicated simulator (`1B517349-AB15-4B98-B0B9-7E328FB06475`) before starting the Codex turn clock, followed by `agent-device daemon stop` and a clean simulator reboot after each run.

A0 (`axe 2.0.4` + scoped `simctl`) continues to use a per-run filesystem relay (1 command = 1 shell call) because AXe and `simctl` are invoked by name on `PATH`.

Run the model-free preflight with AXe 2.0.4 on PATH:

```sh
node bench/r3-codex/pilot-runner.mjs --verify-agent-device --task G7 --arm A1 \
  --udid 1B517349-AB15-4B98-B0B9-7E328FB06475 \
  --codex-bin /path/to/codex-0.171.0 \
  --agent-device-bin /path/to/agent-device-0.21.42/node_modules/.bin/agent-device
```

The preflight checks `codex execpolicy check` (confirming `git` is forbidden, the pinned binary path is allowed, and bare `agent-device` is not allowed), runs `doctor` + `prepare ios-runner`, exercises direct host `agent-device` commands (`apps`, `open`, `press`, `snapshot`, `swipe`), verifies workspace sandbox blocks direct `xcrun simctl` and binary writes, verifies the original broken fixture with the independent AXe checker, confirms 0 simulator crashes, and reboots cleanly.
