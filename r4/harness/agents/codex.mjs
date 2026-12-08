// R4's Codex adapter: a fresh CODEX_HOME per run (the subscription's auth.json copied from ~/.codex, never an API key), config.toml with
// only the arm's MCP server, the git ban as an execpolicy rule (checked with `codex execpolicy check` before every run), the R2 JSONL
// reader and R3's flags. A0 reaches the simulator through R3's filesystem relay (axe and scoped simctl), because the sandbox blocks
// CoreSimulator. Unlike R3 the sandbox has network access: the task's API is on localhost and Claude Code's shell can reach it too.
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { codexCalls, parseCodex, startCodex } from '../../r2/lib/codex.mjs';
import { extractAgentDeviceCliCalls, isolationFlagsForArm } from '../../r3-codex/adapter.mjs';
import { benchRulesFor, verifyGitGuardRules } from '../../r3-codex/pilot-runner.mjs';
import { startShellRelay } from '../../r3-codex/shell-relay.mjs';
import { ensureSimDeviceSet } from '../../r1/run-cell.mjs';
import { armSkills, estimateUsd, usageWindows, EXPECTED_SERVERS, LIMIT_TEXT, NOTE_NAMES } from '../bench.mjs';

export { EXPECTED_SERVERS };

export const NAME = 'codex';
const BASE_CONFIG = [
  'forced_login_method = "chatgpt"',
  'cli_auth_credentials_store = "file"',
  'allow_login_shell = false',
  'web_search = "disabled"',
  '[sandbox_workspace_write]',
  'network_access = true',
  '[features]',
  'apps = false',
  'plugins = false',
  'hooks = false',
  'skip_host_skill_discovery = true',
].join('\n');

/** config.toml of an arm (pure). kit: the run's pinned tools ({ parallax, argent }). */
export function configToml(arm, kit, metroUrl) {
  if (arm === 'A2') return [BASE_CONFIG, '', '[mcp_servers.argent]', `command = ${JSON.stringify(kit.argent.bin)}`, 'args = ["mcp"]', 'default_tools_approval_mode = "approve"', ''].join('\n');
  if (arm !== 'A3') return `${BASE_CONFIG}\n`;
  const parallax = kit.parallax;
  return [BASE_CONFIG, '', '[mcp_servers.parallax]', `command = ${JSON.stringify(process.execPath)}`, `args = [${JSON.stringify(parallax.bin)}, "--metro-url", ${JSON.stringify(metroUrl)}]`,
    'env_vars = ["PARALLAX_RUN_DIR", "PARALLAX_METRO_URL"]', 'default_tools_approval_mode = "approve"', ''].join('\n');
}

/** The exec options of the turn (pure). */
export const execArgs = ({ model, effort }) => ['--model', model, '--config', `model_reasoning_effort="${effort}"`, '--sandbox', 'workspace-write', '--skip-git-repo-check', '-c', 'approval_policy="never"'];

/** Checks the run's home before the turn: version, ChatGPT login, the arm's MCP servers and the git ban. */
function verifyHome(bin, version, arm, home, env, agentDeviceBin) {
  const invoke = a => spawnSync(bin, a, { cwd: home, env, encoding: 'utf8', timeout: 15_000 });
  const v = invoke(['--version']).stdout.trim();
  if (v !== `codex-cli ${version}`) throw new Error(`Codex reports ${v}, the cutoff pins ${version}`);
  const login = invoke(['login', 'status']);
  if (login.status !== 0 || !/Logged in using ChatGPT/.test(`${login.stdout}${login.stderr}`)) throw new Error('the run home is not logged in with ChatGPT');
  const servers = JSON.parse(invoke(['mcp', 'list', '--json']).stdout).map(s => s.name).sort();
  if (JSON.stringify(servers) !== JSON.stringify(EXPECTED_SERVERS[arm])) throw new Error(`Codex sees MCP servers ${servers.join(',') || 'none'} in ${arm}`);
  const gitGuard = verifyGitGuardRules(bin, join(home, 'rules', 'bench.rules'), { agentDeviceBin });
  return { version: v, login: 'ChatGPT', mcpServers: servers, gitGuard: gitGuard.passed };
}

/** One run of Codex. Writes transcript.jsonl, agent-stderr.log, command.json, codex-route.json (and the relay's logs in A0). */
export async function launch({ pin, opts, arm, runDir, outDir, text, kit, env: baseEnv, minutes, metroUrl, axeBin, hooks }) {
  // A1: the pinned agent-device binary is allowed on the host by an execpolicy prefix_rule (R3's route); nothing else is.
  const agentDeviceBin = arm === 'A1' ? kit.agentDevice.bin : null;
  const auth = join(homedir(), '.codex', 'auth.json');
  if (!existsSync(auth)) throw new Error('~/.codex/auth.json is missing (log in to Codex with ChatGPT first)');
  const home = mkdtempSync(join(tmpdir(), 'r4-codex-'));
  let relay = null;
  try {
    copyFileSync(auth, join(home, 'auth.json'));
    chmodSync(join(home, 'auth.json'), 0o600);
    mkdirSync(join(home, 'rules'), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, 'rules', 'bench.rules'), benchRulesFor({ agentDeviceBin }), { mode: 0o600 });
    writeFileSync(join(home, 'config.toml'), configToml(arm, kit, metroUrl));
    for (const [dir, name] of armSkills(arm, kit)) cpSync(dir, join(home, 'skills', name), { recursive: true });
    ensureSimDeviceSet(home);
    const env = { ...baseEnv, HOME: home, CODEX_HOME: home, PARALLAX_RUN_DIR: join(outDir, 'pxrun'), PARALLAX_METRO_URL: metroUrl };
    writeFileSync(join(outDir, 'codex-route.json'), JSON.stringify(verifyHome(pin.bin, pin.version, arm, home, env, agentDeviceBin), null, 2));
    if (arm === 'A0') relay = startShellRelay({ axeBin, project: runDir, outDir, env });
    const common = execArgs(opts);
    writeFileSync(join(outDir, 'command.json'), JSON.stringify({ bin: pin.bin, args: ['exec', '--json', ...common, '-'], stdin: '<prompt>' }, null, 2));
    await hooks.beforeTurn(env, home);
    const agent = startCodex({ bin: pin.bin, common, cwd: runDir, env, outDir, minutes });
    let end;
    try {
      await agent.turn(text);
    } finally {
      end = await agent.end();
      await hooks.afterTurn();
    }
    // Codex's own session log (rollout) carries the subscription's windows (rate_limits); kept before the home is removed.
    const rollouts = existsSync(join(home, 'sessions')) ? readdirSync(join(home, 'sessions'), { recursive: true }).filter(f => /rollout-.*\.jsonl$/.test(f)) : [];
    if (rollouts.length) writeFileSync(join(outDir, 'codex-session.jsonl'), rollouts.map(f => readFileSync(join(home, 'sessions', f), 'utf8')).join(''));
    if (existsSync(join(home, '.argent'))) cpSync(join(home, '.argent'), join(outDir, 'argent-home'), { recursive: true, filter: s => !/\/tmp(\/|$)/.test(s) });
    return { code: end.code, timedOut: end.timedOut };
  } finally {
    await relay?.stop();
    rmSync(home, { recursive: true, force: true });
  }
}

/** The subscription's windows from Codex's session log (rate_limits: primary 5 hours, secondary 7 days, percent used). */
export function sessionUsage(sessionText) {
  const find = o => (o && typeof o === 'object' ? (o.rate_limits ?? Object.values(o).map(find).find(Boolean)) : null);
  const readings = [];
  for (const line of String(sessionText ?? '').split('\n')) {
    let rl;
    try { rl = find(JSON.parse(line)); } catch { continue; }
    // the account's own Codex limit (other limit_ids are per-model or other products)
    if (rl?.primary && (rl.limit_id ?? 'codex') === 'codex') readings.push({ [rl.primary.window_minutes === 300 ? 'five_hour' : `${rl.primary.window_minutes}min`]: rl.primary.used_percent, ...(rl.secondary ? { [rl.secondary.window_minutes === 10080 ? 'seven_day' : `${rl.secondary.window_minutes}min`]: rl.secondary.used_percent } : {}) });
  }
  return usageWindows(readings);
}

/** The common record of a run (the same fields as the Claude adapter's). Codex prints no cost: only the estimate. */
export function parse(text, price, { arm = null, sessionText = '' } = {}) {
  const t = parseCodex(text, null);
  // A1: a look at the device through the pinned agent-device CLI after the last edit counts as a check (R3's rule for Codex's A1).
  const lastEdit = t.edits.at(-1)?.t;
  if (arm === 'A1' && lastEdit != null && extractAgentDeviceCliCalls(text).some(c => c.startedAt > lastEdit && c.status === 0 && ['snapshot', 'screenshot', 'appstate', 'get', 'is', 'wait', 'open'].includes(c.command))) t.checkedAfterEdit = true;
  const tokens = { input: t.tokens.input, cacheRead: t.tokens.cacheRead, cacheCreate: t.tokens.cacheCreate, output: t.tokens.output, reasoning: t.tokens.reasoning };
  const failed = text.split('\n').map(l => { try { return JSON.parse(JSON.parse(l).line); } catch { return null; } }).filter(e => e && (e.type === 'turn.failed' || e.type === 'error'));
  const limit = failed.map(e => JSON.stringify(e)).find(s => LIMIT_TEXT.test(s)) ?? null;
  const servers = [...new Set(codexCalls(text).map(c => /^mcp__([^_]+(?:-[^_]+)*)__/.exec(c.name)?.[1]).filter(Boolean))].map(name => ({ name, status: 'called' }));
  return {
    agentVersion: null, modelSeen: null, mcpServers: servers,
    finalText: t.finalText, isError: t.isError, durationMs: t.durationMs, toolCalls: t.toolCalls, byTool: t.byTool, edits: t.edits,
    checkedAfterEdit: t.checkedAfterEdit, tokens, estimateUsd: estimateUsd(tokens, price), reportedUsd: null,
    limitHit: Boolean(limit), limitText: limit ? limit.slice(0, 400) : null, usage: sessionUsage(sessionText), transcript: t,
  };
}

/** The MCP tool calls of a run in order (the per-run record of what the agent called on the arm's server). */
export const mcpCalls = text => codexCalls(text).filter(c => c.name.startsWith('mcp__')).map(c => ({ t: c.t, tool: c.name, error: c.error, input: c.input }));

/** R3's Codex flags (git, a server outside the arm, subagents, web search, scratchpad paths) and a note name in the agent's own call. */
export function flags(text, arm) {
  const notes = codexCalls(text).flatMap((c, i) => {
    const input = JSON.stringify(c.input ?? {});
    return NOTE_NAMES.filter(n => input.includes(n)).map(n => ({ call: i, kind: 'note', name: n, excerpt: `${c.name} ${input.slice(0, 200)}` }));
  });
  return [...isolationFlagsForArm(text, arm), ...notes];
}
