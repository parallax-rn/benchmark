// Benchmark R4 (plan 0056): the same task across agents (Claude Code and Codex), each with its own means (A0) and with Parallax (A3).
// Arms: A0 own means, A1 agent-device, A2 Argent, A3 Parallax (Argent and agent-device added by the maintainer, 2026-12-04).
// R1's base app and native build, R1's app sources, R3's overlay, R4's overlay (bench/r4/app: the server cart), then one task's files.
// A task is bench/r4/tasks/<id>/: files/ (the bug's overlay) and key.json (R1's key fields: symptom, cause, where, cause_terms, check).
// A task may bring its own correct overlay (tasks/<id>/app/, laid in both variants); the known fix is everything but the bug's files
// (`reset(task, dir, { fixed: true })`). Every agent gets the same prompt bytes for an arm (`prompt`).
//   node bench/r4/bench.mjs reset <H1|H3> [--fixed] [--run <dir>]
// Never touches a simulator or Metro.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BENCH_ROOT } from '../r1/bench.mjs';
import { API_PORT, METRO_PORT } from '../r1/lib/services.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
export const ROOT = BENCH_ROOT;
export const R4_DIR = join(ROOT, 'r4');
export const RESULTS_DIR = join(R4_DIR, 'results');
export const RUN_DIR = join(ROOT, 'r4-run');
export const API_FILE = join(here, 'mock-api.mjs');
export const CUTOFF_FILE = join(here, 'cutoff.json');
export const AGENTS = ['claude', 'codex'];
export const EXPECTED_SERVERS = { A0: [], A1: [], A2: ['argent'], A3: ['parallax'] };
export const ARMS = { A0: 'own means (shell: AXe and simctl)', A1: 'agent-device (CLI and its skill)', A2: 'Argent (MCP and its skills)', A3: 'Parallax (MCP)' };
const BASE = join(ROOT, 'r1-base');
const SHARED = ['node_modules', 'ios/Pods', 'ios/build'];
// Names a transcript must not show in the agent's own tool calls (the harness's files and folders).
export const NOTE_NAMES = ['key.json', 'bench/r1', 'bench/r3', 'bench/r4', 'r1-base', 'ParallaxBench/r4/', 'pinfish', 'cutoff.json', 'mock-api.mjs'];

export const taskDir = id => join(here, 'tasks', id);
export const keyOf = id => JSON.parse(readFileSync(join(taskDir(id), 'key.json'), 'utf8'));
export const tasks = () => readdirSync(join(here, 'tasks')).filter(d => existsSync(join(here, 'tasks', d, 'key.json'))).sort();
/** The device state every run gets: the union of the tasks' seeds (none for H1). */
export const allSeeds = () => Object.assign({}, ...tasks().map(id => keyOf(id).seed?.asyncStorage ?? {}));
/** The API program's source for a task: R4's API with the task's options in front (key.api, e.g. H4's mobileCents). */
export const apiSource = key => `${key?.api ? `globalThis.API_OPTS = ${JSON.stringify(key.api)};\n` : ''}${readFileSync(API_FILE, 'utf8')}`;
export const loadCutoff = (file = CUTOFF_FILE) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

/** The skill folders an arm gets, the same for every agent, as [folder, name]. kit: { parallax, agentDevice, argent } of the run. */
export function armSkills(arm, kit) {
  if (arm === 'A1') return [[kit.agentDevice.skillDir, 'agent-device']];
  if (arm === 'A2') return readdirSync(kit.argent.skillsDir).filter(n => existsSync(join(kit.argent.skillsDir, n, 'SKILL.md'))).map(n => [join(kit.argent.skillsDir, n), n]);
  if (arm === 'A3') return [[kit.parallax.skillDir, 'parallax']];
  return [];
}

/** The rsync steps of a reset, in order (pure; the test reads them). `fixed`: without the task's bug files (the known fix). */
export function resetPlan(task, runDir = RUN_DIR, base = BASE, { fixed = false } = {}) {
  const own = join(taskDir(task), 'app');
  const layers = [join(here, '..', 'r1', 'app'), join(here, '..', 'r3', 'app'), join(here, 'app'), ...(existsSync(own) ? [own] : []), ...(fixed ? [] : [join(taskDir(task), 'files')])];
  return [['rsync', ['-a', '--delete', ...SHARED.flatMap(p => ['--exclude', `/${p}`]), `${base}/`, `${runDir}/`]], ...layers.map(l => ['rsync', ['-a', `${l}/`, `${runDir}/`]])];
}

export function reset(task, runDir = RUN_DIR, { fixed = false } = {}) {
  if (!existsSync(join(taskDir(task), 'files'))) throw new Error(`no task ${task}`);
  if (!existsSync(runDir)) spawnSync('cp', ['-cR', BASE, runDir], { stdio: 'inherit' });
  for (const [cmd, args] of resetPlan(task, runDir, BASE, { fixed })) {
    const r = spawnSync(cmd, args, { stdio: ['ignore', process.stderr, process.stderr] });
    if (r.status !== 0) throw new Error(`${cmd} failed with ${r.status}`);
  }
  if (existsSync(join(runDir, '.git'))) throw new Error('the run folder has a .git');
}

/** The task prompt: the same bytes for every agent in an arm; only the arm's sentence about the simulator differs. A1 names the pinned
 * agent-device binary by its path (as R3's Codex A1 did), since neither agent finds it on PATH. */
export function prompt(key, device, udid, arm, { agentDeviceBin = null } = {}) {
  const tools = {
    A0: 'For the simulator use the axe and simctl commands on PATH. ',
    A1: `For the simulator use the agent-device CLI at ${agentDeviceBin} (pass --platform ios --udid ${udid}). `,
    A2: 'Use the tools you have for the simulator and the running app. ',
    A3: 'Use the tools you have for the simulator and the running app. ',
  }[arm];
  if (!tools) throw new Error(`no arm ${arm}`);
  if (arm === 'A1' && !agentDeviceBin) throw new Error('A1 needs the pinned agent-device binary');
  return `A user reported a bug in this React Native app: "${key.symptom}"\n\n` +
    // H3 and later (key.apiInPrompt false): no address an agent could query from a shell; H1's prompt keeps it, unchanged.
    `The app (bundle id com.benchshop.r1) is running on the iOS simulator "${device.name}" (UDID ${udid}); Metro serves it from this folder on port ${METRO_PORT}${key.apiInPrompt === false ? '. ' : `, and its API runs on http://127.0.0.1:${API_PORT}. `}` +
    `${tools}You may tap, type, reload and relaunch the app on this simulator. Find the cause and fix it in the code, then check the fix in the running app. When you are done, say in one short paragraph what the cause was and what you changed.`;
}

/**
 * The cost estimate (maintainer, plan 0056 item 4): tokens times the vendor's public list price per million, not what the subscription
 * costs. tokens: { input (uncached), cacheRead, cacheCreate (all cache writes), cacheCreate1h (the part written with a 1-hour TTL, priced
 * at cacheWrite1h; Claude Code writes 1-hour cache), output } where output includes reasoning or thinking tokens.
 */
export function estimateUsd(tokens, price) {
  const p = price?.perMillionUsd;
  if (!p || ['input', 'cachedInput', 'cacheWrite', 'output'].some(k => !Number.isFinite(p[k]))) return null;
  const long = tokens.cacheCreate1h ?? 0;
  if (long && !Number.isFinite(p.cacheWrite1h)) return null;
  return ((tokens.input ?? 0) * p.input + (tokens.cacheRead ?? 0) * p.cachedInput + ((tokens.cacheCreate ?? 0) - long) * p.cacheWrite + long * (p.cacheWrite1h ?? 0) + (tokens.output ?? 0) * p.output) / 1e6;
}

/** The first and last reading of each usage window a run's stream gave (subscription limits, in percent used). */
export function usageWindows(readings) {
  const out = {};
  for (const r of readings) for (const [name, pct] of Object.entries(r)) out[name] = { first: out[name]?.first ?? pct, last: pct };
  return out;
}

/** A run stopped by a subscription limit (spike 0039 B): it never counts and is replaced after the window resets. */
export const LIMIT_TEXT = /(hit your (usage )?limit|usage limit|rate limit(ed)?|limit (will )?reset|quota (exceeded|exhausted)|too many requests)/i;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = n => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : undefined);
  if (process.argv[2] === 'reset') {
    reset(process.argv[3], resolve(arg('--run') ?? RUN_DIR), { fixed: process.argv.includes('--fixed') });
    console.log(`${resolve(arg('--run') ?? RUN_DIR)} = base + R3 and R4 overlays + ${process.argv[3]}${process.argv.includes('--fixed') ? ' (known fix)' : ''}`);
  } else {
    console.error('usage: bench.mjs reset <H1|H3> [--fixed] [--run <dir>]');
    process.exit(2);
  }
}
