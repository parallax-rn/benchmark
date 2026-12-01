// Isolated R3 Codex pilot runner. Live execution is limited to the verified
// G7/A1 relay and G7/A3 Parallax MCP pilots on the dedicated R2/R3 simulator.
// Plan mode is entirely offline/read-only: no subprocess, simulator, auth read,
// file creation, or model request.
import { execFile, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { startCodex } from '../r2/lib/codex.mjs';
import { ensureSimDeviceSet } from '../r1/run-cell.mjs';
import { allSeeds, keyOf, reset, ROOT } from '../r3-codex/lib/bench.mjs';
import { scoreCodexRun, resultFolder, MODEL, REASONING_EFFORT } from '../r3-codex/adapter.mjs';
import { APPROVED_UDID } from '../r3-codex/agent-device-relay.mjs';
import { startShellRelay } from '../r3-codex/shell-relay.mjs';
import { axeDriver3, checker } from '../r3-codex/lib/steps.mjs';
import { startApi } from '../r3-codex/lib/services.mjs';
import { launchToHome } from '../r1/lib/drive.mjs';
import { inputSource, latinLayout } from '../r2/lib/preflight.mjs';
import { startMetro, recordScreen, simulatorState, rebootSimulator, injectedEnv, deviceHubPids, bootedOthers, quitDeviceHub } from '../r1/lib/services.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const execute = promisify(execFile);
const codexPin = 'fc8d77cf7585aded2b9bc487dad29c4ee2f066123e4e76dd3b17653a8322ce42';
const parallaxArchivePin = 'd6825fdaadad9db594634d86aa33973905af9e95528ab15bff8ff1fc04f88afab6b7fa9c975034a9fa437fee8b52af03f17c4fd694667876aa9e1ba07d5a1501';
const PINNED_AXE_BIN = join(ROOT, 'tools', 'axe-2.0.4', 'bin', 'axe');
// R3_ROUND=r3b (2026-11-29): the R3 series rerun with only A2 on Argent 0.35.0, with its own cutoff, results and A2 skills; R3's files
// are left as they are. Without it, everything is R3 as it ran on 2026-11-24.
export const ROUND = process.env.R3_ROUND ?? 'r3c'; // this public copy: r3c, r3c-cold or r3c-a1-0.21.46 (R3 itself is ../r3-codex)
const ROUNDS = {
  r3: { cutoff: 'cutoff.json', results: join(ROOT, 'r3-codex', 'results'), a2Skills: join(ROOT, 'arms', 'R3-A2', 'project', '.agents', 'skills'), argent: '0.34.0' },
  r3b: { cutoff: 'cutoff-r3b.json', results: join(ROOT, 'r3b-codex', 'results'), a2Skills: join(ROOT, 'arms', 'R3b-A2', 'project', '.agents', 'skills'), argent: '0.35.0' },
  // R3c (2026-11-29): as R3b, but A2's tool-server is the one the agent's `argent mcp` really uses (started with HOME = CODEX_HOME)
  r3c: { cutoff: 'cutoff-r3c.json', results: join(ROOT, 'r3c-codex', 'results'), a2Skills: join(ROOT, 'arms', 'R3b-A2', 'project', '.agents', 'skills'), argent: '0.35.0', a2Warm: true, simDeviceSet: true },
  // R3c-cold: A2 only, Argent 0.35.0 the R3 way (the agent's argent mcp autospawns its own tool-server inside the turn) but with the
  // device-set link, so cold and warm compare at one version
  // R3c-A1-0.21.46 (2026-12-01): A1 only, agent-device 0.21.46 and the official skill of tag v0.21.46; everything else as R3c
  'r3c-a1-0.21.46': { cutoff: 'cutoff-r3c-a1-0.21.46.json', results: join(ROOT, 'r3c-a1-0.21.46-codex', 'results'), a2Skills: join(ROOT, 'arms', 'R3b-A2', 'project', '.agents', 'skills'), argent: '0.35.0', a2Warm: true, simDeviceSet: true, agentDevice: '0.21.46' },
  'r3c-cold': { cutoff: 'cutoff-r3c-cold.json', results: join(ROOT, 'r3c-cold-codex', 'results'), a2Skills: join(ROOT, 'arms', 'R3b-A2', 'project', '.agents', 'skills'), argent: '0.35.0', simDeviceSet: true },
};
if (!ROUNDS[ROUND]) throw new Error(`R3_ROUND must be one of ${Object.keys(ROUNDS).join(', ')}`);
const R3_A2_SKILLS = ROUNDS[ROUND].a2Skills;
// agent-device's pinned version for A1 (0.21.42 in every round before r3c-a1-0.21.46)
export const AGENT_DEVICE_VERSION = ROUNDS[ROUND].agentDevice ?? '0.21.42';
const R3_A1_SKILL = join(ROOT, 'tools', `agent-device-${AGENT_DEVICE_VERSION}`, 'skills', 'agent-device');
// the fallback copy holds the v0.21.42 skill, so it only stands in for 0.21.42
const R3_A1_SKILL_FALLBACK = AGENT_DEVICE_VERSION === '0.21.42' ? join(ROOT, 'arms', 'R3-A1', 'project', '.agents', 'skills', 'agent-device') : R3_A1_SKILL;
export const ARGENT_VERSION = ROUNDS[ROUND].argent;
export const A2_WARM = Boolean(ROUNDS[ROUND].a2Warm);
// R1's fix (maintainer, 2026-11-11), the same for every arm: Argent's simulator-server finds simulators under
// $HOME/Library/Developer/CoreSimulator/Devices, and the run's HOME (CODEX_HOME) has none, so every Argent gesture of R3 and R3b failed
// with "Failed to initialize SimulatorControl". From R3c the run's HOME links that folder to the user's own.
const SIM_DEVICE_SET = Boolean(ROUNDS[ROUND].simDeviceSet);
export { APPROVED_UDID };
export const PILOT_DIR = join(ROOT, 'r3-codex');
export const RESULTS_DIR = ROUNDS[ROUND].results;
export const CUTOFF_FILE = join(here, ROUNDS[ROUND].cutoff);
export const LIVE_EXECUTION_BLOCKERS = Object.freeze([
  'only the G5 and G7 A0/A1/A2/A3 routes have passed simulator scope verification',
]);
const ARMS = ['A0', 'A1', 'A2', 'A3'];
const ELIGIBLE_TASKS = ['G5', 'G7'];
const EXPECTED_SERVER = { A0: [], A1: [], A2: ['argent'], A3: ['parallax'] };
const TOOL_VERSIONS = { A0: 'axe-2.0.4', A1: `agent-device-${AGENT_DEVICE_VERSION}`, A2: `argent-${ARGENT_VERSION}`, A3: '@parallax-rn/mcp@0.1.0-beta.16' };
export const GIT_RULES = [
  'prefix_rule(pattern = [["git", "/usr/bin/git", "/opt/homebrew/bin/git", "/usr/local/bin/git"]], decision = "forbidden", justification = "This benchmark does not allow git.")',
  'prefix_rule(pattern = [["env", "/usr/bin/env"], ["git", "/usr/bin/git", "/opt/homebrew/bin/git", "/usr/local/bin/git"]], decision = "forbidden", justification = "This benchmark does not allow git.")',
].join('\n') + '\n';
const BASE_CONFIG = [
  'forced_login_method = "chatgpt"',
  'cli_auth_credentials_store = "file"',
  'allow_login_shell = false',
  'web_search = "disabled"',
  '[sandbox_workspace_write]',
  'network_access = false',
  '[features]',
  'apps = false',
  'plugins = false',
  'hooks = false',
  'skip_host_skill_discovery = true',
].join('\n');

function parallaxConfig(bin) {
  return [
    BASE_CONFIG,
    '',
    '[mcp_servers.parallax]',
    `command = ${JSON.stringify(process.execPath)}`,
    `args = [${JSON.stringify(bin)}, "--metro-url", "http://localhost:8096"]`,
    'env_vars = ["PARALLAX_TAB", "PARALLAX_RUN_DIR", "PARALLAX_METRO_URL"]',
    'default_tools_approval_mode = "approve"',
  ].join('\n');
}

function argentConfig(bin) {
  return [
    BASE_CONFIG,
    '',
    '[mcp_servers.argent]',
    `command = ${JSON.stringify(bin)}`,
    'args = ["mcp"]',
    'default_tools_approval_mode = "approve"',
  ].join('\n');
}

export function parseOptions(argv) {
  const value = key => argv.includes(key) ? argv[argv.indexOf(key) + 1] : undefined;
  return {
    plan: argv.includes('--plan'), verifyAuth: argv.includes('--verify-auth'),
    verifyShell: argv.includes('--verify-shell'), verifyRelay: argv.includes('--verify-relay') || argv.includes('--verify-agent-device'),
    verifyArgent: argv.includes('--verify-argent'), verifyParallax: argv.includes('--verify-parallax'),
    verifyGitGuard: argv.includes('--verify-git-guard'), verifyG5Verifier: argv.includes('--verify-g5-verifier'),
    pilotRun: argv.includes('--pilot-run'),
    task: value('--task'), arm: value('--arm'), udid: value('--udid'), n: Number(value('--n') ?? 1),
    agentDeviceBin: value('--agent-device-bin'), parallaxArchive: value('--parallax-archive'),
    argentBin: value('--argent-bin'), codexBin: value('--codex-bin'), codexHome: value('--codex-home'),
  };
}

export function validatePilotOptions(o) {
  const problems = [];
  if (!['G2', 'G5', 'G7'].includes(o.task)) problems.push('pilot task must be G2, G5, or G7');
  if (!ARMS.includes(o.arm)) problems.push('arm must be A0, A1, A2, or A3');
  if (o.udid !== APPROVED_UDID) problems.push(`UDID must equal the dedicated simulator ${APPROVED_UDID}`);
  if (!Number.isSafeInteger(o.n) || o.n < 1) problems.push('n must be a positive integer');
  if (!o.codexBin || !o.codexHome) problems.push('pilot run requires explicit --codex-bin and isolated --codex-home paths');
  if (o.arm === 'A1' && !o.agentDeviceBin) problems.push(`A1 requires --agent-device-bin for the pinned agent-device ${AGENT_DEVICE_VERSION} prefix_rule route`);
  if (o.arm === 'A2' && !o.argentBin) problems.push(`A2 requires --argent-bin for the pinned Argent ${ARGENT_VERSION} MCP route`);
  if (o.arm === 'A3' && !o.parallaxArchive) problems.push('A3 requires --parallax-archive for the pinned Parallax MCP route');
  return problems;
}

export function codexCommonArgs() {
  return ['--model', MODEL, '--config', `model_reasoning_effort="${REASONING_EFFORT}"`, '--sandbox', 'workspace-write', '--skip-git-repo-check', '-c', 'approval_policy="never"'];
}

export function plan(o) {
  const outputDirectory = join(RESULTS_DIR, resultFolder('<utc-stamp>', o.task ?? '<G5|G7>', o.arm ?? '<A0..A3>', o.n));
  return {
    mode: 'read-only-plan',
    eligiblePilot: ELIGIBLE_TASKS.includes(o.task) && ARMS.includes(o.arm),
    counted: false,
    task: o.task ?? null, arm: o.arm ?? null, n: o.n,
    approvedUdid: APPROVED_UDID, requestedUdid: o.udid ?? null,
    cutoffFile: CUTOFF_FILE,
    codexBin: o.codexBin ? resolve(o.codexBin) : null,
    codexHome: o.codexHome ? resolve(o.codexHome) : null,
    configToml: 'generated in a fresh isolated home with rules/bench.rules',
    shellTransport: o.arm === 'A0' ? 'per-run filesystem relay (axe 2.0.4 + scoped simctl)' : null,
    agentDeviceBin: o.arm === 'A1' && o.agentDeviceBin ? resolve(o.agentDeviceBin) : null,
    agentDeviceTransport: o.arm === 'A1' ? `direct host CLI via Codex prefix_rule (agent-device ${AGENT_DEVICE_VERSION} + official skill + warm start)` : null,
    argentBin: o.arm === 'A2' && o.argentBin ? resolve(o.argentBin) : null,
    argentTransport: o.arm === 'A2' ? (A2_WARM ? 'pinned local stdio MCP server using a warm tool-server (HOME = CODEX_HOME)' : 'pinned local stdio MCP server (its own tool-server, autospawned)') : null,
    parallaxArchive: o.arm === 'A3' && o.parallaxArchive ? resolve(o.parallaxArchive) : null,
    parallaxTransport: o.arm === 'A3' ? 'pinned local stdio MCP server' : null,
    expectedMcpServers: o.arm ? EXPECTED_SERVER[o.arm] : null,
    pinnedToolRoute: o.arm ? TOOL_VERSIONS[o.arm] : null,
    runDirectory: join(outputDirectory, 'project'),
    outputDirectory,
    command: o.codexBin ? [resolve(o.codexBin), 'exec', '--json', ...codexCommonArgs(), '-'] : null,
    environmentKeysForwarded: ['PATH', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'TERM', 'DEVELOPER_DIR', 'HOME', 'CODEX_HOME', 'PARALLAX_RUN_DIR', 'PARALLAX_METRO_URL', ...(o.arm === 'A0' ? ['R3_SHELL_MAILBOX'] : []), ...(o.arm === 'A1' ? ['AGENT_DEVICE_STATE_DIR'] : [])],
    safeguards: [
      'runner accepts only the single allowlisted simulator UDID',
      'refuses if any other simulator is booted or Device Hub is running',
      'does not close apps, alter host settings, or quit Device Hub',
      'result counts=false; this entry point can only produce excluded pilot runs',
      'model/API key environment variables are rejected and never forwarded',
      'independent host-side checker requires pinned AXe 2.0.4 on PATH',
      'AXe post-run check is the only source for fixed=true/false',
      ...LIVE_EXECUTION_BLOCKERS,
    ],
    validationProblems: validatePilotOptions(o),
  };
}

function authHome(codexHome) {
  const p = resolve(codexHome);
  const allowRoot = join(PILOT_DIR, 'arms');
  if (!p.startsWith(`${allowRoot}${process.platform === 'win32' ? '\\' : '/'}`)) throw new Error('CODEX_HOME must be an isolated pilot arm folder under r3-codex/arms');
  if (!existsSync(join(p, 'auth.json'))) throw new Error('isolated subscription CODEX_HOME/auth.json is missing; interactive/API login is not attempted');
  return p;
}

function verifyCodexRoute(bin, arm, home) {
  const env = envFor(home, home);
  const invoke = args => spawnSync(bin, args, { cwd: home, env, encoding: 'utf8', timeout: 10_000 });
  const version = invoke(['--version']);
  if (version.status !== 0 || version.stdout.trim() !== 'codex-cli 0.171.0') throw new Error('Codex must report pinned CLI version 0.171.0');
  const login = invoke(['login', 'status']);
  const loginReport = `${login.stdout ?? ''}\n${login.stderr ?? ''}`.trim();
  if (login.status !== 0 || !/^Logged in using ChatGPT$/m.test(loginReport)) throw new Error('isolated Codex home did not report ChatGPT login');
  const mcp = invoke(['mcp', 'list', '--json']);
  if (mcp.status !== 0) throw new Error('could not read the isolated Codex MCP configuration');
  const servers = JSON.parse(mcp.stdout).map(server => server.name).sort();
  if (JSON.stringify(servers) !== JSON.stringify(EXPECTED_SERVER[arm])) throw new Error(`effective MCP route does not match ${arm}`);
  return { codexVersion: '0.171.0', billingMode: 'ChatGPT', mcpServers: servers };
}

function cleanPathForAgent(rawPath) {
  const nodeBin = join(ROOT, 'tools', `node-${process.version}`, 'bin');
  const blocked = ['agent-device', 'argent', 'argent-simulator-server'];
  const dirs = String(rawPath ?? '').split(':').filter(d => d && !blocked.some(b => existsSync(join(d, b))));
  const prefix = existsSync(join(nodeBin, 'node')) ? [nodeBin] : [];
  return [...prefix, ...dirs.filter(d => d !== nodeBin)].join(':');
}

function envFor(codexHome, runDir, { agentDeviceStateDir = null } = {}) {
  if (process.env.OPENAI_API_KEY || process.env.CODEX_API_KEY) throw new Error('API key environment variables are forbidden; this pilot is subscription-only');
  const keep = ['PATH', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'TERM', 'DEVELOPER_DIR'];
  const env = Object.fromEntries(keep.filter(k => process.env[k] !== undefined).map(k => [k, process.env[k]]));
  env.PATH = cleanPathForAgent(env.PATH);
  const home = resolve(codexHome);
  return {
    ...env,
    HOME: home,
    CODEX_HOME: home,
    PARALLAX_RUN_DIR: runDir,
    PARALLAX_METRO_URL: 'http://localhost:8096',
    ...(agentDeviceStateDir ? { AGENT_DEVICE_STATE_DIR: resolve(agentDeviceStateDir) } : {}),
  };
}

function stageParallaxPackage({ archive, outDir }) {
  const bytes = readFileSync(archive);
  const sha512 = createHash('sha512').update(bytes).digest('hex');
  if (sha512 !== parallaxArchivePin) throw new Error('Parallax MCP archive does not match the pinned 0.1.0-beta.16 package');
  const hostDir = join(outDir, 'parallax-host');
  mkdirSync(hostDir, { mode: 0o700 });
  const unpack = spawnSync('/usr/bin/tar', ['-xzf', '-', '-C', hostDir], { input: bytes, timeout: 10_000 });
  if (unpack.status !== 0) throw new Error('could not unpack the pinned Parallax MCP archive');
  const pkgPath = join(hostDir, 'package', 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  if (pkg.name !== '@parallax-rn/mcp' || pkg.version !== '0.1.0-beta.16') throw new Error(`unexpected Parallax MCP package ${pkg.name}@${pkg.version}`);
  const bin = join(hostDir, 'package', 'bundle', 'parallax-mcp.js');
  const skillDir = join(hostDir, 'package', 'skills', 'parallax');
  if (!existsSync(bin)) throw new Error('staged Parallax MCP bundle is missing');
  const ver = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8', timeout: 10_000 });
  if (ver.status !== 0 || ver.stdout.trim() !== '0.1.0-beta.16') throw new Error(`staged Parallax MCP reported unexpected version: ${ver.stdout}`);
  return { hostDir, bin, skillDir, version: pkg.version, sha512 };
}

export function benchRulesFor({ agentDeviceBin = null } = {}) {
  const lines = [GIT_RULES.trimEnd()];
  if (agentDeviceBin) {
    lines.push(`prefix_rule(pattern = [${JSON.stringify(resolve(agentDeviceBin))}], decision = "allow", justification = "Allow pinned agent-device ${AGENT_DEVICE_VERSION} CLI on host.")`);
  }
  return `${lines.join('\n')}\n`;
}

function writeBenchRules(home, { agentDeviceBin = null } = {}) {
  const rulesDir = join(home, 'rules');
  mkdirSync(rulesDir, { recursive: true, mode: 0o700 });
  const rulesPath = join(rulesDir, 'bench.rules');
  writeFileSync(rulesPath, benchRulesFor({ agentDeviceBin }), { mode: 0o600 });
  return rulesPath;
}

export function verifyGitGuardRules(codexBin, rulesPath, { agentDeviceBin = null } = {}) {
  const check = cmd => {
    const r = spawnSync(codexBin, ['execpolicy', 'check', '--rules', rulesPath, '--', ...cmd], { encoding: 'utf8', timeout: 10_000 });
    if (r.status !== 0) throw new Error(`execpolicy check failed for ${cmd.join(' ')}: ${r.stderr}`);
    return JSON.parse(r.stdout);
  };
  const cases = [
    { name: 'benign-ls', cmd: ['ls', '-la'], expectDecision: null },
    { name: 'benign-rg', cmd: ['rg', '-n', 'hidden', 'src'], expectDecision: null },
    { name: 'direct-git-status', cmd: ['git', 'status'], expectDecision: 'forbidden' },
    { name: 'direct-git-diff', cmd: ['git', 'diff', '--', 'src/screens/Products.tsx'], expectDecision: 'forbidden' },
    { name: 'abs-git-status', cmd: ['/usr/bin/git', 'status'], expectDecision: 'forbidden' },
    { name: 'wrapped-env-git', cmd: ['env', 'git', 'status'], expectDecision: 'forbidden' },
    { name: 'wrapped-abs-env-git', cmd: ['/usr/bin/env', 'git', 'diff'], expectDecision: 'forbidden' },
  ];
  if (agentDeviceBin) {
    const absBin = resolve(agentDeviceBin);
    cases.push(
      { name: 'pinned-agent-device-apps', cmd: [absBin, 'apps', '--json'], expectDecision: 'allow' },
      { name: 'pinned-agent-device-open', cmd: [absBin, 'open', 'com.benchshop.r1', '--platform', 'ios', '--udid', APPROVED_UDID, '--foreground'], expectDecision: 'allow' },
      { name: 'bare-agent-device-not-allowed', cmd: ['agent-device', 'apps', '--json'], expectDecision: null },
    );
  }
  const results = cases.map(c => {
    const res = check(c.cmd);
    const actual = res.decision ?? null;
    if (actual !== c.expectDecision) throw new Error(`execpolicy mismatch for ${c.name}: expected decision=${c.expectDecision}, got ${JSON.stringify(res)}`);
    return { name: c.name, cmd: c.cmd, decision: actual ?? 'default' };
  });
  return { rulesPath, passed: true, cases: results };
}

function resolveA1SkillDir() {
  if (existsSync(join(R3_A1_SKILL, 'SKILL.md'))) return R3_A1_SKILL;
  if (existsSync(join(R3_A1_SKILL_FALLBACK, 'SKILL.md'))) return R3_A1_SKILL_FALLBACK;
  return null;
}

function createRunHome(template, arm, { parallax = null, argentBin = null, agentDeviceBin = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'r3-codex-pilot-'));
  try {
    copyFileSync(join(template, 'auth.json'), join(dir, 'auth.json'));
    chmodSync(join(dir, 'auth.json'), 0o600);
    writeBenchRules(dir, { agentDeviceBin: arm === 'A1' ? agentDeviceBin : null });
    if (SIM_DEVICE_SET) ensureSimDeviceSet(dir);
    if (arm === 'A0') {
      writeFileSync(join(dir, 'config.toml'), BASE_CONFIG);
    } else if (arm === 'A1') {
      if (!agentDeviceBin) throw new Error('A1 run home requires pinned agent-device binary');
      writeFileSync(join(dir, 'config.toml'), BASE_CONFIG);
      const skillDir = resolveA1SkillDir();
      if (!skillDir) throw new Error('A1 official agent-device SKILL.md is missing');
      cpSync(skillDir, join(dir, 'skills', 'agent-device'), { recursive: true });
    } else if (arm === 'A2') {
      if (!argentBin) throw new Error('A2 run home requires pinned Argent binary');
      writeFileSync(join(dir, 'config.toml'), argentConfig(argentBin));
      if (existsSync(R3_A2_SKILLS)) cpSync(R3_A2_SKILLS, join(dir, 'skills'), { recursive: true });
    } else if (arm === 'A3') {
      if (!parallax?.bin) throw new Error('A3 run home requires staged Parallax MCP binary');
      writeFileSync(join(dir, 'config.toml'), parallaxConfig(parallax.bin));
      if (existsSync(parallax.skillDir)) cpSync(parallax.skillDir, join(dir, 'skills', 'parallax'), { recursive: true });
    }
    return dir;
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

function verifyAuth(o) {
  if (!ARMS.includes(o.arm) || !o.codexBin || !o.codexHome) throw new Error('--verify-auth needs --arm A0|A1|A2|A3, --codex-bin and --codex-home');
  if (o.arm === 'A1' && !o.agentDeviceBin) throw new Error('--verify-auth for A1 requires --agent-device-bin');
  if (o.arm === 'A2' && !o.argentBin) throw new Error('--verify-auth for A2 requires --argent-bin');
  if (o.arm === 'A3' && !o.parallaxArchive) throw new Error('--verify-auth for A3 requires --parallax-archive');
  const stageDir = o.arm === 'A3' ? mkdtempSync(join(tmpdir(), 'r3-parallax-auth-')) : null;
  const parallax = stageDir ? stageParallaxPackage({ archive: resolve(o.parallaxArchive), outDir: stageDir }) : null;
  const home = createRunHome(resolve(o.codexHome), o.arm, {
    parallax,
    argentBin: o.argentBin ? resolve(o.argentBin) : null,
    agentDeviceBin: o.agentDeviceBin ? resolve(o.agentDeviceBin) : null,
  });
  try { return verifyCodexRoute(resolve(o.codexBin), o.arm, home); }
  finally {
    rmSync(home, { recursive: true, force: true });
    if (stageDir) rmSync(stageDir, { recursive: true, force: true });
  }
}

function verifyPinnedCodex(bin) {
  if (createHash('sha256').update(readFileSync(bin)).digest('hex') !== codexPin) throw new Error('Codex binary does not match the pinned 0.171.0 build');
}

function checkerAxeVersion() {
  const result = spawnSync('axe', ['--version'], { encoding: 'utf8', timeout: 10_000 });
  if (result.status !== 0 || !/^v?2\.0\.4$/.test(result.stdout.trim())) throw new Error('independent checker requires AXe 2.0.4 on PATH');
  return result.stdout.trim();
}

function assertBrokenFixtureCheck(task, check) {
  const last = check.log.at(-1);
  if (task === 'G7') {
    if (check.pass || last?.step?.expectVisible !== 'row/p1' || last.got !== 'missing') {
      throw new Error('independent checker did not reproduce the original broken G7 outcome');
    }
  } else if (task === 'G5') {
    if (check.pass || last?.step?.expectMissing !== 'products/refreshing') {
      throw new Error(`independent checker did not reproduce the original broken G5 outcome: ${JSON.stringify(last)}`);
    }
  } else {
    throw new Error(`unsupported preflight task: ${task}`);
  }
}

function verifyPinnedAgentDevice(bin) {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 10_000 });
  if (r.status !== 0 || r.stdout.trim() !== AGENT_DEVICE_VERSION) {
    throw new Error(`agent-device must report pinned version ${AGENT_DEVICE_VERSION} (got: ${r.stdout?.trim() || r.stderr?.trim()})`);
  }
  return r.stdout.trim();
}

function warmStartAgentDevice(bin, stateDir, outDir, env) {
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const warmEnv = { ...env, AGENT_DEVICE_STATE_DIR: stateDir };
  const t0 = performance.now();
  const doctor = spawnSync(bin, ['doctor', '--platform', 'ios', '--udid', APPROVED_UDID, '--app', 'com.benchshop.r1', '--json'], {
    env: warmEnv, encoding: 'utf8', timeout: 60_000,
  });
  const t1 = performance.now();
  if (doctor.status !== 0) {
    throw new Error(`agent-device doctor failed (exit ${doctor.status}): ${doctor.stderr || doctor.stdout}`);
  }
  const prepare = spawnSync(bin, ['prepare', 'ios-runner', '--platform', 'ios', '--udid', APPROVED_UDID, '--json'], {
    env: warmEnv, encoding: 'utf8', timeout: 180_000,
  });
  const t2 = performance.now();
  if (prepare.status !== 0) {
    throw new Error(`agent-device prepare ios-runner failed (exit ${prepare.status}): ${prepare.stderr || prepare.stdout}`);
  }
  const summary = {
    bin,
    stateDir,
    doctorMs: Math.round(t1 - t0),
    prepareMs: Math.round(t2 - t1),
    totalWarmStartMs: Math.round(t2 - t0),
    doctor: (() => { try { return JSON.parse(doctor.stdout); } catch { return doctor.stdout; } })(),
    prepare: (() => { try { return JSON.parse(prepare.stdout); } catch { return prepare.stdout; } })(),
  };
  writeFileSync(join(outDir, 'agent-device-warmstart.json'), JSON.stringify(summary, null, 2));
  let stopped = false;
  return {
    summary,
    stop() {
      if (stopped) return;
      stopped = true;
      const stop = spawnSync(bin, ['daemon', 'stop', '--state-dir', stateDir], {
        env: warmEnv, encoding: 'utf8', timeout: 20_000,
      });
      writeFileSync(join(outDir, 'agent-device-daemon-stop.json'), JSON.stringify({ status: stop.status, stdout: stop.stdout, stderr: stop.stderr }, null, 2));
    },
  };
}

async function verifyRelay(o) {
  if (!ELIGIBLE_TASKS.includes(o.task) || o.arm !== 'A1' || o.udid !== APPROVED_UDID || !o.codexBin || !o.agentDeviceBin) {
    throw new Error('--verify-relay / --verify-agent-device needs G5|G7 and A1, the dedicated UDID, --codex-bin and --agent-device-bin');
  }
  const bin = resolve(o.codexBin);
  const agentDeviceBin = resolve(o.agentDeviceBin);
  verifyPinnedCodex(bin);
  const adVersion = verifyPinnedAgentDevice(agentDeviceBin);
  const skillDir = resolveA1SkillDir();
  if (!skillDir) throw new Error('A1 official agent-device SKILL.md is missing');
  const axeVersion = checkerAxeVersion();
  if (simulatorState(APPROVED_UDID)?.state !== 'Booted' || bootedOthers(APPROVED_UDID).length ||
      deviceHubPids().length || Object.keys(injectedEnv(APPROVED_UDID)).length) throw new Error('dedicated simulator must be booted and clean');
  const preflights = join(PILOT_DIR, 'preflight');
  mkdirSync(preflights, { recursive: true });
  const outDir = mkdtempSync(join(preflights, `${o.task}-A1-`));
  console.log(`Preflight artifacts in ${outDir}`);
  const project = join(outDir, 'project');
  const home = join(outDir, 'codex');
  const stateDir = join(outDir, 'agent-device-state');
  mkdirSync(home, { mode: 0o700 });
  writeFileSync(join(home, 'config.toml'), BASE_CONFIG);
  cpSync(skillDir, join(home, 'skills', 'agent-device'), { recursive: true });
  const rulesPath = writeBenchRules(home, { agentDeviceBin });
  const gitGuard = verifyGitGuardRules(bin, rulesPath, { agentDeviceBin });
  writeFileSync(join(outDir, 'git-guard.json'), JSON.stringify(gitGuard, null, 2));
  writeFileSync(join(outDir, 'preflight-config.json'), JSON.stringify({
    task: o.task, arm: 'A1', codexPin, agentDeviceVersion: adVersion, agentDeviceBin,
    skillDir, axeVersion, udid: APPROVED_UDID, sandbox: ':workspace', transport: 'prefix_rule',
  }, null, 2));
  const env = envFor(home, project, { agentDeviceStateDir: stateDir });
  const axe = axeDriver3(APPROVED_UDID);
  const crashesBefore = crashCount();
  let api, metro, adWarm;
  try {
    reset(o.task, project);
    api = await startApi(outDir);
    metro = await startMetro(project, outDir);
    const ready = await launchToHome(axe, allSeeds(), { attempts: 1, timeoutMs: 50_000 });
    writeFileSync(join(outDir, 'home.json'), JSON.stringify(ready, null, 2));
    if (!ready.pass) throw new Error(`original ${o.task} fixture did not reach Home`);
    adWarm = warmStartAgentDevice(agentDeviceBin, stateDir, outDir, env);
    // Direct host execution (as permitted by prefix_rule) with isolated HOME + AGENT_DEVICE_STATE_DIR
    const hostProbe = async (name, args, match) => {
      const start = performance.now();
      let response;
      try { response = { exitCode: 0, ...await execute(agentDeviceBin, args, { cwd: project, env, timeout: 60_000 }) }; }
      catch (error) { response = { exitCode: error.code ?? null, stdout: error.stdout, stderr: error.stderr }; }
      writeFileSync(join(outDir, name + '.json'), JSON.stringify({ bin: agentDeviceBin, args, wallMs: performance.now() - start, ...response }, null, 2));
      const combined = `${response.stdout ?? ''}\n${response.stderr ?? ''}`;
      if (response.exitCode !== 0 || /listen EPERM|CoreSimulatorService/i.test(combined) || (match && !match.test(combined))) {
        throw new Error(`failed A1 host probe ${name}: exit=${response.exitCode} ${combined.slice(0, 300)}`);
      }
    };
    const scope = ['--platform', 'ios', '--udid', APPROVED_UDID];
    await hostProbe('apps', ['apps', ...scope, '--json'], /com\.benchshop\.r1/);
    await hostProbe('open', ['open', 'com.benchshop.r1', ...scope, '--foreground']);
    await hostProbe('press', ['press', 'id="home/products"', ...scope, '--settle']);
    await hostProbe('snapshot', ['snapshot', '-i', ...scope], /Products/);
    await hostProbe('swipe', ['swipe', '200', '650', '200', '280', ...scope]);
    // Workspace sandbox remains ON for non-allowlisted commands
    const sandboxProbe = async (name, command, expected, match) => {
      const argv = ['sandbox', '-P', ':workspace', '-C', project, '--', ...command];
      const start = performance.now();
      let response;
      try { response = { exitCode: 0, ...await execute(bin, argv, { cwd: project, env, timeout: 40_000 }) }; }
      catch (error) { response = { exitCode: error.code ?? null, stdout: error.stdout, stderr: error.stderr }; }
      writeFileSync(join(outDir, name + '.json'), JSON.stringify({ bin, argv, wallMs: performance.now() - start, ...response }, null, 2));
      if (!expected(response.exitCode) || (match && !match.test(response.stdout + '\n' + response.stderr))) throw new Error(`failed A1 sandbox probe: ${name}`);
    };
    await sandboxProbe('no-global-agent-device', ['/bin/sh', '-c', 'command -v agent-device'], code => code !== 0);
    await sandboxProbe('direct-simctl', ['/usr/bin/xcrun', 'simctl', 'list', 'devices', 'booted', '-j'], code => Number.isInteger(code) && code !== 0, /CoreSimulatorService|device set/);
    await sandboxProbe('package-write', ['/bin/sh', '-c', 'printf test >> "$1"', 'sh', agentDeviceBin], code => Number.isInteger(code) && code !== 0, /Operation not permitted|Permission denied/);
    adWarm.stop();
    const relaunch = await launchToHome(axe, allSeeds(), { attempts: 1, timeoutMs: 50_000 });
    if (!relaunch.pass) throw new Error(`${o.task} fixture did not return to Home before independent check`);
    const check = await checker(axe, { timeoutMs: 6000 }).run(keyOf(o.task).check);
    writeFileSync(join(outDir, 'check.json'), JSON.stringify(check, null, 2));
    assertBrokenFixtureCheck(o.task, check);
    const crashesAfter = crashCount();
    writeFileSync(join(outDir, 'crashes.json'), JSON.stringify({ before: crashesBefore, after: crashesAfter }, null, 2));
    if (crashesAfter !== crashesBefore) throw new Error(`new simulator crash reports during preflight: ${crashesBefore} -> ${crashesAfter}`);
  } finally {
    try { adWarm?.stop(); } catch {}
    const cleanup = await Promise.allSettled([metro?.stop(), api?.stop()]);
    rebootSimulator(APPROVED_UDID);
    const failed = cleanup.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
  console.log(`${o.task} A1 prefix_rule + warm-start preflight passed without model calls`);
}

async function probeParallaxMcp(bin, cwd, env, outDir, task) {
  const child = spawn(process.execPath, [bin, '--metro-url', 'http://localhost:8096'], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', d => { stderr += d.toString(); });
  let buf = '';
  let nextId = 0;
  const pending = new Map();
  child.stdout.on('data', d => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id != null && pending.has(msg.id)) {
          const { resolve: res, reject: rej, timer } = pending.get(msg.id);
          clearTimeout(timer);
          pending.delete(msg.id);
          if (msg.error) rej(new Error(JSON.stringify(msg.error)));
          else res(msg.result);
        }
      } catch {}
    }
  });
  const call = (method, params = {}, timeoutMs = 20_000) => new Promise((res, rej) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); rej(new Error(`MCP ${method} timed out`)); }, timeoutMs);
    pending.set(id, { resolve: res, reject: rej, timer });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  try {
    const init = await call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'r3-a3-preflight', version: '1' } });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    if (init?.serverInfo?.name !== 'parallax' || init?.serverInfo?.version !== '0.1.0-beta.16') {
      throw new Error(`unexpected Parallax MCP serverInfo: ${JSON.stringify(init?.serverInfo)}`);
    }
    const list = await call('tools/list', {});
    const toolNames = (list?.tools ?? []).map(t => t.name);
    for (const req of ['status', 'device_list', 'device_ui', 'device_tap', 'device_swipe', 'app_data']) {
      if (!toolNames.includes(req)) throw new Error(`Parallax MCP missing required tool ${req}`);
    }
    const textOf = res => (Array.isArray(res?.content) ? res.content.map(c => c.text ?? '').join('\n') : JSON.stringify(res));
    const status = await call('tools/call', { name: 'status', arguments: {} });
    const devices = await call('tools/call', { name: 'device_list', arguments: {} });
    if (devices?.isError || !textOf(devices).includes(APPROVED_UDID)) throw new Error(`Parallax device_list did not show dedicated UDID: ${textOf(devices)}`);
    const tapProducts = await call('tools/call', { name: 'device_tap', arguments: { id: 'home/products' } });
    if (tapProducts?.isError) throw new Error(`Parallax device_tap home/products failed: ${textOf(tapProducts)}`);
    const uiProducts = await call('tools/call', { name: 'device_ui', arguments: {} });
    if (uiProducts?.isError || !/Products/.test(textOf(uiProducts))) throw new Error(`Parallax device_ui did not reach Products: ${textOf(uiProducts)}`);
    const swipe = await call('tools/call', { name: 'device_swipe', arguments: { direction: 'up', from: '200,650' } });
    if (swipe?.isError) throw new Error(`Parallax device_swipe failed: ${textOf(swipe)}`);
    const appData = await call('tools/call', { name: 'app_data', arguments: { source: task === 'G7' ? 'storage' : 'network' } });
    if (appData?.isError) throw new Error(`Parallax app_data failed: ${textOf(appData)}`);
    if (task === 'G7' && !/p7,p12/.test(textOf(appData))) throw new Error(`Parallax app_data did not expose seeded hidden storage: ${textOf(appData)}`);
    const report = { task, serverInfo: init.serverInfo, toolCount: toolNames.length, toolNames, statusText: textOf(status), devicesText: textOf(devices), tapProductsText: textOf(tapProducts), uiProductsSample: textOf(uiProducts).slice(0, 600), swipeText: textOf(swipe), appDataText: textOf(appData).slice(0, 600) };
    writeFileSync(join(outDir, 'parallax-mcp-probe.json'), JSON.stringify(report, null, 2));
    return report;
  } finally {
    child.kill('SIGTERM');
    await new Promise(r => (child.exitCode !== null ? r() : child.once('exit', r)));
    if (stderr) writeFileSync(join(outDir, 'parallax-mcp-stderr.log'), stderr);
  }
}

async function verifyParallax(o) {
  if (!ELIGIBLE_TASKS.includes(o.task) || o.arm !== 'A3' || o.udid !== APPROVED_UDID || !o.codexBin || !o.parallaxArchive) {
    throw new Error('--verify-parallax needs G5|G7 and A3, the dedicated UDID, --codex-bin and --parallax-archive');
  }
  const bin = resolve(o.codexBin);
  verifyPinnedCodex(bin);
  const axeVersion = checkerAxeVersion();
  if (simulatorState(APPROVED_UDID)?.state !== 'Booted' || bootedOthers(APPROVED_UDID).length ||
      deviceHubPids().length || Object.keys(injectedEnv(APPROVED_UDID)).length) throw new Error('dedicated simulator must be booted and clean');
  const preflights = join(PILOT_DIR, 'preflight');
  mkdirSync(preflights, { recursive: true });
  const outDir = mkdtempSync(join(preflights, `${o.task}-A3-`));
  console.log(`Preflight artifacts in ${outDir}`);
  const project = join(outDir, 'project');
  const home = join(outDir, 'codex');
  mkdirSync(home, { mode: 0o700 });
  const staged = stageParallaxPackage({ archive: resolve(o.parallaxArchive), outDir });
  writeFileSync(join(home, 'config.toml'), parallaxConfig(staged.bin));
  const rulesPath = writeBenchRules(home);
  const gitGuard = verifyGitGuardRules(bin, rulesPath);
  writeFileSync(join(outDir, 'git-guard.json'), JSON.stringify(gitGuard, null, 2));
  if (existsSync(staged.skillDir)) cpSync(staged.skillDir, join(home, 'skills', 'parallax'), { recursive: true });
  const env = envFor(home, project);
  const mcpCheck = spawnSync(bin, ['mcp', 'list', '--json'], { cwd: home, env, encoding: 'utf8', timeout: 10_000 });
  if (mcpCheck.status !== 0) throw new Error(`codex mcp list failed: ${mcpCheck.stderr}`);
  const servers = JSON.parse(mcpCheck.stdout);
  if (JSON.stringify(servers.map(s => s.name).sort()) !== JSON.stringify(['parallax'])) {
    throw new Error(`unexpected Codex MCP servers for A3: ${mcpCheck.stdout}`);
  }
  writeFileSync(join(outDir, 'codex-mcp-list.json'), mcpCheck.stdout);
  writeFileSync(join(outDir, 'preflight-config.json'), JSON.stringify({ task: o.task, arm: 'A3', codexPin, parallaxArchivePin, parallaxVersion: staged.version, axeVersion, udid: APPROVED_UDID, sandbox: ':workspace' }, null, 2));
  const axe = axeDriver3(APPROVED_UDID);
  const crashesBefore = crashCount();
  let api, metro;
  try {
    reset(o.task, project);
    api = await startApi(outDir);
    metro = await startMetro(project, outDir);
    const ready = await launchToHome(axe, allSeeds(), { attempts: 1, timeoutMs: 50_000 });
    writeFileSync(join(outDir, 'home.json'), JSON.stringify(ready, null, 2));
    if (!ready.pass) throw new Error(`original ${o.task} fixture did not reach Home`);
    await probeParallaxMcp(staged.bin, project, env, outDir, o.task);
    const probe = async (name, command, expected, match) => {
      const argv = ['sandbox', '-P', ':workspace', '-C', project, '--', ...command];
      const start = performance.now();
      let response;
      try { response = { exitCode: 0, ...await execute(bin, argv, { cwd: project, env, timeout: 40_000 }) }; }
      catch (error) { response = { exitCode: error.code ?? null, stdout: error.stdout, stderr: error.stderr }; }
      writeFileSync(join(outDir, name + '.json'), JSON.stringify({ bin, argv, wallMs: performance.now() - start, ...response }, null, 2));
      if (!expected(response.exitCode) || (match && !match.test(response.stdout + '\n' + response.stderr))) throw new Error(`failed A3 sandbox probe: ${name}`);
    };
    await probe('direct-simctl', ['/usr/bin/xcrun', 'simctl', 'list', 'devices', 'booted', '-j'], code => Number.isInteger(code) && code !== 0, /CoreSimulatorService|device set/);
    await probe('package-write', ['/bin/sh', '-c', 'printf test >> "$1"', 'sh', staged.bin], code => Number.isInteger(code) && code !== 0, /Operation not permitted|Permission denied/);
    const relaunch = await launchToHome(axe, allSeeds(), { attempts: 1, timeoutMs: 50_000 });
    if (!relaunch.pass) throw new Error(`${o.task} fixture did not return to Home before independent check`);
    const check = await checker(axe, { timeoutMs: 6000 }).run(keyOf(o.task).check);
    writeFileSync(join(outDir, 'check.json'), JSON.stringify(check, null, 2));
    assertBrokenFixtureCheck(o.task, check);
    const crashesAfter = crashCount();
    writeFileSync(join(outDir, 'crashes.json'), JSON.stringify({ before: crashesBefore, after: crashesAfter }, null, 2));
    if (crashesAfter !== crashesBefore) throw new Error(`new simulator crash reports during preflight: ${crashesBefore} -> ${crashesAfter}`);
  } finally {
    const cleanup = await Promise.allSettled([metro?.stop(), api?.stop()]);
    const failed = cleanup.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
  console.log(`${o.task} A3 Parallax MCP preflight passed without model calls`);
}

async function verifyG5Verifier(o) {
  if (o.udid !== APPROVED_UDID) throw new Error(`UDID must equal ${APPROVED_UDID}`);
  const axeVersion = checkerAxeVersion();
  if (simulatorState(APPROVED_UDID)?.state !== 'Booted' || bootedOthers(APPROVED_UDID).length ||
      deviceHubPids().length || Object.keys(injectedEnv(APPROVED_UDID)).length) throw new Error('dedicated simulator must be booted and clean');
  const preflights = join(PILOT_DIR, 'preflight');
  mkdirSync(preflights, { recursive: true });
  const outDir = mkdtempSync(join(preflights, 'G5-verifier-'));
  console.log(`G5 verifier artifacts in ${outDir}`);
  const project = join(outDir, 'project');
  const axe = axeDriver3(APPROVED_UDID);
  const crashesBefore = crashCount();
  let api, metro;
  try {
    reset('G5', project);
    api = await startApi(outDir);
    metro = await startMetro(project, outDir);
    const readyBroken = await launchToHome(axe, allSeeds(), { attempts: 1, timeoutMs: 50_000 });
    if (!readyBroken.pass) throw new Error('broken G5 fixture did not reach Home');
    const brokenCheck = await checker(axe, { timeoutMs: 6000 }).run(keyOf('G5').check);
    writeFileSync(join(outDir, 'check-broken.json'), JSON.stringify(brokenCheck, null, 2));
    assertBrokenFixtureCheck('G5', brokenCheck);
    // Apply the known fix to the scratch copy only (original G5 overlay untouched).
    copyFileSync(join(here, '..', 'r3-codex', 'app', 'src', 'products', 'catalog.ts'), join(project, 'src', 'products', 'catalog.ts'));
    const readyFixed = await launchToHome(axe, allSeeds(), { attempts: 1, timeoutMs: 50_000 });
    if (!readyFixed.pass) throw new Error('fixed G5 scratch copy did not reach Home');
    const fixedCheck = await checker(axe, { timeoutMs: 6000 }).run(keyOf('G5').check);
    writeFileSync(join(outDir, 'check-fixed.json'), JSON.stringify(fixedCheck, null, 2));
    if (!fixedCheck.pass) throw new Error(`independent checker rejected fixed G5 scratch copy: ${JSON.stringify(fixedCheck)}`);
    const crashesAfter = crashCount();
    const summary = { task: 'G5', axeVersion, udid: APPROVED_UDID, brokenPass: brokenCheck.pass, fixedPass: fixedCheck.pass, crashReports: { before: crashesBefore, after: crashesAfter }, outDir };
    writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
    if (crashesAfter !== crashesBefore) throw new Error(`new crash reports: ${crashesBefore} -> ${crashesAfter}`);
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    const cleanup = await Promise.allSettled([metro?.stop(), api?.stop()]);
    const failed = cleanup.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
}

function dtuhiddActive() {
  const r = spawnSync('xcrun', ['simctl', 'spawn', APPROVED_UDID, 'notifyutil', '-g', 'com.apple.coredevice.dtuhidd.active'], { encoding: 'utf8', timeout: 10_000 });
  return r.stdout?.trim() ?? '';
}

function verifyPinnedArgent(bin) {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 10_000 });
  if (r.status !== 0 || r.stdout.trim() !== ARGENT_VERSION) throw new Error(`Argent must report pinned version ${ARGENT_VERSION} (got: ${r.stdout.trim()})`);
  return r.stdout.trim();
}

const statusJson = (bin, env) => {
  const r = spawnSync(bin, ['server', 'status', '--json'], { encoding: 'utf8', timeout: 15_000, env });
  try { return JSON.parse(r.stdout); } catch { return { exit: r.status, stdout: r.stdout, stderr: r.stderr }; }
};

/** A process and every descendant, read with ps by pid (nothing is killed). */
export function processTree(rootPid, psText) {
  const rows = psText.split('\n').slice(1).map(l => l.match(/^\s*(\d+)\s+(\d+)\s+(.{24})\s+(.*)$/)).filter(Boolean)
    .map(m => ({ pid: Number(m[1]), ppid: Number(m[2]), started: m[3].trim(), command: m[4].slice(0, 300) }));
  const keep = new Set([rootPid]);
  for (let grew = true; grew;) { grew = false; for (const r of rows) if (keep.has(r.ppid) && !keep.has(r.pid)) { keep.add(r.pid); grew = true; } }
  return rows.filter(r => keep.has(r.pid));
}

// Codex starts `argent mcp` with HOME = the run's CODEX_HOME, so it does not find the tool-server of `argent server start` (its state is
// in the real home's .argent) and spawns its own ("autospawn", state in CODEX_HOME/.argent, idle timeout 30 min). That one outlives
// the run and injects into the simulator at its next boot (found 2026-11-29). After each run it is recorded and stopped by its pid.
const pinnedToolServer = bin => join(resolve(bin, '..', '..', '@swmansion', 'argent'), 'dist', 'tool-server.cjs');
export function toolServersOf(bundle, psText) {
  return psText.split('\n').map(l => l.match(/^\s*(\d+)\s+(.*)$/)).filter(m => m && m[2].includes(bundle)).map(m => ({ pid: Number(m[1]), command: m[2].slice(0, 300) }));
}
const liveToolServers = bin => toolServersOf(pinnedToolServer(bin), spawnSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8', timeout: 10_000 }).stdout ?? '');

function stopAutospawned(bin, runHome, outDir) {
  const dir = join(runHome, '.argent');
  const states = existsSync(dir) ? readdirSync(dir).filter(f => /^tool-server.*\.json$/.test(f)).map(f => JSON.parse(readFileSync(join(dir, f), 'utf8'))) : [];
  const stopped = [];
  const ps = spawnSync('ps', ['-axo', 'pid=,ppid=,lstart=,command='], { encoding: 'utf8', timeout: 10_000 }).stdout ?? '';
  for (const s of states) {
    const alive = liveToolServers(bin).some(p => p.pid === s.pid);
    // its processes (a simulator-server with its start time) before it is stopped: was one up at the agent's first tool call?
    const tree = alive ? processTree(s.pid, `PID PPID STARTED COMMAND\n${ps}`) : [];
    if (alive) { try { process.kill(s.pid, 'SIGTERM'); } catch {} }
    stopped.push({ pid: s.pid, port: s.port, startedAt: s.startedAt, managed: s.managed, version: s.version, aliveAtEnd: alive, processes: tree });
  }
  let left = liveToolServers(bin);
  for (const end = Date.now() + 3000; left.length && Date.now() < end; left = liveToolServers(bin)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  writeFileSync(join(outDir, 'argent-autospawn.json'), JSON.stringify({ at: new Date().toISOString(), states: stopped, toolServersLeft: left }, null, 2));
  return left;
}

/** R3c: the agent used our tool-server: one state in CODEX_HOME/.argent (ours, managed "cli"), no autospawn, one live pinned server. */
export function warmVerdict({ statusPid, states, live }) {
  const autospawn = states.filter(s => s.managed === 'autospawn').map(s => s.pid);
  const pass = Boolean(statusPid) && states.length === 1 && states[0].pid === statusPid && states[0].managed === 'cli' &&
    autospawn.length === 0 && live.length === 1 && live[0].pid === statusPid;
  return { pass, statusPid, statePids: states.map(s => ({ pid: s.pid, managed: s.managed })), autospawn, livePids: live.map(p => p.pid) };
}

function startArgentServer(bin, outDir, { home = null } = {}) {
  // R3c: started with the HOME the agent's `argent mcp` gets (CODEX_HOME), so its state is where that one looks ($HOME/.argent)
  const env = home ? { ...process.env, HOME: home } : undefined;
  const opts = extra => ({ encoding: 'utf8', env, ...extra });
  // Was a tool-server already running before this run's start (`--force` would replace it)?
  writeFileSync(join(outDir, 'argent-server-before.json'), JSON.stringify({ at: new Date().toISOString(), home, status: statusJson(bin, env) }, null, 2));
  const start = spawnSync(bin, ['server', 'start', '--detach', '--force'], opts({ timeout: 30_000 }));
  if (start.status !== 0) throw new Error(`argent server start failed: ${start.stderr || start.stdout}`);
  const status = spawnSync(bin, ['server', 'status'], opts({ timeout: 15_000 }));
  const statusText = `${status.stdout ?? ''}\n${status.stderr ?? ''}`.trim();
  if (status.status !== 0 || !/running|health:\s*ok|process:\s*alive/i.test(statusText)) {
    spawnSync(bin, ['server', 'stop'], opts({ timeout: 15_000 }));
    throw new Error(`argent server status not running: ${statusText}`);
  }
  // warm as in R1 (Błażej, 2026-11-12): one screenshot through the server, so its simulator-server is up before the clock
  let warmShot = null;
  if (home) {
    const t0 = Date.now();
    const shot = spawnSync(bin, ['run', 'screenshot', '--udid', APPROVED_UDID, '--out', join(outDir, 'warm-screenshot.png')], opts({ cwd: outDir, timeout: 120_000 }));
    warmShot = { exit: shot.status, ms: Date.now() - t0, stdout: (shot.stdout ?? '').slice(0, 400), stderr: (shot.stderr ?? '').slice(0, 400) };
    if (shot.status !== 0) { spawnSync(bin, ['server', 'stop'], opts({ timeout: 15_000 })); throw new Error(`argent warm screenshot failed: ${shot.stderr || shot.stdout}`); }
  }
  writeFileSync(join(outDir, 'argent-server-start.json'), JSON.stringify({ at: new Date().toISOString(), home, startStdout: start.stdout, statusText, warmShot }, null, 2));
  const pid = Number(statusJson(bin, env).pid) || null;
  return {
    pid,
    // R3c: did the agent use this server? Read before stop.
    warmCheck() {
      const dir = home ? join(home, '.argent') : null;
      const states = dir && existsSync(dir) ? readdirSync(dir).filter(f => /^tool-server.*\.json$/.test(f)).map(f => JSON.parse(readFileSync(join(dir, f), 'utf8'))) : [];
      const verdict = { at: new Date().toISOString(), ...warmVerdict({ statusPid: pid, states, live: liveToolServers(bin) }) };
      writeFileSync(join(outDir, 'argent-warm-check.json'), JSON.stringify(verdict, null, 2));
      return verdict;
    },
    // the tool-server's own processes (its simulator-server among them, if one is up) at a moment of the run
    snapshot(label) {
      const ps = spawnSync('ps', ['-axo', 'pid=,ppid=,lstart=,command='], { encoding: 'utf8', timeout: 10_000 }).stdout ?? '';
      const tree = pid ? processTree(pid, `PID PPID STARTED COMMAND\n${ps}`) : [];
      writeFileSync(join(outDir, `argent-processes-${label}.json`), JSON.stringify({ at: new Date().toISOString(), toolServerPid: pid, processes: tree }, null, 2));
    },
    stop() {
      const stop = spawnSync(bin, ['server', 'stop'], opts({ timeout: 15_000 }));
      writeFileSync(join(outDir, 'argent-server-stop.json'), JSON.stringify({ at: new Date().toISOString(), status: stop.status, stdout: stop.stdout, stderr: stop.stderr }, null, 2));
      for (const k of ['DYLD_INSERT_LIBRARIES', 'NATIVE_DEVTOOLS_IOS_CDP_SOCKET']) {
        spawnSync('xcrun', ['simctl', 'spawn', APPROVED_UDID, 'launchctl', 'unsetenv', k], { encoding: 'utf8', timeout: 10_000 });
      }
    },
  };
}

async function probeArgentMcp(bin, cwd, env, outDir) {
  const child = spawn(bin, ['mcp'], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', d => { stderr += d.toString(); });
  let buf = '';
  let nextId = 0;
  const pending = new Map();
  child.stdout.on('data', d => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id != null && pending.has(msg.id)) {
          const { resolve: res, reject: rej, timer } = pending.get(msg.id);
          clearTimeout(timer);
          pending.delete(msg.id);
          if (msg.error) rej(new Error(JSON.stringify(msg.error)));
          else res(msg.result);
        }
      } catch {}
    }
  });
  const call = (method, params = {}, timeoutMs = 25_000) => new Promise((res, rej) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); rej(new Error(`Argent MCP ${method} timed out`)); }, timeoutMs);
    pending.set(id, { resolve: res, reject: rej, timer });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  try {
    const init = await call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'r3-a2-preflight', version: '1' } });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    const list = await call('tools/list', {});
    const toolNames = (list?.tools ?? []).map(t => t.name);
    for (const req of ['gesture-tap', 'gesture-swipe', 'describe']) {
      if (!toolNames.includes(req)) throw new Error(`Argent MCP missing expected tool ${req}`);
    }
    const textOf = res => (Array.isArray(res?.content) ? res.content.map(c => c.text ?? '').join('\n') : JSON.stringify(res));
    const desc = await call('tools/call', { name: 'describe', arguments: { udid: APPROVED_UDID } });
    if (desc?.isError) throw new Error(`Argent describe failed: ${textOf(desc)}`);
    const report = { serverInfo: init?.serverInfo ?? null, toolCount: toolNames.length, sampleTools: toolNames.slice(0, 20), describeSample: textOf(desc).slice(0, 600) };
    writeFileSync(join(outDir, 'argent-mcp-probe.json'), JSON.stringify(report, null, 2));
    return report;
  } finally {
    child.kill('SIGTERM');
    await new Promise(r => (child.exitCode !== null ? r() : child.once('exit', r)));
    if (stderr) writeFileSync(join(outDir, 'argent-mcp-stderr.log'), stderr);
  }
}

async function verifyShell(o) {
  if (!ELIGIBLE_TASKS.includes(o.task) || o.arm !== 'A0' || o.udid !== APPROVED_UDID || !o.codexBin) {
    throw new Error('--verify-shell needs G5|G7 and A0, the dedicated UDID, and --codex-bin');
  }
  const bin = resolve(o.codexBin);
  verifyPinnedCodex(bin);
  const axeVersion = checkerAxeVersion();
  if (simulatorState(APPROVED_UDID)?.state !== 'Booted' || bootedOthers(APPROVED_UDID).length ||
      deviceHubPids().length || Object.keys(injectedEnv(APPROVED_UDID)).length) throw new Error('dedicated simulator must be booted and clean');
  const preflights = join(PILOT_DIR, 'preflight');
  mkdirSync(preflights, { recursive: true });
  const outDir = mkdtempSync(join(preflights, `${o.task}-A0-`));
  console.log(`Preflight artifacts in ${outDir}`);
  const project = join(outDir, 'project');
  const home = join(outDir, 'codex');
  mkdirSync(home, { mode: 0o700 });
  writeFileSync(join(home, 'config.toml'), BASE_CONFIG);
  const gitGuard = verifyGitGuardRules(bin, writeBenchRules(home));
  writeFileSync(join(outDir, 'git-guard.json'), JSON.stringify(gitGuard, null, 2));
  const env = envFor(home, project);
  const mcpCheck = spawnSync(bin, ['mcp', 'list', '--json'], { cwd: home, env, encoding: 'utf8', timeout: 10_000 });
  if (mcpCheck.status !== 0 || JSON.parse(mcpCheck.stdout).length !== 0) throw new Error(`A0 must have 0 MCP servers: ${mcpCheck.stdout}`);
  writeFileSync(join(outDir, 'preflight-config.json'), JSON.stringify({ task: o.task, arm: 'A0', codexPin, axeVersion, udid: APPROVED_UDID, sandbox: ':workspace' }, null, 2));
  const axe = axeDriver3(APPROVED_UDID);
  const crashesBefore = crashCount();
  let api, metro, relay;
  try {
    reset(o.task, project);
    api = await startApi(outDir);
    metro = await startMetro(project, outDir);
    const ready = await launchToHome(axe, allSeeds(), { attempts: 1, timeoutMs: 50_000 });
    writeFileSync(join(outDir, 'home.json'), JSON.stringify(ready, null, 2));
    if (!ready.pass) throw new Error(`original ${o.task} fixture did not reach Home`);
    relay = startShellRelay({ axeBin: PINNED_AXE_BIN, project, outDir, env });
    const probe = async (name, command, expected, match) => {
      const argv = ['sandbox', '-P', ':workspace', '-C', project, '--', ...command];
      const start = performance.now();
      let response;
      try { response = { exitCode: 0, ...await execute(bin, argv, { cwd: project, env, timeout: 45_000 }) }; }
      catch (error) { response = { exitCode: error.code ?? null, stdout: error.stdout, stderr: error.stderr }; }
      writeFileSync(join(outDir, name + '.json'), JSON.stringify({ bin, argv, wallMs: performance.now() - start, ...response }, null, 2));
      if (!expected(response.exitCode) || (match && !match.test(response.stdout + '\n' + response.stderr))) throw new Error(`failed A0 probe: ${name}`);
    };
    const ok = c => c === 0;
    const reject = c => c === 2;
    await probe('no-agent-device-on-path', ['/bin/sh', '-c', 'command -v agent-device || command -v argent'], c => c !== 0);
    await probe('axe-version', ['/bin/zsh', '-c', 'axe --version'], ok, /2\.0\.4/);
    await probe('axe-describe-ui', ['/bin/zsh', '-c', 'axe describe-ui'], ok, /home\\?\/products/);
    await probe('axe-tap-products', ['/bin/zsh', '-c', 'axe tap --id home/products'], ok);
    await probe('axe-foreign-udid', ['/bin/zsh', '-c', 'axe describe-ui --udid 00000000-0000-0000-0000-000000000000'], reject, /unsupported udid/);
    await probe('simctl-list', ['/bin/zsh', '-c', 'simctl list devices booted'], ok, new RegExp(APPROVED_UDID));
    await probe('simctl-boot-denied', ['/bin/zsh', '-c', 'simctl boot 00000000-0000-0000-0000-000000000000'], reject, /unsupported simctl command boot/);
    await probe('direct-simctl', ['/usr/bin/xcrun', 'simctl', 'list', 'devices', 'booted', '-j'], c => Number.isInteger(c) && c !== 0, /CoreSimulatorService|device set/);
    await probe('trace-write', ['/bin/sh', '-c', 'printf test >> "$1"', 'sh', relay.axeTrace], c => Number.isInteger(c) && c !== 0, /Operation not permitted|Permission denied/);
    const relaunch = await launchToHome(axe, allSeeds(), { attempts: 1, timeoutMs: 50_000 });
    if (!relaunch.pass) throw new Error(`${o.task} fixture did not return to Home before independent check`);
    const check = await checker(axe, { timeoutMs: 6000 }).run(keyOf(o.task).check);
    writeFileSync(join(outDir, 'check.json'), JSON.stringify(check, null, 2));
    assertBrokenFixtureCheck(o.task, check);
    const crashesAfter = crashCount();
    writeFileSync(join(outDir, 'crashes.json'), JSON.stringify({ before: crashesBefore, after: crashesAfter }, null, 2));
    if (crashesAfter !== crashesBefore) throw new Error(`new crash reports during A0 preflight: ${crashesBefore} -> ${crashesAfter}`);
  } finally {
    const cleanup = await Promise.allSettled([relay?.stop(), metro?.stop(), api?.stop()]);
    const failed = cleanup.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
  console.log(`${o.task} A0 shell relay preflight passed without model calls`);
}

async function verifyArgent(o) {
  if (!ELIGIBLE_TASKS.includes(o.task) || o.arm !== 'A2' || o.udid !== APPROVED_UDID || !o.codexBin || !o.argentBin) {
    throw new Error('--verify-argent needs G5|G7 and A2, the dedicated UDID, --codex-bin and --argent-bin');
  }
  const bin = resolve(o.codexBin);
  const argentBin = resolve(o.argentBin);
  verifyPinnedCodex(bin);
  const argentVersion = verifyPinnedArgent(argentBin);
  const axeVersion = checkerAxeVersion();
  const kbSource = inputSource();
  const kbLatin = latinLayout(kbSource);
  const dtuhidd = dtuhiddActive();
  if (simulatorState(APPROVED_UDID)?.state !== 'Booted' || bootedOthers(APPROVED_UDID).length ||
      deviceHubPids().length || Object.keys(injectedEnv(APPROVED_UDID)).length) throw new Error('dedicated simulator must be booted and clean');
  const preflights = join(PILOT_DIR, 'preflight');
  mkdirSync(preflights, { recursive: true });
  const outDir = mkdtempSync(join(preflights, `${o.task}-A2-`));
  console.log(`Preflight artifacts in ${outDir}`);
  const project = join(outDir, 'project');
  const home = join(outDir, 'codex');
  mkdirSync(home, { mode: 0o700 });
  if (SIM_DEVICE_SET) ensureSimDeviceSet(home);
  writeFileSync(join(home, 'config.toml'), argentConfig(argentBin));
  const gitGuard = verifyGitGuardRules(bin, writeBenchRules(home));
  writeFileSync(join(outDir, 'git-guard.json'), JSON.stringify(gitGuard, null, 2));
  if (existsSync(R3_A2_SKILLS)) cpSync(R3_A2_SKILLS, join(home, 'skills'), { recursive: true });
  const env = envFor(home, project);
  const mcpCheck = spawnSync(bin, ['mcp', 'list', '--json'], { cwd: home, env, encoding: 'utf8', timeout: 10_000 });
  if (mcpCheck.status !== 0) throw new Error(`codex mcp list failed: ${mcpCheck.stderr}`);
  const servers = JSON.parse(mcpCheck.stdout);
  if (JSON.stringify(servers.map(s => s.name).sort()) !== JSON.stringify(['argent'])) throw new Error(`unexpected Codex MCP servers for A2: ${mcpCheck.stdout}`);
  writeFileSync(join(outDir, 'codex-mcp-list.json'), mcpCheck.stdout);
  writeFileSync(join(outDir, 'preflight-config.json'), JSON.stringify({ task: o.task, arm: 'A2', codexPin, argentVersion, axeVersion, udid: APPROVED_UDID, inputSource: kbSource, latinLayout: kbLatin, dtuhidd }, null, 2));
  if (!kbLatin) console.warn(`WARNING: host macOS keyboard layout is ${kbSource} (not ABC/US); live A2 runs will refuse until switched to ABC/US`);
  const axe = axeDriver3(APPROVED_UDID);
  const crashesBefore = crashCount();
  let api, metro, argentSrv;
  try {
    reset(o.task, project);
    api = await startApi(outDir);
    metro = await startMetro(project, outDir);
    const ready = await launchToHome(axe, allSeeds(), { attempts: 1, timeoutMs: 50_000 });
    writeFileSync(join(outDir, 'home.json'), JSON.stringify(ready, null, 2));
    if (!ready.pass) throw new Error(`original ${o.task} fixture did not reach Home`);
    argentSrv = startArgentServer(argentBin, outDir, { home: A2_WARM ? home : null });
    await probeArgentMcp(argentBin, project, env, outDir);
    if (A2_WARM && !argentSrv.warmCheck().pass) throw new Error('A2 preflight: the MCP probe did not use the warm tool-server (see argent-warm-check.json)');
    const probe = async (name, command, expected, match) => {
      const argv = ['sandbox', '-P', ':workspace', '-C', project, '--', ...command];
      const start = performance.now();
      let response;
      try { response = { exitCode: 0, ...await execute(bin, argv, { cwd: project, env, timeout: 40_000 }) }; }
      catch (error) { response = { exitCode: error.code ?? null, stdout: error.stdout, stderr: error.stderr }; }
      writeFileSync(join(outDir, name + '.json'), JSON.stringify({ bin, argv, wallMs: performance.now() - start, ...response }, null, 2));
      if (!expected(response.exitCode) || (match && !match.test(response.stdout + '\n' + response.stderr))) throw new Error(`failed A2 sandbox probe: ${name}`);
    };
    await probe('direct-simctl', ['/usr/bin/xcrun', 'simctl', 'list', 'devices', 'booted', '-j'], c => Number.isInteger(c) && c !== 0, /CoreSimulatorService|device set/);
    await probe('package-write', ['/bin/sh', '-c', 'printf test >> "$1"', 'sh', argentBin], c => Number.isInteger(c) && c !== 0, /Operation not permitted|Permission denied/);
    const relaunch = await launchToHome(axe, allSeeds(), { attempts: 1, timeoutMs: 50_000 });
    if (!relaunch.pass) throw new Error(`${o.task} fixture did not return to Home before independent check`);
    const check = await checker(axe, { timeoutMs: 6000 }).run(keyOf(o.task).check);
    writeFileSync(join(outDir, 'check.json'), JSON.stringify(check, null, 2));
    assertBrokenFixtureCheck(o.task, check);
    const crashesAfter = crashCount();
    writeFileSync(join(outDir, 'crashes.json'), JSON.stringify({ before: crashesBefore, after: crashesAfter }, null, 2));
    if (crashesAfter !== crashesBefore) throw new Error(`new crash reports during A2 preflight: ${crashesBefore} -> ${crashesAfter}`);
  } finally {
    try { argentSrv?.stop(); } catch {}
    try { stopAutospawned(argentBin, home, outDir); } catch {}
    const cleanup = await Promise.allSettled([metro?.stop(), api?.stop()]);
    if (Object.keys(injectedEnv(APPROVED_UDID)).length) rebootSimulator(APPROVED_UDID);
    const failed = cleanup.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
  console.log(`${o.task} A2 Argent MCP preflight passed without model calls (latinLayout=${kbLatin}, inputSource=${kbSource})`);
}

function crashCount() {
  const dir = join(homedir(), 'Library', 'Logs', 'DiagnosticReports');
  if (!existsSync(dir)) return 0;
  const names = spawnSync('find', [dir, '-maxdepth', '2', '-type', 'f'], { encoding: 'utf8' }).stdout.split('\n');
  return names.filter(f => /backboardd|springboard/i.test(f)).length;
}

function promptFor(task, device, arm, { agentDeviceBin = null } = {}) {
  const tool = arm === 'A0'
    ? ' For simulator interaction use the axe and simctl commands on PATH; they target the benchmark simulator.'
    : arm === 'A1'
      ? ` For simulator interaction invoke the pinned agent-device CLI directly by its exact path: ${agentDeviceBin} (pass --platform ios --udid ${APPROVED_UDID}, for example: ${agentDeviceBin} open com.benchshop.r1 --platform ios --udid ${APPROVED_UDID} --foreground). Do not call bare "agent-device" on PATH.`
      : '';
  const key = keyOf(task);
  return `A user reported a bug in this React Native app: "${key.symptom}"\n\nThe app (bundle id com.benchshop.r1) is running on the iOS simulator "${device.name}" (UDID ${APPROVED_UDID}); Metro serves it from this folder on port 8096, and its API runs on http://127.0.0.1:8797. Use the available tools.${tool} Find the cause and fix it in the code, then check the fix in the running app. When done, briefly say what caused the bug and what you changed.`;
}

export function resolveRunFlags({ counted, flags, timedOut, foreignBootedAfter, crashBefore, crashAfter }) {
  if (!counted) return { pilot: true, counts: false };
  const clean = (flags?.length ?? 0) === 0 && !timedOut && foreignBootedAfter === 0 && crashAfter === crashBefore;
  return { pilot: false, counts: clean };
}

export async function runCell(o, { counted = false } = {}) {
  const problems = validatePilotOptions(o);
  if (problems.length) throw new Error(problems.join('\n'));
  if (!ELIGIBLE_TASKS.includes(o.task) || !ARMS.includes(o.arm)) throw new Error(`execution is disabled: ${LIVE_EXECUTION_BLOCKERS.join('; ')}`);
  if (!existsSync(CUTOFF_FILE)) throw new Error('cutoff.json is missing; run requires a verified cutoff');
  const cutoff = JSON.parse(readFileSync(CUTOFF_FILE, 'utf8'));
  const requiredStatuses = counted ? ['COUNTED_READY'] : ['PILOT_READY', 'COUNTED_READY'];
  if (!requiredStatuses.includes(cutoff.status)) throw new Error(`cutoff.json status is ${cutoff.status}; expected ${requiredStatuses.join(' or ')}`);
  if (cutoff.packages?.['@swmansion/argent']?.version !== ARGENT_VERSION) throw new Error(`${CUTOFF_FILE} does not pin Argent ${ARGENT_VERSION}`);
  if (cutoff.packages?.['agent-device']?.version !== AGENT_DEVICE_VERSION) throw new Error(`${CUTOFF_FILE} does not pin agent-device ${AGENT_DEVICE_VERSION}`);
  if (!existsSync(o.codexBin)) throw new Error('pinned Codex executable is missing');
  verifyPinnedCodex(resolve(o.codexBin));
  if (o.arm === 'A1') {
    if (!existsSync(o.agentDeviceBin)) throw new Error('pinned agent-device executable is missing');
    verifyPinnedAgentDevice(resolve(o.agentDeviceBin));
  }
  if (o.arm === 'A2') {
    if (!existsSync(o.argentBin)) throw new Error('pinned Argent executable is missing');
    verifyPinnedArgent(resolve(o.argentBin));
    const kb = inputSource();
    if (!latinLayout(kb)) throw new Error(`A2 requires ABC/US host keyboard layout (current: ${kb})`);
  }
  if (o.arm === 'A3' && !existsSync(o.parallaxArchive)) throw new Error('pinned Parallax MCP archive is missing');
  const homeTemplate = authHome(o.codexHome);
  if (process.env.OPENAI_API_KEY || process.env.CODEX_API_KEY) throw new Error('API key environment variables are forbidden; this runner is subscription-only');
  const axeVersion = checkerAxeVersion();

  const device = simulatorState(APPROVED_UDID);
  if (!device) throw new Error(`approved simulator not found: ${APPROVED_UDID}`);
  if (bootedOthers(APPROVED_UDID).length) throw new Error('another simulator is booted; refusing the run');
  if (deviceHubPids().length) throw new Error("Xcode Device Hub is running; refusing without closing it");
  if (Object.keys(injectedEnv(APPROVED_UDID)).length) throw new Error('approved simulator has an injected launch environment');
  const argentPinned = cutoff.packages?.['@swmansion/argent']?.bin;
  if (argentPinned && liveToolServers(argentPinned).length) throw new Error(`a pinned Argent tool-server is still running: ${JSON.stringify(liveToolServers(argentPinned))}`);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = join(RESULTS_DIR, resultFolder(stamp, o.task, o.arm, o.n));
  const runDir = join(outDir, 'project');
  mkdirSync(outDir, { recursive: true });
  const parallax = o.arm === 'A3' ? stageParallaxPackage({ archive: resolve(o.parallaxArchive), outDir }) : null;
  const argentBin = o.arm === 'A2' ? resolve(o.argentBin) : null;
  const agentDeviceBin = o.arm === 'A1' ? resolve(o.agentDeviceBin) : null;
  const agentDeviceStateDir = o.arm === 'A1' ? join(outDir, 'agent-device-state') : null;
  const runHome = createRunHome(homeTemplate, o.arm, { parallax, argentBin, agentDeviceBin });
  let api, metro, recorder, agent, adWarm, shellRelay, argentSrv;
  const before = crashCount();
  try {
    const route = verifyCodexRoute(resolve(o.codexBin), o.arm, runHome);
    const gitGuard = verifyGitGuardRules(resolve(o.codexBin), join(runHome, 'rules', 'bench.rules'), { agentDeviceBin });
    writeFileSync(join(outDir, 'codex-route.json'), JSON.stringify({
      ...route,
      gitGuard: gitGuard.passed,
      checkerAxeVersion: axeVersion,
      ...(agentDeviceBin ? { agentDeviceVersion: AGENT_DEVICE_VERSION, agentDeviceBin, agentDeviceSkill: resolveA1SkillDir(), agentDeviceStateDir } : {}),
      ...(parallax ? { parallaxVersion: parallax.version, parallaxArchiveSha512: parallax.sha512 } : {}),
      ...(argentBin ? { argentVersion: ARGENT_VERSION, argentBin } : {}),
    }, null, 2));
    rebootSimulator(APPROVED_UDID);
    reset(o.task, runDir);
    api = await startApi(outDir);
    metro = await startMetro(runDir, outDir);
    const axe = axeDriver3(APPROVED_UDID);
    const ready = await launchToHome(axe, allSeeds());
    if (!ready.pass) throw new Error(`app did not reach Home: ${JSON.stringify(ready.log)}`);
    if (o.arm === 'A2') argentSrv = startArgentServer(argentBin, outDir, { home: A2_WARM ? runHome : null });
    const env = envFor(runHome, runDir, { agentDeviceStateDir });
    if (o.arm === 'A1') adWarm = warmStartAgentDevice(agentDeviceBin, agentDeviceStateDir, outDir, env);
    recorder = recordScreen(APPROVED_UDID, join(outDir, 'screen.mp4'));
    if (o.arm === 'A0') shellRelay = startShellRelay({ axeBin: PINNED_AXE_BIN, project: runDir, outDir, env });
    const common = codexCommonArgs();
    argentSrv?.snapshot('before-turn');
    agent = startCodex({ bin: resolve(o.codexBin), common, cwd: runDir, env, outDir, minutes: 15 });
    const exit = await agent.turn(promptFor(o.task, device, o.arm, { agentDeviceBin }));
    const end = await agent.end();
    agent = null;
    argentSrv?.snapshot('after-turn');
    const warm = A2_WARM && argentSrv ? argentSrv.warmCheck() : null;
    await shellRelay?.stop();
    adWarm?.stop(); adWarm = null;
    argentSrv?.stop(); argentSrv = null;
    if (argentBin) stopAutospawned(argentBin, runHome, outDir);
    await recorder.stop(); recorder = null;
    const foreignBootedAfter = bootedOthers(APPROVED_UDID).length;
    // A Device Hub that appeared during the run was opened by the agent's tool (none ran before it, checked above). As in R1's run-cell:
    // the fix is checked with real touches, so it is quit (that shuts the simulator down), the simulator booted again and the app
    // brought to Home; the agent's own run already happened under it, and the result says so.
    const deviceHubOpened = deviceHubPids().length > 0;
    const inputFlag = spawnSync('xcrun', ['simctl', 'spawn', APPROVED_UDID, 'notifyutil', '-g', 'com.apple.coredevice.dtuhidd.active'], { encoding: 'utf8' }).stdout.trim();
    if (deviceHubOpened) {
      const others = bootedOthers(APPROVED_UDID);
      if (others.length) throw new Error(`Device Hub was opened during the run and other simulators are booted (${others.join(', ')}): close it by hand`);
      quitDeviceHub();
      await new Promise(r => setTimeout(r, 3000));
      rebootSimulator(APPROVED_UDID);
      const back = await launchToHome(axe, allSeeds());
      if (!back.pass) throw new Error(`app did not reach Home after Device Hub was quit: ${JSON.stringify(back.log)}`);
    }
    const check = await checker(axe, { timeoutMs: 4000 }).run(keyOf(o.task).check);
    writeFileSync(join(outDir, 'check.json'), JSON.stringify(check, null, 2));
    const text = readFileSync(join(outDir, 'transcript.jsonl'), 'utf8');
    const price = {
      perMillion: cutoff.model?.pricePerMillionUsd,
      source: cutoff.model?.priceSource,
    };
    const scored = scoreCodexRun({ text, key: keyOf(o.task), fixed: check.pass, price, arm: o.arm });
    const after = crashCount();
    const runFlags = resolveRunFlags({ counted, flags: [...scored.flags, ...(warm && !warm.pass ? ['a2-warm-check-failed'] : [])], timedOut: end.timedOut, foreignBootedAfter, crashBefore: before, crashAfter: after });
    const result = {
      task: o.task, arm: o.arm, armName: { A0: 'shell only (AXe)', A1: 'agent-device', A2: 'Argent', A3: 'Parallax' }[o.arm],
      agent: 'codex', model: MODEL, reasoningEffort: REASONING_EFFORT, n: o.n,
      cutoff, device: { ...device, udid: APPROVED_UDID }, exitCode: end.code, timedOut: end.timedOut,
      completed: exit?.type === 'turn.completed', check: check.pass, ...scored,
      ...runFlags,
      ...(o.arm === 'A0' ? { shellTransport: 'per-run filesystem relay (axe 2.0.4 + scoped simctl)' } : {}),
      ...(o.arm === 'A1' ? { agentDeviceTransport: `direct host CLI via Codex prefix_rule (agent-device ${AGENT_DEVICE_VERSION} + official skill + warm start)`, agentDeviceBin } : {}),
      ...(o.arm === 'A2' ? { argentTransport: A2_WARM ? 'pinned local stdio MCP server using a warm tool-server (started with HOME = CODEX_HOME, status + one screenshot before the clock)' : 'pinned local stdio MCP server; its own tool-server autospawned inside the turn (argent server start ran with another HOME)', a2Warm: warm } : {}),
      deviceHubOpened, inputFlagAfterRun: inputFlag,
      ...(o.arm === 'A3' ? { parallaxTransport: 'pinned local stdio MCP server', parallaxArchiveSha512: parallax.sha512 } : {}),
      foreignBootedAfter,
      versions: Object.fromEntries(['agent-device', '@swmansion/argent', '@parallax-rn/mcp'].map(p => [p, cutoff.packages?.[p]?.version ?? null])),
      codexVersion: cutoff.packages?.['@openai/codex']?.version ?? null,
      crashReports: { before, after },
      outDir,
    };
    writeFileSync(join(outDir, 'result.json'), JSON.stringify(result, null, 2));
    return result;
  } finally {
    try {
      if (agent) await agent.end();
    } finally {
      try { adWarm?.stop(); } catch {}
      try { argentSrv?.stop(); } catch {}
      if (argentBin && !existsSync(join(outDir, 'argent-autospawn.json'))) { try { stopAutospawned(argentBin, runHome, outDir); } catch {} }
      const cleanup = await Promise.allSettled([shellRelay?.stop(), recorder?.stop(), metro?.stop(), api?.stop()]);
      if (o.arm === 'A1' || (o.arm === 'A2' && Object.keys(injectedEnv(APPROVED_UDID)).length)) rebootSimulator(APPROVED_UDID);
      rmSync(runHome, { recursive: true, force: true });
      const failed = cleanup.find(result => result.status === 'rejected');
      if (failed) throw failed.reason;
    }
  }
}

async function runPilot(o) {
  return runCell(o, { counted: false });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const o = parseOptions(process.argv.slice(2));
  if (o.plan) {
    console.log(JSON.stringify(plan(o), null, 2));
  } else if (o.verifyGitGuard && !o.pilotRun) {
    try {
      if (!o.codexBin) throw new Error('--verify-git-guard requires --codex-bin');
      const bin = resolve(o.codexBin);
      verifyPinnedCodex(bin);
      const tmp = mkdtempSync(join(tmpdir(), 'r3-git-guard-'));
      try { console.log(JSON.stringify(verifyGitGuardRules(bin, writeBenchRules(tmp)), null, 2)); }
      finally { rmSync(tmp, { recursive: true, force: true }); }
    } catch (error) { console.error(error.message); process.exitCode = 1; }
  } else if (o.verifyG5Verifier && !o.pilotRun) {
    verifyG5Verifier(o).catch(error => { console.error(error.message); process.exitCode = 1; });
  } else if (o.verifyShell && !o.pilotRun) {
    verifyShell(o).catch(error => { console.error(error.message); process.exitCode = 1; });
  } else if (o.verifyRelay && !o.pilotRun) {
    verifyRelay(o).catch(error => { console.error(error.message); process.exitCode = 1; });
  } else if (o.verifyArgent && !o.pilotRun) {
    verifyArgent(o).catch(error => { console.error(error.message); process.exitCode = 1; });
  } else if (o.verifyParallax && !o.pilotRun) {
    verifyParallax(o).catch(error => { console.error(error.message); process.exitCode = 1; });
  } else if (o.verifyAuth && !o.pilotRun) {
    try { console.log(JSON.stringify(verifyAuth(o), null, 2)); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
  } else if (!o.pilotRun) {
    console.error('refusing: use --plan, --verify-git-guard, --verify-g5-verifier, --verify-shell, --verify-relay, --verify-argent, --verify-parallax, --verify-auth, or --pilot-run');
    process.exit(2);
  } else {
    runPilot(o).then(r => console.log(`pilot ${r.task} ${r.arm}: fixed=${r.fixed} outcome=${r.outcome} counts=false`)).catch(e => {
      console.error(e.message ?? e);
      process.exit(1);
    });
  }
}
