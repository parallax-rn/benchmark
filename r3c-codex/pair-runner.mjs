// Matched block/pair runner for R3 Codex Luna batches (A0, A1, A2, A3 on G5 or G7).
// Supports both excluded pilots (--mode pilot, pilot=true, counts=false) and counted
// matched blocks (--mode counted, requires cutoff.json status COUNTED_READY).
// Captures account-before.json / account-after.json and cleans up staged auth in finally.
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPROVED_UDID, CUTOFF_FILE, PILOT_DIR, runCell } from './pilot-runner.mjs';

const ELIGIBLE_TASKS = ['G5', 'G7'];
const VALID_ARMS = new Set(['A0', 'A1', 'A2', 'A3']);
const PREFLIGHT_PY = '/private/tmp/parallax-benchmark-2026-11-23/r3-g7-a1-pilot.NCSFu3Zb/codex-preflight.py';

export function parsePairOptions(argv) {
  const value = key => (argv.includes(key) ? argv[argv.indexOf(key) + 1] : undefined);
  const armsArg = value('--arms') ?? value('--order') ?? 'A0,A1,A2,A3';
  return {
    plan: argv.includes('--plan'),
    runPair: argv.includes('--run-pair') || argv.includes('--run-block'),
    mode: value('--mode') ?? 'counted',
    task: value('--task'),
    n: Number(value('--n') ?? 1),
    arms: armsArg.split(',').map(s => s.trim()).filter(Boolean),
    udid: value('--udid'),
    codexBin: value('--codex-bin'),
    agentDeviceBin: value('--agent-device-bin'),
    argentBin: value('--argent-bin'),
    parallaxArchive: value('--parallax-archive'),
    evidenceDir: value('--evidence-dir'),
  };
}

export function validatePairOptions(o) {
  const problems = [];
  if (!ELIGIBLE_TASKS.includes(o.task)) problems.push('task must be G5 or G7');
  if (!['pilot', 'counted'].includes(o.mode)) problems.push('mode must be pilot or counted');
  if (!Number.isSafeInteger(o.n) || o.n < 1) problems.push('n must be a positive integer');
  if (!Array.isArray(o.arms) || o.arms.length === 0 || o.arms.some(a => !VALID_ARMS.has(a)) || new Set(o.arms).size !== o.arms.length) {
    problems.push('arms must be a non-empty unique list of A0, A1, A2, A3');
  }
  if (o.udid !== APPROVED_UDID) problems.push(`UDID must equal the dedicated simulator ${APPROVED_UDID}`);
  if (!o.codexBin) problems.push('run requires --codex-bin');
  if (o.arms?.includes('A1') && !o.agentDeviceBin) problems.push('A1 requires --agent-device-bin');
  if (o.arms?.includes('A2') && !o.argentBin) problems.push('A2 requires --argent-bin');
  if (o.arms?.includes('A3') && !o.parallaxArchive) problems.push('A3 requires --parallax-archive');
  return problems;
}

export function planPair(o) {
  const counted = o.mode === 'counted';
  return {
    mode: 'read-only-block-plan',
    runMode: o.mode,
    counted,
    requiredCutoffStatus: counted ? 'COUNTED_READY' : 'PILOT_READY|COUNTED_READY',
    cutoffFile: CUTOFF_FILE,
    task: o.task ?? null,
    n: o.n,
    arms: o.arms ?? [],
    approvedUdid: APPROVED_UDID,
    requestedUdid: o.udid ?? null,
    codexBin: o.codexBin ? resolve(o.codexBin) : null,
    agentDeviceBin: o.agentDeviceBin ? resolve(o.agentDeviceBin) : null,
    argentBin: o.argentBin ? resolve(o.argentBin) : null,
    parallaxArchive: o.parallaxArchive ? resolve(o.parallaxArchive) : null,
    evidenceDir: o.evidenceDir ? resolve(o.evidenceDir) : null,
    validationProblems: validatePairOptions(o),
  };
}

function captureAccount(codexBin, auditHome, evidenceDir, phase) {
  if (!existsSync(PREFLIGHT_PY)) return { status: 'unverified', reason: 'codex-preflight.py not found' };
  const r = spawnSync('python3', [PREFLIGHT_PY, codexBin, auditHome, evidenceDir, phase], { encoding: 'utf8', timeout: 30_000 });
  if (r.status !== 0) return { status: 'unverified', reason: (r.stderr || r.stdout || `exit ${r.status}`).trim() };
  return { status: 'captured', file: join(evidenceDir, `account-${phase}.json`) };
}

export async function runMatchedPair(o) {
  const problems = validatePairOptions(o);
  if (problems.length) throw new Error(problems.join('\n'));
  const counted = o.mode === 'counted';
  const evidenceDir = o.evidenceDir ? resolve(o.evidenceDir) : mkdtempSync(join(tmpdir(), `r3-block-${o.task}-n${o.n}-`));
  mkdirSync(evidenceDir, { recursive: true, mode: 0o700 });
  const authSource = join(homedir(), '.codex', 'auth.json');
  if (!existsSync(authSource)) throw new Error('~/.codex/auth.json is missing');

  const armsRoot = join(PILOT_DIR, 'arms', 'block');
  mkdirSync(armsRoot, { recursive: true, mode: 0o700 });
  const stagedAuth = mkdtempSync(join(armsRoot, 'codex-block-'));
  const auditHome = mkdtempSync(join(tmpdir(), 'r3-block-audit-'));
  try {
    copyFileSync(authSource, join(stagedAuth, 'auth.json'));
    chmodSync(join(stagedAuth, 'auth.json'), 0o600);
    copyFileSync(authSource, join(auditHome, 'auth.json'));
    chmodSync(join(auditHome, 'auth.json'), 0o600);
    writeFileSync(join(auditHome, 'config.toml'), [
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
    ].join('\n'));

    const beforeAccount = captureAccount(resolve(o.codexBin), auditHome, evidenceDir, 'before');
    const results = [];
    for (const arm of o.arms) {
      const r = await runCell({
        task: o.task,
        arm,
        udid: o.udid,
        n: o.n,
        codexBin: o.codexBin,
        codexHome: stagedAuth,
        agentDeviceBin: arm === 'A1' ? o.agentDeviceBin : undefined,
        argentBin: arm === 'A2' ? o.argentBin : undefined,
        parallaxArchive: arm === 'A3' ? o.parallaxArchive : undefined,
      }, { counted });
      results.push({ arm, task: r.task, n: r.n, fixed: r.fixed, outcome: r.outcome, pilot: r.pilot, counts: r.counts, flags: r.flags.length, crashReports: r.crashReports, outDir: r.outDir });
    }
    const afterAccount = captureAccount(resolve(o.codexBin), auditHome, evidenceDir, 'after');
    const summary = { mode: o.mode, task: o.task, n: o.n, arms: o.arms, beforeAccount, afterAccount, results };
    writeFileSync(join(evidenceDir, 'block-summary.json'), JSON.stringify(summary, null, 2));
    return summary;
  } finally {
    rmSync(stagedAuth, { recursive: true, force: true });
    rmSync(auditHome, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const o = parsePairOptions(process.argv.slice(2));
  if (o.plan) {
    console.log(JSON.stringify(planPair(o), null, 2));
  } else if (o.runPair) {
    runMatchedPair(o).then(s => console.log(JSON.stringify(s, null, 2))).catch(e => { console.error(e.message ?? e); process.exit(1); });
  } else {
    console.error('refusing: use --plan or --run-block / --run-pair');
    process.exit(2);
  }
}
