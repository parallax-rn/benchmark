// Benchmark R4 (plan 0056): one run of one agent (Claude Code or Codex) on one task in one arm (A0 own means, A3 Parallax), scored on the
// bench simulator by R3's AXe checker, or the known-fix proof of a task without an agent. The agent's part is an adapter
// (bench/r4/agents/<agent>.mjs: launch, parse, flags); the rest is the same for every agent: the reset, the API and Metro, the reboot,
// the recording, the check, the scan and the result. Pins come from bench/r4/cutoff.json (paths relative to the bench root).
//   node bench/r4/run.mjs --plan --agent <claude|codex> --arm <A0|A3> [--task H1]
//   node bench/r4/run.mjs --prove --udid <udid> [--task H1] [--times 3]
//   node bench/r4/run.mjs --run --agent <claude|codex> --arm <A0|A3> --udid <udid> [--task H1] [--n 1] [--round0] [--minutes 15]
// --plan touches no simulator, port or folder. --prove and --run need the maintainer's word: they use the bench simulator, Metro 8096
// and the API on 8797. Refuses any simulator but the bench one, another booted simulator, Device Hub, an API key in the environment, a
// busy port, or a pinned tool whose version differs from the cutoff. Writes ~/Documents/Pet/ParallaxBench/r4/results/<time>-<task>-<arm>-<agent>-n<n>/
// (transcript.jsonl, screen.mp4, check.json, result.json, mock-api.log, metro.log, final-src/) and r4/proof/<time>-<task>/.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchToHome } from '../r1/lib/drive.mjs';
import { score } from '../r1/lib/score.mjs';
import { bootedOthers, deviceHubPids, injectedEnv, METRO_PORT, quitDeviceHub, rebootSimulator, recordScreen, simulatorState, startMetro } from '../r1/lib/services.mjs';
import { APPROVED_UDID } from '../r3-codex/agent-device-relay.mjs';
import { startArgentServer, stopAutospawned, warmStartAgentDevice } from '../r3-codex/pilot-runner.mjs';
import { startApi } from '../r3/lib/services.mjs';
import { axeDriver3, checker } from '../r3/lib/steps.mjs';
import * as claude from './agents/claude.mjs';
import * as codex from './agents/codex.mjs';
import { AGENTS, allSeeds, apiSource, armSkills, ARMS, CUTOFF_FILE, keyOf, loadCutoff, prompt, R4_DIR, reset, RESULTS_DIR, ROOT, RUN_DIR } from './bench.mjs';

export const ADAPTERS = { claude, codex };
const METRO_URL = `http://localhost:${METRO_PORT}`;
const FORBIDDEN_ENV = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'];
const UNPINNED = ['agent-device', 'argent', 'argent-simulator-server'];
const AUTH_FAILED = /failed to authenticate|token (revoked|expired)|log ?in again|not logged in/i;
const abs = p => (p.startsWith('/') ? p : join(ROOT, p));

export function parseOptions(argv) {
  const value = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  return {
    mode: ['--plan', '--prove', '--run'].find(m => argv.includes(m))?.slice(2) ?? null,
    agent: value('--agent'), arm: value('--arm'), task: value('--task', 'H1'), udid: value('--udid'), n: Number(value('--n', '1')),
    times: Number(value('--times', '3')), minutes: Number(value('--minutes', '15')), round0: argv.includes('--round0'),
  };
}

export function validate(o) {
  const problems = [];
  if (!o.mode) problems.push('one of --plan, --prove, --run');
  if (o.mode !== 'prove' && !AGENTS.includes(o.agent)) problems.push(`--agent ${AGENTS.join('|')}`);
  if (o.mode !== 'prove' && !ARMS[o.arm]) problems.push(`--arm ${Object.keys(ARMS).join('|')}`);
  if (o.mode !== 'plan' && o.udid !== APPROVED_UDID) problems.push(`--udid must be the bench simulator ${APPROVED_UDID}`);
  if (!Number.isSafeInteger(o.n) || o.n < 1) problems.push('--n a positive whole number');
  return problems;
}

/** The pins of an agent from the cutoff: { version, bin } and its model record { id, effort, perMillionUsd, priceSource }. */
export function pinsOf(cutoff, agent) {
  const pkg = cutoff.packages[agent === 'claude' ? '@anthropic-ai/claude-code' : '@openai/codex'];
  return { pin: { version: pkg.version, bin: abs(pkg.bin) }, model: cutoff.models[agent] };
}

/** The agent's PATH: no folder with an unpinned device tool (nvm's bin holds global argent and agent-device), so node, npm and npx come
 * back through R3's folder of links (tools/node-<version>/bin); the pinned AXe first; in A0 for Claude a `simctl` that is `xcrun simctl`
 * (Codex's A0 gets the relay's `axe` and `simctl`, which go first). */
export function agentPath(rawPath, axeDir, extra = [], nodeBin = join(ROOT, 'tools', `node-${process.version}`, 'bin')) {
  const dirs = String(rawPath ?? '').split(':').filter(d => d && d !== axeDir && d !== nodeBin && !UNPINNED.some(t => existsSync(join(d, t))));
  return [...extra, axeDir, nodeBin, ...dirs].join(':');
}

function simctlShim(outDir) {
  const dir = join(outDir, 'shell-bin');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'simctl'), '#!/bin/sh\nexec /usr/bin/xcrun simctl "$@"\n');
  chmodSync(join(dir, 'simctl'), 0o755);
  return dir;
}

/** The pinned Parallax package unpacked into the run's folder, checked against the cutoff's sha512 and version (the same for both agents). */
export function stageParallax(pkg, outDir) {
  const bytes = readFileSync(abs(pkg.archive));
  const sha512 = createHash('sha512').update(bytes).digest('base64');
  if (`sha512-${sha512}` !== pkg.integrity) throw new Error(`the Parallax archive does not match the cutoff's ${pkg.version}`);
  const hostDir = join(outDir, 'parallax-host');
  mkdirSync(hostDir, { mode: 0o700 });
  if (spawnSync('/usr/bin/tar', ['-xzf', '-', '-C', hostDir], { input: bytes, timeout: 10_000 }).status !== 0) throw new Error('could not unpack the Parallax archive');
  const bin = join(hostDir, 'package', 'bundle', 'parallax-mcp.js');
  const v = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8', timeout: 10_000 }).stdout.trim();
  if (v !== pkg.version) throw new Error(`the staged Parallax reports ${v}, the cutoff pins ${pkg.version}`);
  return { bin, skillDir: join(hostDir, 'package', 'skills', 'parallax'), version: v };
}

const crashCount = () => {
  const dir = join(homedir(), 'Library', 'Logs', 'DiagnosticReports');
  const names = [...(existsSync(dir) ? readdirSync(dir) : []), ...(existsSync(join(dir, 'Retired')) ? readdirSync(join(dir, 'Retired')) : [])];
  return names.filter(f => /backboardd|springboard/i.test(f)).length;
};
const inputFlag = udid => spawnSync('xcrun', ['simctl', 'spawn', udid, 'notifyutil', '-g', 'com.apple.coredevice.dtuhidd.active'], { encoding: 'utf8' }).stdout.trim();
const portBusy = port => Boolean(spawnSync('lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).stdout.trim());

/** What every device mode checks first. Prints the device's name and UDID. */
function preflight(udid) {
  for (const k of FORBIDDEN_ENV) if (process.env[k]) throw new Error(`${k} is set: R4 runs on the maintainer's subscriptions only`);
  const device = simulatorState(udid);
  if (!device) throw new Error(`no simulator ${udid}`);
  console.log(`device: ${device.name} (${udid}), ${device.state}`);
  if (bootedOthers(udid).length) throw new Error(`another simulator is booted (${bootedOthers(udid).join(', ')}): refusing`);
  if (deviceHubPids().length) throw new Error("Xcode's Device Hub is running: close it first");
  for (const p of [METRO_PORT, 8797]) if (portBusy(p)) throw new Error(`port ${p} is busy`);
  return device;
}

function checkVersions(cutoff, agent) {
  const { pin } = pinsOf(cutoff, agent);
  const out = spawnSync(pin.bin, ['--version'], { encoding: 'utf8', env: { ...process.env, DISABLE_AUTOUPDATER: '1' }, timeout: 20_000 }).stdout.trim();
  if (!out.includes(pin.version)) throw new Error(`${agent} reports "${out}", the cutoff pins ${pin.version}`);
  const axe = spawnSync(abs(cutoff.packages.axe.bin), ['--version'], { encoding: 'utf8' }).stdout.trim();
  if (!axe.includes(cutoff.packages.axe.version)) throw new Error(`AXe reports ${axe}, the cutoff pins ${cutoff.packages.axe.version}`);
  return { agent: out, axe };
}

/** The run's pinned tools by arm: paths from the cutoff (Parallax staged into the run's folder). */
export function kitOf(cutoff, arm, outDir = null) {
  const ad = cutoff.packages['agent-device'];
  const ar = cutoff.packages['@swmansion/argent'];
  return {
    agentDevice: arm === 'A1' ? { version: ad.version, bin: abs(ad.bin), skillDir: abs(ad.skillDir) } : null,
    argent: arm === 'A2' ? { version: ar.version, bin: abs(ar.bin), skillsDir: abs(ar.skillsDir) } : null,
    parallax: arm === 'A3' ? (outDir ? stageParallax(cutoff.packages['@parallax-rn/mcp'], outDir) : { bin: '<staged>/parallax-mcp.js', skillDir: '<staged>/skills/parallax', version: cutoff.packages['@parallax-rn/mcp'].version }) : null,
  };
}

/**
 * The arm's warm start around the agent's turn, the same for every agent (R3c's): A1 runs `doctor` and `prepare ios-runner` with a state
 * folder of the run, which the agent's calls then use, and stops the daemon after; A2 starts Argent's tool-server with the agent's HOME and
 * takes one screenshot, then checks the agent used that server, stops it and any server Argent spawned itself.
 */
export function armHooks(arm, kit, outDir) {
  const state = {};
  return {
    state,
    async beforeTurn(env, home) {
      if (arm === 'A1') {
        env.AGENT_DEVICE_STATE_DIR = join(outDir, 'agent-device-state');
        state.ad = warmStartAgentDevice(kit.agentDevice.bin, env.AGENT_DEVICE_STATE_DIR, outDir, env);
      }
      if (arm === 'A2') {
        state.home = home;
        state.argent = startArgentServer(kit.argent.bin, outDir, { home });
        state.argent.snapshot('before-turn');
      }
    },
    async afterTurn() {
      state.ad?.stop();
      if (state.argent) {
        state.argent.snapshot('after-turn');
        state.warm = state.argent.warmCheck();
        state.argent.stop();
        state.left = stopAutospawned(kit.argent.bin, state.home, outDir);
      }
    },
  };
}
const noHooks = { state: {}, beforeTurn: async () => {}, afterTurn: async () => {} };

const armSkillNames = (arm, kit) => (arm === 'A3' ? ['parallax'] : arm === 'A1' ? ['agent-device'] : arm === 'A2' ? armSkills(arm, kit).map(([, n]) => n) : []);

/** The arm's tool reports the cutoff's version (A1 agent-device, A2 Argent; A3 was checked when staged). */
function checkToolVersion(kit) {
  const t = kit.agentDevice ?? kit.argent;
  if (!t) return kit.parallax?.version ?? null;
  const v = spawnSync(t.bin, ['--version'], { encoding: 'utf8', timeout: 15_000 }).stdout.trim();
  if (v !== t.version) throw new Error(`${t.bin} reports ${v}, the cutoff pins ${t.version}`);
  return v;
}

export function plan(o, cutoff = loadCutoff()) {
  const key = keyOf(o.task);
  const { pin, model } = pinsOf(cutoff, o.agent);
  const kit = kitOf(cutoff, o.arm);
  const text = prompt(key, { name: '<device>' }, APPROVED_UDID, o.arm, { agentDeviceBin: kit.agentDevice?.bin });
  const A = ADAPTERS[o.agent];
  return {
    round: cutoff.round, status: cutoff.status, task: o.task, agent: o.agent, arm: `${o.arm}: ${ARMS[o.arm]}`, pin, model: model.id, effort: model.effort ?? null,
    prompt: text, promptSha256: createHash('sha256').update(text).digest('hex'),
    argv: o.agent === 'claude' ? A.args({ model: model.id, effort: model.effort, budgetUsd: 5 }, o.arm, '<prompt>', '<run>/mcp-config.json', null) : ['exec', '--json', ...A.execArgs({ model: model.id, effort: model.effort }), '-'],
    mcp: o.agent === 'claude' ? A.mcpConfig(o.arm, kit, '<run>/pxrun', METRO_URL) : A.configToml(o.arm, kit, METRO_URL),
    expectedServers: A.EXPECTED_SERVERS[o.arm], tool: kit.agentDevice ?? kit.argent ?? kit.parallax, skills: armSkillNames(o.arm, kit), check: key.check,
  };
}

async function oneCheck(udid, variant, task, outDir) {
  reset(task, RUN_DIR, { fixed: variant === 'fixed' });
  const api = await startApi(outDir, apiSource(keyOf(task)));
  const metro = await startMetro(RUN_DIR, outDir);
  try {
    const axe = axeDriver3(udid);
    const ready = await launchToHome(axe, allSeeds());
    if (!ready.pass) throw new Error(`the app did not reach Home: ${JSON.stringify(ready.log)}`);
    return await checker(axe, { timeoutMs: 4000 }).run(keyOf(task).check);
  } finally {
    await metro.stop();
    await api.stop();
  }
}

/** The known-fix proof: the check fails on the task's bug and passes on the fixed app, `times` each, alternating. No agent, no reboot. */
async function prove(o) {
  const device = preflight(o.udid);
  if (device.state !== 'Booted') throw new Error('boot the bench simulator first');
  const outDir = join(R4_DIR, 'proof', `${new Date().toISOString().replace(/[:.]/g, '-')}-${o.task}`);
  mkdirSync(outDir, { recursive: true });
  const before = crashCount();
  const rows = [];
  for (let i = 1; i <= o.times; i++)
    for (const variant of ['bug', 'fixed']) {
      const dir = join(outDir, `${variant}-${i}`);
      mkdirSync(dir);
      const v = await oneCheck(o.udid, variant, o.task, dir);
      writeFileSync(join(dir, 'check.json'), JSON.stringify(v, null, 2));
      rows.push({ variant, i, pass: v.pass });
      console.log(`${variant} ${i}: ${v.pass ? 'pass' : 'fail'}`);
    }
  const after = crashCount();
  const ok = rows.every(r => r.pass === (r.variant === 'fixed')) && after === before;
  writeFileSync(join(outDir, 'proof.json'), JSON.stringify({ task: o.task, udid: o.udid, device: device.name, rows, crashReports: { before, after }, ok }, null, 2));
  console.log(`${ok ? 'PROVED' : 'NOT PROVED'}: ${outDir}`);
  if (!ok) process.exitCode = 1;
}

/** One agent run. `round0`: excluded by construction (plan 0056 day 2). */
export async function runOne(o) {
  const cutoff = loadCutoff();
  if (!cutoff) throw new Error(`${CUTOFF_FILE} is missing`);
  if (!o.round0 && cutoff.status !== 'FROZEN') throw new Error(`the cutoff is ${cutoff.status}: counted runs need a frozen cutoff (use --round0 before that)`);
  if (!o.round0 && !cutoff.tasks.includes(o.task)) throw new Error(`the frozen cutoff is for ${cutoff.tasks.join(', ')}, not ${o.task}`);
  // A counted run uses exactly the frozen harness (R3's lesson): every file the cutoff hashed is unchanged.
  if (!o.round0) for (const [f, sha] of Object.entries(cutoff.harnessSha256 ?? {}))
    if (createHash('sha256').update(readFileSync(join(dirname(CUTOFF_FILE), '..', f))).digest('hex') !== sha) throw new Error(`${f} changed since the freeze`);
  const A = ADAPTERS[o.agent];
  const { pin, model } = pinsOf(cutoff, o.agent);
  const versions = checkVersions(cutoff, o.agent);
  preflight(o.udid);
  rebootSimulator(o.udid);
  const device = simulatorState(o.udid);
  if (device?.state !== 'Booted') throw new Error(`the simulator did not boot (${device?.state})`);
  if (Object.keys(injectedEnv(o.udid)).length) throw new Error(`the simulator's launchd environment is not clean: ${JSON.stringify(injectedEnv(o.udid))}`);
  if (!/ 0$/.test(inputFlag(o.udid))) throw new Error("the simulator's input flag is set: input would be swallowed");
  const key = keyOf(o.task);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = join(RESULTS_DIR, `${stamp}-${o.task}-${o.arm}-${o.agent}-n${o.n}${o.round0 ? '-round0' : ''}`);
  mkdirSync(outDir, { recursive: true });
  console.log(`${o.task} ${o.arm} ${o.agent} n${o.n}${o.round0 ? ' (round 0)' : ''} -> ${outDir}`);
  const crashesBefore = crashCount();
  reset(o.task);
  const kit = kitOf(cutoff, o.arm, outDir);
  const toolVersion = checkToolVersion(kit);
  const hooks = ['A1', 'A2'].includes(o.arm) ? armHooks(o.arm, kit, outDir) : noHooks;
  const axeDir = dirname(abs(cutoff.packages.axe.bin));
  const env = { ...Object.fromEntries(['USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'TERM', 'DEVELOPER_DIR'].filter(k => process.env[k] !== undefined).map(k => [k, process.env[k]])),
    PATH: agentPath(process.env.PATH, axeDir, o.agent === 'claude' && o.arm === 'A0' ? [simctlShim(outDir)] : []) };
  const text = prompt(key, device, o.udid, o.arm, { agentDeviceBin: kit.agentDevice?.bin });
  writeFileSync(join(outDir, 'prompt.txt'), text);
  let api = await startApi(outDir, apiSource(key));
  const metro = await startMetro(RUN_DIR, outDir);
  const axe = axeDriver3(o.udid);
  let result;
  try {
    const ready = await launchToHome(axe, allSeeds());
    if (!ready.pass) throw new Error(`the app did not reach Home: ${JSON.stringify(ready.log)}`);
    const rec = recordScreen(o.udid, join(outDir, 'screen.mp4'));
    const t0 = Date.now();
    let run;
    try {
      run = await A.launch({ pin, opts: { model: model.id, effort: model.effort, budgetUsd: 5 }, arm: o.arm, runDir: RUN_DIR, outDir, text, kit, env, minutes: o.minutes, metroUrl: METRO_URL, axeBin: abs(cutoff.packages.axe.bin), hooks });
    } finally {
      await rec.stop();
    }
    const wallMs = Date.now() - t0;
    // A Device Hub opened during the run is quit before the check (it shuts the simulator down), as in R1 and R3.
    const deviceHubOpened = deviceHubPids().length > 0;
    if (deviceHubOpened) {
      if (bootedOthers(o.udid).length) throw new Error('Device Hub was opened during the run and other simulators are booted: close it by hand');
      quitDeviceHub();
      await new Promise(r => setTimeout(r, 3000));
      rebootSimulator(o.udid);
    }
    // agent-device's runner and Argent's injection into the simulator's launchd leave the device changed: reboot before the check (R3).
    const injectedAfter = injectedEnv(o.udid);
    if (!deviceHubOpened && (o.arm === 'A1' || Object.keys(injectedAfter).length)) rebootSimulator(o.udid);
    // A fresh API before the check (from H3): the server cart the agent filled must not change the check's counts. Its log is kept.
    await api.stop();
    spawnSync('mv', [join(outDir, 'mock-api.log'), join(outDir, 'mock-api-run.log')]);
    api = await startApi(outDir, apiSource(key));
    const readyForCheck = await launchToHome(axe, allSeeds());
    const verdict = await checker(axe, { timeoutMs: 4000 }).run(key.check);
    writeFileSync(join(outDir, 'check.json'), JSON.stringify(verdict, null, 2));
    spawnSync('rsync', ['-a', `${RUN_DIR}/src/`, `${join(outDir, 'final-src')}/`]);
    const tsc = spawnSync(join(RUN_DIR, 'node_modules', '.bin', 'tsc'), ['--noEmit'], { cwd: RUN_DIR, encoding: 'utf8' });
    const transcript = readFileSync(join(outDir, 'transcript.jsonl'), 'utf8');
    const price = { perMillionUsd: model.perMillionUsd, source: model.priceSource };
    const sessionFile = join(outDir, 'codex-session.jsonl');
    const parsed = A.parse(transcript, price, { arm: o.arm, sessionText: existsSync(sessionFile) ? readFileSync(sessionFile, 'utf8') : '' });
    // The arm's MCP calls from the transcript (Parallax keeps no log of its own calls; Argent's own is kept in argent-home/).
    writeFileSync(join(outDir, 'mcp-calls.jsonl'), A.mcpCalls(transcript).map(c => JSON.stringify(c)).join('\n') + '\n');
    // R3c's lesson: the agent must have used the warm tool-server we started, and none may be left running.
    const runFlags = [...A.flags(transcript, o.arm), ...(o.arm === 'A2' && !hooks.state.warm?.pass ? [{ kind: 'isolation', excerpt: 'Argent warm check failed' }] : []),
      ...(o.arm === 'A2' && hooks.state.left?.length ? [{ kind: 'isolation', excerpt: `Argent tool-servers left: ${hooks.state.left.map(p => p.pid).join(',')}` }] : [])];
    const { transcript: _full, ...summary } = parsed;
    const crashesAfter = crashCount();
    const foreignBootedAfter = bootedOthers(o.udid).length;
    result = {
      round: cutoff.round, cutoffStatus: cutoff.status, round0: o.round0, task: o.task, arm: o.arm, armName: ARMS[o.arm], agent: o.agent, n: o.n,
      versions: { ...versions, tool: toolVersion }, injectedAfterRun: injectedAfter,
      warmStart: o.arm === 'A1' ? hooks.state.ad?.summary ?? null : o.arm === 'A2' ? { check: hooks.state.warm ?? null, toolServersLeft: hooks.state.left ?? null } : null, model: model.id, effort: model.effort ?? null,
      price: { ...model.perMillionUsd, source: model.priceSource, readAt: model.priceReadAt ?? null },
      device: { ...device, udid: o.udid }, wallMs, exitCode: run.code, timedOut: run.timedOut, deviceHubOpened, inputFlagAfterRun: inputFlag(o.udid),
      launchAttempts: { beforeRun: ready.attempts, beforeCheck: readyForCheck.attempts }, kept: run.kept ?? null,
      ...summary, tscOk: tsc.status === 0, flags: runFlags,
      ...score({ key, transcript: { finalText: parsed.finalText, checkedAfterEdit: parsed.checkedAfterEdit }, fixed: verdict.pass, flags: runFlags }),
      crashReports: { before: crashesBefore, after: crashesAfter }, foreignBootedAfter,
    };
    // A login that failed is the harness's, not the agent's: no outcome, never counts (round 0, 2026-12-04: a revoked OAuth token).
    result.authFailed = parsed.toolCalls === 0 && AUTH_FAILED.test(parsed.finalText);
    if (result.authFailed) Object.assign(result, { outcome: null, confidentWrong: false });
    // A run counts only if nothing flagged it and nothing outside the agent stopped it; round 0 never counts.
    result.counts = !o.round0 && !result.authFailed && runFlags.length === 0 && !run.timedOut && !parsed.limitHit && crashesAfter === crashesBefore && foreignBootedAfter === 0;
  } finally {
    await metro.stop();
    await api.stop();
  }
  writeFileSync(join(outDir, 'result.json'), JSON.stringify(result, null, 2));
  console.log(`${result.authFailed ? 'AUTH FAILED (harness, not counted) ' : ''}fixed=${result.fixed} outcome=${result.outcome} counts=${result.counts} calls=${result.toolCalls} wall=${(result.wallMs / 1000).toFixed(1)}s estimate=$${result.estimateUsd?.toFixed(4)} limit=${result.limitHit} flags=${result.flags.length}`);
  if (result.crashReports.after > result.crashReports.before) {
    console.error('a new crash report of backboardd or SpringBoard appeared: stop the block');
    process.exitCode = 3;
  }
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const o = parseOptions(process.argv.slice(2));
  const problems = validate(o);
  if (problems.length) {
    console.error(`usage problems: ${problems.join('; ')}`);
    process.exit(2);
  }
  const main = o.mode === 'plan' ? async () => console.log(JSON.stringify(plan(o), null, 2)) : o.mode === 'prove' ? () => prove(o) : () => runOne(o);
  main().catch(e => {
    console.error(e.message ?? e);
    process.exit(1);
  });
}
