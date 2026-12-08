// R4's Claude Code adapter: launch argv, config isolation, MCP config, stream parser and flags. R1's isolation is reused unchanged
// (bench/r1/run-cell.mjs: HOME = agent-home, CLAUDE_CONFIG_DIR per run, the user's CLAUDE.md off, no auto update; the subscription's
// OAuth token from ROOT/claude-oauth-token, never an API key). The arm's MCP servers come from --mcp-config with --strict-mcp-config.
import { spawn } from 'node:child_process';
import { cpSync, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { agentEnv, agentInit, ensureSimDeviceSet, freshConfig, isolationFlags, keepFromConfig, projectInstructions, trustProject } from '../../r1/run-cell.mjs';
import { parseTranscript } from '../../r1/lib/transcript.mjs';
import { callsWithResults } from '../../r3/lib/gestures.mjs';
import { scan } from '../../../scripts/scan-transcript.mjs';
import { armSkills, estimateUsd, usageWindows, EXPECTED_SERVERS, LIMIT_TEXT, NOTE_NAMES, ROOT } from '../bench.mjs';

export { EXPECTED_SERVERS };

export const NAME = 'claude';
export const BASE_TOOLS = ['Read', 'Edit', 'Write', 'MultiEdit', 'Glob', 'Grep', 'Bash', 'TodoWrite', 'Skill'];
export const DENIED = ['Bash(git:*)', 'WebFetch', 'WebSearch'];

/** The MCP config of an arm (pure). kit: the run's pinned tools ({ parallax, argent }). */
export function mcpConfig(arm, kit, pxRunDir, metroUrl) {
  if (arm === 'A2') return { mcpServers: { argent: { command: kit.argent.bin, args: ['mcp'] } } };
  if (arm === 'A3') return { mcpServers: { parallax: { command: process.execPath, args: [kit.parallax.bin, '--metro-url', metroUrl], env: { PARALLAX_RUN_DIR: pxRunDir, PARALLAX_METRO_URL: metroUrl } } } };
  return { mcpServers: {} };
}
const SERVER_TOOLS = { A2: 'mcp__argent__*', A3: 'mcp__parallax__*' };

/** The command line (pure: the test and --plan read it). The account's synced Parallax skill is hidden outside A3, as in R3. */
export function args({ model, effort, budgetUsd }, arm, text, mcpFile, instructions) {
  return ['-p', text, ...(instructions ? ['--append-system-prompt', instructions] : []), '--output-format', 'stream-json', '--verbose', '--model', model,
    ...(effort ? ['--effort', effort] : []), '--permission-mode', 'dontAsk', '--max-budget-usd', String(budgetUsd), '--strict-mcp-config', '--mcp-config', mcpFile,
    ...(arm === 'A3' ? [] : ['--settings', JSON.stringify({ skillOverrides: { parallax: 'off' } })]),
    '--allowedTools', ...BASE_TOOLS, ...(SERVER_TOOLS[arm] ? [SERVER_TOOLS[arm]] : []), '--disallowedTools', ...DENIED, ...(arm === 'A3' ? [] : ['Skill(parallax)'])];
}

/** One run of Claude Code. Writes transcript.jsonl ({ t, line } per stream line), agent-stderr.log, command.json; keeps subagents and memory.
 * hooks.beforeTurn(env, home) runs right before the agent (the arm's warm start, with the agent's HOME), hooks.afterTurn() right after. */
export async function launch({ pin, opts, arm, runDir, outDir, text, kit, env: baseEnv, minutes, metroUrl, hooks }) {
  const token = readFileSync(join(ROOT, 'claude-oauth-token'), 'utf8').trim();
  const configDir = freshConfig(join(ROOT, 'arms', `R4-claude-${arm}`), join(ROOT, 'r4-config', 'claude'));
  for (const [dir, name] of armSkills(arm, kit)) cpSync(dir, join(configDir, 'skills', name), { recursive: true });
  trustProject(configDir, runDir);
  const mcpFile = join(outDir, 'mcp-config.json');
  writeFileSync(mcpFile, JSON.stringify(mcpConfig(arm, kit, join(outDir, 'pxrun'), metroUrl), null, 2));
  const instructions = projectInstructions(runDir);
  const argv = args(opts, arm, text, mcpFile, instructions);
  writeFileSync(join(outDir, 'command.json'), JSON.stringify({ bin: pin.bin, args: argv.map(a => (a === text ? '<prompt>' : a === instructions ? `<project instructions, ${a.length} chars>` : a)), configDir }, null, 2));
  // A fresh HOME per run (R4; R1 to R3 shared agent-home): a tool's state (Argent's .argent, agent-device's) never carries over, as in
  // Codex's fresh CODEX_HOME; its device set is linked to the user's, as R1's fix.
  const home = join(ROOT, 'r4-config', 'home');
  rmSync(home, { recursive: true, force: true });
  mkdirSync(home, { recursive: true });
  ensureSimDeviceSet(home);
  const env = { ...agentEnv(configDir, token, baseEnv), HOME: home };
  await hooks.beforeTurn(env, home);
  const run = await new Promise(resolve => {
    const child = spawn(pin.bin, argv, { cwd: runDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = createWriteStream(join(outDir, 'transcript.jsonl'));
    child.stderr.pipe(createWriteStream(join(outDir, 'agent-stderr.log')));
    let buf = '';
    child.stdout.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        out.write(JSON.stringify({ t: Date.now(), line: buf.slice(0, i) }) + '\n');
        buf = buf.slice(i + 1);
      }
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 10000).unref();
    }, minutes * 60000);
    child.on('exit', code => {
      clearTimeout(timer);
      if (buf) out.write(JSON.stringify({ t: Date.now(), line: buf }) + '\n');
      out.end(() => resolve({ code, timedOut }));
    });
  });
  await hooks.afterTurn();
  if (existsSync(join(home, '.argent'))) cpSync(join(home, '.argent'), join(outDir, 'argent-home'), { recursive: true, filter: s => !/\/tmp(\/|$)/.test(s) });
  const kept = keepFromConfig(configDir, outDir);
  rmSync(configDir, { recursive: true, force: true });
  return { ...run, kept };
}

/** The init line's MCP servers (name and status) and tool names: what the agent really connected to. */
export function initOf(text) {
  for (const raw of text.split('\n')) {
    try {
      const e = JSON.parse(JSON.parse(raw).line);
      if (e.type === 'system' && e.subtype === 'init') return { servers: (e.mcp_servers ?? []).map(s => ({ name: s.name, status: s.status })), tools: e.tools ?? [], model: e.model ?? null };
    } catch {}
  }
  return { servers: [], tools: [], model: null };
}

/** The common record of a run (the same fields as the Codex adapter's). */
export function parse(text, price) {
  const t = parseTranscript(text);
  const init = initOf(text);
  const events = text.split('\n').map(l => { try { return JSON.parse(JSON.parse(l).line); } catch { return null; } }).filter(Boolean);
  const result = events.findLast(e => e.type === 'result');
  const long = result?.modelUsage ? Object.values(result.modelUsage).reduce((n, m) => n + (m.cacheCreationEphemeral1hInputTokens ?? 0), 0) : result?.usage?.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const tokens = { input: t.tokens.input ?? 0, cacheRead: t.tokens.cacheRead ?? 0, cacheCreate: t.tokens.cacheCreate ?? 0, cacheCreate1h: long, output: t.tokens.output ?? 0 };
  // The subscription's windows as the stream reports them (rate_limit_event: utilization 0 to 1 per window).
  const usage = usageWindows(events.filter(e => e.type === 'rate_limit_event').map(e => Object.fromEntries(Object.entries(e.rate_limit_info?.unifiedWindows ?? {}).map(([k, w]) => [k, Math.round(w.utilization * 100)]))));
  const limitLine = text.split('\n').find(l => /rate_limit_event/.test(l) && /"status":\s*"(rejected|exceeded)"/.test(l)) ?? (t.isError && LIMIT_TEXT.test(t.finalText) ? t.finalText : null);
  return {
    agentVersion: agentInit(text).claudeCodeVersion, modelSeen: init.model, mcpServers: init.servers,
    finalText: t.finalText, isError: t.isError, durationMs: t.durationMs, toolCalls: t.toolCalls, byTool: t.byTool, edits: t.edits,
    checkedAfterEdit: t.checkedAfterEdit, tokens, estimateUsd: estimateUsd(tokens, price), reportedUsd: t.costUsd,
    limitHit: Boolean(limitLine), limitText: limitLine ? String(limitLine).slice(0, 400) : null, usage, transcript: t,
  };
}

/** The MCP tool calls of a run in order (the per-run record of what the agent called on the arm's server). */
export const mcpCalls = text => callsWithResults(text).filter(c => c.name.startsWith('mcp__')).map(c => ({ t: c.t, tool: c.name, error: c.error, input: c.input }));

/** The run's flags: git and scratchpad paths (scripts/scan-transcript.mjs), a note name in the agent's own call, R1's isolation flags, and
 * an MCP server other than the arm's. */
export function flags(text, arm) {
  const notes = callsWithResults(text).flatMap((c, i) => {
    const input = JSON.stringify(c.input ?? {});
    return NOTE_NAMES.filter(n => input.includes(n)).map(n => ({ call: i, kind: 'note', name: n, excerpt: `${c.name} ${input.slice(0, 200)}` }));
  });
  const servers = initOf(text).servers.map(s => s.name).sort();
  const wrongServers = JSON.stringify(servers) === JSON.stringify(EXPECTED_SERVERS[arm]) ? [] : [{ kind: 'isolation', excerpt: `MCP servers ${servers.join(',') || 'none'} in ${arm}` }];
  return [...scan(text), ...notes, ...isolationFlags(text, arm), ...wrongServers];
}
