// Benchmark R3 (plan 0042): where its runs live and how a run's folder is made. R1's base app and native build serve R3 unchanged
// (decision 2, React Native core gestures); a run's folder is R1's base, R1's app sources, R3's overlay (bench/r3/app), then one task's
// files: G1 to G7 from bench/r3/tasks, the controls C1 and B4 from bench/r1/bugs.
// A task (R3.1) is bench/r3/tasks/<G1..G7>/: files/ (the bug's overlay) and key.json, R1's key fields (symptom, cause, where, cause_terms,
// check, seed.asyncStorage) plus `targets`: [{ kinds, ids, labels, frames }] the elements a gesture of those kinds must start on, frames
// read once from the correct app (lib/gestures.mjs counts wrong-target actions against them). The check's steps are lib/steps.mjs's.
//   node bench/r3/bench.mjs reset <G1..G7|C1|B4|base> [--run <dir>]
// Never touches a simulator or Metro.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BENCH_ROOT } from '../../r1/bench.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
export const ROOT = BENCH_ROOT;
export const R3_DIR = join(ROOT, 'r3');
export const RESULTS_DIR = join(R3_DIR, 'results');
export const RUN_DIR = join(ROOT, 'r3-run');
const BASE = join(ROOT, 'r1-base');
const SHARED = ['node_modules', 'ios/Pods', 'ios/build'];
export const CONTROLS = ['C1', 'B4'];
export const isControl = t => CONTROLS.includes(t);

/** A task's own folder: R3's tasks here, the controls from R1. */
export const taskDir = id => (isControl(id) ? join(here, '..', '..', 'r1', 'bugs', id) : join(here, '..', 'tasks', id));
export const keyOf = id => JSON.parse(readFileSync(join(taskDir(id), 'key.json'), 'utf8'));
export const tasks = () => (existsSync(join(here, '..', 'tasks')) ? readdirSync(join(here, '..', 'tasks')).filter(d => existsSync(join(here, '..', 'tasks', d, 'key.json'))).sort() : []);
/** The device state every run gets: the union of the seeds of R3's tasks and its controls (R1's way: the same seed for every task and arm). */
export const allSeeds = () => Object.assign({}, ...[...tasks(), ...CONTROLS].map(id => keyOf(id).seed?.asyncStorage ?? {}));

/** The rsync steps of a reset, in order (pure; the test reads them). */
export function resetPlan(task, runDir = RUN_DIR, base = BASE) {
  const files = task === 'base' ? null : join(taskDir(task), 'files');
  const overlay = join(here, '..', 'app');
  return [
    ['rsync', ['-a', '--delete', ...SHARED.flatMap(p => ['--exclude', `/${p}`]), `${base}/`, `${runDir}/`]],
    ['rsync', ['-a', `${join(here, '..', '..', 'r1', 'app')}/`, `${runDir}/`]],
    ...(existsSync(overlay) ? [['rsync', ['-a', `${overlay}/`, `${runDir}/`]]] : []),
    ...(files ? [['rsync', ['-a', `${files}/`, `${runDir}/`]]] : []),
  ];
}

export function reset(task, runDir = RUN_DIR) {
  if (task !== 'base' && !existsSync(join(taskDir(task), 'files'))) throw new Error(`no task ${task}`);
  if (!existsSync(runDir)) spawnSync('cp', ['-cR', BASE, runDir], { stdio: 'inherit' });
  for (const [cmd, args] of resetPlan(task, runDir)) {
    const r = spawnSync(cmd, args, { stdio: ['ignore', process.stderr, process.stderr] });
    if (r.status !== 0) throw new Error(`${cmd} failed with ${r.status}`);
  }
  if (existsSync(join(runDir, '.git'))) throw new Error('the run folder has a .git');
  console.log(`${runDir} = base + R3 overlay + ${task}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = n => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : undefined);
  if (process.argv[2] === 'reset') reset(process.argv[3], resolve(arg('--run') ?? RUN_DIR));
  else {
    console.error('usage: bench.mjs reset <task> [--run <dir>]');
    process.exit(2);
  }
}
