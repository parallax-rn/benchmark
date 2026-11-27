// Codex-only adapter for an R3 extension. Historical R3 files remain unchanged.
// It reuses the tested R2 Codex exec JSONL reader and presents tool calls to
// the existing R3 gesture scorer in the Claude-shaped form that scorer reads.
import { codexEvents, codexCalls, parseCodex } from '../r2/lib/codex.mjs';
import { gestureMetrics, LONG_PRESS_MS } from './lib/gestures.mjs';
import { score } from '../r1/lib/score.mjs';
import { scan } from '../r1/lib/scan-transcript.mjs';

export const RUNNER = 'codex';
export const MODEL = 'gpt-6-luna';
export const REASONING_EFFORT = 'medium';
export const PILOT_CELLS = Object.freeze(['G2', 'G7']);
export const COUNTED_TASKS = Object.freeze(['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'C1', 'B4']);
export const ARMS = Object.freeze(['A0', 'A1', 'A2', 'A3']);
export const RESULTS_DIR = 'r3-codex/results';

export function countedCellCount(tasks = COUNTED_TASKS, arms = ARMS, runs = 3) {
  return tasks.reduce((n, task) => n + arms.length * (task === 'C1' || task === 'B4' ? 1 : runs), 0);
}

export function pilotRunCount(arms = ARMS) {
  return PILOT_CELLS.length * arms.length;
}

export function resultFolder(stamp, task, arm, n) {
  return `${stamp}-${task}-${arm}-${RUNNER}-n${n}`;
}

function contentText(result) {
  if (typeof result === 'string') return result;
  if (result == null) return '';
  if (Array.isArray(result.content)) return result.content.map(c => c.text ?? JSON.stringify(c)).join('\n');
  return JSON.stringify(result);
}

function cliGestureInput(command, args) {
  if (command === 'scroll') return {};
  const valueFlags = new Set(['--platform', '--udid', '--state-dir', '--session', '--depth', '-d', '--scope', '-s', '--settle-quiet', '--timeout', '--count', '--hold-ms', '--interval-ms', '--pause-ms', '--pattern', '--pointer-count', '--until', '--max-passes', '--pixels', '--duration-ms']);
  const pos = [];
  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (tok.startsWith('-') && !/^-\d+(?:\.\d+)?$/.test(tok)) {
      if (!tok.includes('=') && valueFlags.has(tok)) i++;
      continue;
    }
    pos.push(tok);
  }
  const point = (x, y) => /^-?\d+(?:\.\d+)?$/.test(x) && /^-?\d+(?:\.\d+)?$/.test(y) ? { x: Number(x), y: Number(y) } : null;
  const [a, b, c] = pos;
  if (command === 'swipe') return { from: point(a, b) };
  if (command === 'gesture') {
    const origin = a === 'fling' || a === 'pinch' || a === 'rotate' ? point(c, pos[3]) : point(b, c);
    return { kind: a, origin, ...(a === 'drag' ? { source: b, destination: c } : {}) };
  }
  if (['press', 'click', 'longpress'].includes(command)) {
    return point(a, b) ?? (a?.startsWith('@') ? { ref: a } : { selector: a });
  }
  return {};
}

function shellWords(cmd) {
  const out = [];
  const re = /"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(cmd)) !== null) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

export function extractAgentDeviceCliCalls(text) {
  const completed = new Map();
  for (const { t, e } of codexEvents(text)) {
    if (e.type === 'item.completed' && e.item?.id) completed.set(e.item.id, { t, item: e.item });
  }
  const calls = [];
  for (const call of codexCalls(text)) {
    if (call.name !== 'Bash') continue;
    const id = String(call.id).split(':')[0];
    const item = completed.get(id)?.item;
    let raw = String(call.input?.command ?? '').trim();
    const wrap = /^(?:\/bin\/)?(?:z|ba)?sh\s+-[a-z]*c\s+(['"])([\s\S]*)\1$/.exec(raw);
    if (wrap) raw = wrap[2].trim();
    const words = shellWords(raw);
    const idx = words.findIndex(w => /(?:^|\/)agent-device$/.test(w));
    if (idx < 0 || idx + 1 >= words.length) continue;
    const command = words[idx + 1];
    const args = words.slice(idx + 2);
    const stdout = String(item?.aggregated_output ?? '');
    calls.push({
      command,
      args,
      status: typeof item?.exit_code === 'number' ? item.exit_code : (call.error ? 1 : 0),
      stdout,
      stderr: '',
      startedAt: call.t ?? 0,
      finishedAt: call.doneT ?? completed.get(id)?.t ?? call.t ?? 0,
    });
  }
  return calls;
}

/**
 * Adapt Codex exec JSONL to the narrow transcript shape consumed by R3's
 * gesture scorer. We retain only completed tool items; the authoritative raw
 * Codex transcript should always be archived beside this derived stream.
 */
export function codexGestureTranscript(text, cliCalls = []) {
  const completed = new Map();
  for (const { t, e } of codexEvents(text)) {
    if (e.type === 'item.completed' && e.item?.id) completed.set(e.item.id, { t, item: e.item });
  }
  const rows = [];
  for (const call of codexCalls(text)) {
    const id = String(call.id).split(':')[0];
    const item = completed.get(id)?.item;
    let name = call.name;
    let input = call.input;
    let output = '';
    if (item?.type === 'mcp_tool_call') output = contentText(item.result);
    else if (item?.type === 'command_execution') output = String(item.aggregated_output ?? '');
    const tResult = call.doneT ?? completed.get(id)?.t ?? call.t;
    rows.push({ t: call.t, event: { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } } });
    rows.push({ t: tResult, event: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: call.error === true, content: output }] } } });
  }
  for (const [i, { command, args, status, stdout, stderr, startedAt, finishedAt }] of cliCalls.entries()) {
    const id = `agent-device-cli-${i}`;
    const holdMs = Number(args[args.indexOf('--hold-ms') + 1]);
    const tool = ['press', 'click'].includes(command) && args.includes('--hold-ms') && holdMs >= LONG_PRESS_MS ? 'longpress' : command;
    const output = `${stdout}\n${stderr}`;
    const unchanged = /(?:^|[\s,{])"?movement"?\s*:\s*"?unchanged\b/m.test(output);
    rows.push({ t: startedAt, event: { type: 'assistant', message: { content: [{ type: 'tool_use', id, name: `mcp__agent-device__${tool}`, input: cliGestureInput(tool, args) }] } } });
    rows.push({ t: finishedAt, event: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: status !== 0 || unchanged, content: output }] } } });
  }
  return rows.sort((a, b) => (a.t ?? 0) - (b.t ?? 0)).map(r => JSON.stringify({ t: r.t, line: JSON.stringify(r.event) })).join('\n');
}

/**
 * Normalize one Codex run. `fixed` must come from the independent AXe app
 * verifier after Codex exits; this function never infers a fix from tool output.
 */
export function scoreCodexRun({ text, key, fixed, price, arm, cliCalls = [] }) {
  if (!['A0', 'A1', 'A2', 'A3'].includes(arm)) throw new Error(`unknown R3 arm: ${arm}`);
  if (typeof fixed !== 'boolean') throw new Error('fixed must be the independent verifier boolean');
  const rates = price?.perMillion;
  if (!rates || !price?.source || ['input', 'cachedInput', 'cacheWrite', 'output'].some(k => !Number.isFinite(rates[k]) || rates[k] < 0))
    throw new Error('a source-backed Codex price record with all four token rates is required');
  // Keep the R2 token accounting, but apply the documented cache-write rate
  // separately; R2's older price schema treats cache writes as ordinary input.
  const transcript = parseCodex(text, null);
  transcript.costUsd = (
    transcript.tokens.input * rates.input +
    transcript.tokens.cacheRead * rates.cachedInput +
    transcript.tokens.cacheCreate * rates.cacheWrite +
    transcript.tokens.output * rates.output
  ) / 1e6;
  transcript.costSource = price.source;
  const effectiveCliCalls = arm === 'A1'
    ? (cliCalls.length > 0 ? cliCalls : extractAgentDeviceCliCalls(text))
    : [];
  const gestureText = codexGestureTranscript(text, effectiveCliCalls);
  const lastEdit = transcript.edits.at(-1)?.t;
  if (arm === 'A1' && lastEdit != null && effectiveCliCalls.some(call => call.startedAt > lastEdit && call.status === 0 &&
    ['snapshot', 'screenshot', 'appstate', 'get', 'is', 'wait', 'open'].includes(call.command))) transcript.checkedAfterEdit = true;
  const gestures = gestureMetrics(gestureText, key);
  const flags = isolationFlagsForArm(text, arm);
  return {
    agent: RUNNER,
    model: MODEL,
    reasoningEffort: REASONING_EFFORT,
    transcript,
    gestures,
    flags,
    ...score({ key, transcript, fixed, flags }),
    solvedWithoutGesture: fixed && gestures.gestureCalls === 0,
  };
}

const GIT_CMD = /(?:^|[\s;&|"'(`])(?:\/[^\s"'`]*\/)?git(?:\s|$)/;

/** Codex's MCP server names are compared with R3's one-server-per-arm matrix, plus git/scratchpad transcript scanning. */
export function isolationFlagsForArm(text, arm) {
  const expected = { A0: [], A1: [], A2: ['argent'], A3: ['parallax'] }[arm];
  const out = [];
  let sawBashGit = false;
  for (const call of codexCalls(text)) {
    const server = /^mcp__([^_]+(?:-[^_]+)*)__/.exec(call.name)?.[1];
    if (call.name.startsWith('collab:') || call.name === 'web_search') out.push({ kind: 'isolation', excerpt: `${call.name} in Codex run` });
    else if (call.name.startsWith('mcp__') && (!server || !expected.includes(server))) out.push({ kind: 'isolation', excerpt: `${call.name} outside ${arm}` });
    else if (call.name === 'Bash' && GIT_CMD.test(String(call.input?.command ?? ''))) {
      sawBashGit = true;
      out.push({ kind: 'git', excerpt: `git command in Codex run: ${String(call.input.command).slice(0, 140)}` });
    }
  }
  for (const f of scan(text)) {
    if (f.kind === 'git' && sawBashGit) continue;
    out.push(f);
  }
  return out;
}

