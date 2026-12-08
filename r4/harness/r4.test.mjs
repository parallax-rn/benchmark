import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { causeNamed } from '../r1/lib/score.mjs';
import * as claude from './agents/claude.mjs';
import * as codex from './agents/codex.mjs';
import { allSeeds, apiSource, armSkills, estimateUsd, keyOf, LIMIT_TEXT, prompt, resetPlan, taskDir, tasks } from './bench.mjs';
import { handle } from './mock-api.mjs';
import { agentPath, pinsOf, plan, stageParallax, validate } from './run.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const STEPS = ['open', 'tap', 'wait', 'expectVisible', 'expectText', 'expectTextMatches'];
const line = obj => JSON.stringify({ t: 1, line: JSON.stringify(obj) });

test('each task has a key whose cause names itself, a check of known steps, and bug files that replace files of its correct app without a hint', () => {
  assert.deepEqual(tasks(), ['H1', 'H3', 'H4']);
  for (const id of tasks()) {
    const k = keyOf(id);
    for (const f of ['symptom', 'cause', 'where', 'cause_terms', 'check']) assert.ok(k[f], `${id}: ${f}`);
    assert.ok(k.check.every(s => STEPS.includes(Object.keys(s)[0])), id);
    assert.ok(causeNamed(k.cause, k.cause_terms), id);
    const files = readdirSync(join(taskDir(id), 'files'), { recursive: true }).filter(f => /\.tsx?$/.test(f));
    assert.ok(files.length > 0);
    for (const f of files) {
      assert.ok(existsSync(join(taskDir(id), 'app', f)) || existsSync(join(here, 'app', f)), `${id}: ${f} replaces a file of the correct app`);
      assert.doesNotMatch(readFileSync(join(taskDir(id), 'files', f), 'utf8'), /\bbug\b|H\d|benchmark|R4|R3/i, `${id}: ${f}`);
    }
  }
  assert.deepEqual(readdirSync(join(taskDir('H1'), 'files'), { recursive: true }).filter(f => /\.tsx?$/.test(f)).sort(), ['src/api.ts', 'src/cart.ts']);
  assert.deepEqual(allSeeds(), {});
});

test("H4: the API sends the app (CFNetwork) the detail's price in minor units, curl the number, never cached; the bug reads it as is", async () => {
  globalThis.API_OPTS = { mobileCents: true };
  const { handle: h } = await import(`./mock-api.mjs?h4=${Date.now()}`);
  delete globalThis.API_OPTS;
  const server = createServer(h).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const get = ua => fetch(`http://127.0.0.1:${server.address().port}/products/p1`, { headers: ua ? { 'user-agent': ua } : {} });
  try {
    const app = await get('CompatB086/1 CFNetwork/3860.100.1 Darwin/25.0.0');
    assert.deepEqual((await app.json()).price, { amount: 3950, currency: 'USD' });
    assert.equal(app.headers.get('cache-control'), 'no-store');
    assert.equal((await (await get('curl/8.7.1')).json()).price, 39.5);
  } finally {
    server.close();
  }
  // without the option (H1, H3) the app gets the number too
  const s2 = createServer(handle).listen(0, '127.0.0.1');
  await new Promise(r => s2.once('listening', r));
  try {
    assert.equal((await (await fetch(`http://127.0.0.1:${s2.address().port}/products/p1`, { headers: { 'user-agent': 'X CFNetwork/1' } })).json()).price, 39.5);
  } finally {
    s2.close();
  }
  assert.equal(readFileSync(join(taskDir('H4'), 'files', 'src', 'api.ts'), 'utf8'), readFileSync(join(here, 'app', 'src', 'api.ts'), 'utf8'));
  assert.match(apiSource(keyOf('H4')), /^globalThis\.API_OPTS = \{"mobileCents":true\};\n/);
  assert.doesNotMatch(apiSource(keyOf('H1')), /API_OPTS = /);
  assert.doesNotMatch(prompt(keyOf('H4'), { name: 'x' }, 'U', 'A0'), /8797|127\.0\.0\.1|http|cents|amount/);
});

test("H3's bug is the cleanup that never calls the unsubscribe, and nothing else", () => {
  const a = readFileSync(join(taskDir('H3'), 'app', 'src', 'cartEvents.ts'), 'utf8');
  const b = readFileSync(join(taskDir('H3'), 'files', 'src', 'cartEvents.ts'), 'utf8');
  assert.equal(b, a.replace('    return () => off();', '    return () => {\n      off;\n    };'));
  assert.notEqual(a, b);
});

test('the bug differs from the known fix only in the response shape it reads', () => {
  const diff = f => {
    const a = readFileSync(join(here, 'app', f), 'utf8').split('\n');
    const b = readFileSync(join(taskDir('H1'), 'files', f), 'utf8').split('\n');
    assert.equal(a.length, b.length, f);
    return a.map((l, i) => [l, b[i]]).filter(([x, y]) => x !== y);
  };
  assert.deepEqual(diff('src/api.ts'), [['export type CartResponse = { data: { items: CartLine[] } };', 'export type CartResponse = { items: CartLine[] };']]);
  assert.deepEqual(diff('src/cart.ts'), [['    set({ items: toItems(r.body.data.items) });', '    set({ items: toItems(r.body.items ?? []) });']]);
});

test('a reset lays the base, R1, R3 and R4 apps, then the task; the known fix leaves the task out', () => {
  const src = steps => steps.slice(1).map(([, a]) => a.at(-2).replace(/\/$/, '').split('/bench/')[1]);
  assert.deepEqual(src(resetPlan('H1', '/run', '/base')), ['r1/app', 'r3/app', 'r4/app', 'r4/tasks/H1/files']);
  assert.deepEqual(src(resetPlan('H1', '/run', '/base', { fixed: true })), ['r1/app', 'r3/app', 'r4/app']);
  assert.deepEqual(src(resetPlan('H3', '/run', '/base')), ['r1/app', 'r3/app', 'r4/app', 'r4/tasks/H3/app', 'r4/tasks/H3/files']);
  assert.deepEqual(src(resetPlan('H3', '/run', '/base', { fixed: true })), ['r1/app', 'r3/app', 'r4/app', 'r4/tasks/H3/app']);
  assert.ok(resetPlan('H1', '/run', '/base')[0][1].includes('--delete'));
});

test("the API's POST /cart answers the whole cart under data, counts repeats, and refuses an unknown product", async () => {
  const server = createServer(handle).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = body => fetch(`${url}/cart`, { method: 'POST', body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json() }));
  try {
    assert.deepEqual(await post({ id: 'p1' }), { status: 200, body: { data: { items: [{ id: 'p1', name: 'Desk lamp', price: 39.5, qty: 1 }] } } });
    assert.deepEqual((await post({ id: 'p1' })).body.data.items[0].qty, 2);
    assert.equal((await post({ id: 'p99' })).status, 404);
    assert.equal((await fetch(`${url}/profile`)).status, 200);
  } finally {
    server.close();
  }
});

test('every agent gets the same prompt bytes in an arm; the arms differ only in the sentence about tools', () => {
  const k = keyOf('H1');
  const a0 = prompt(k, { name: 'iPhone 17 Pro' }, 'U', 'A0');
  const a3 = prompt(k, { name: 'iPhone 17 Pro' }, 'U', 'A3');
  assert.match(a0, /axe and simctl commands on PATH/);
  assert.doesNotMatch(a3, /axe|simctl|Parallax/);
  assert.equal(a0.replace(/For the simulator use the axe and simctl commands on PATH\. /, ''), a3.replace(/Use the tools you have for the simulator and the running app\. /, ''));
  assert.throws(() => prompt(k, {}, 'U', 'A1'));
  assert.throws(() => prompt(k, {}, 'U', 'A4'));
  assert.match(prompt(k, { name: 'x' }, 'U', 'A1', { agentDeviceBin: '/ad' }), /agent-device CLI at \/ad \(pass --platform ios --udid U\)/);
  assert.equal(prompt(k, { name: 'x' }, 'U', 'A2'), prompt(k, { name: 'x' }, 'U', 'A3'));
  // H3 names no address a shell could query; H1's prompt is unchanged (it names the API)
  const h3 = prompt(keyOf('H3'), { name: 'iPhone 17 Pro' }, 'U', 'A0');
  assert.doesNotMatch(h3, /8797|127\.0\.0\.1|http/);
  assert.match(a0, /its API runs on http:\/\/127\.0\.0\.1:8797\. For the simulator/);
  for (const task of ['H1', 'H3', 'H4']) for (const arm of ['A0', 'A1', 'A2', 'A3']) assert.equal(plan({ agent: 'claude', arm, task }).promptSha256, plan({ agent: 'codex', arm, task }).promptSha256);
  for (const arm of ['A0', 'A1', 'A2', 'A3']) assert.equal(plan({ agent: 'claude', arm, task: 'H1' }).promptSha256, plan({ agent: 'codex', arm, task: 'H1' }).promptSha256);
});

test('the estimate is tokens times the list price per million, and a missing price gives none', () => {
  const price = { perMillionUsd: { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 } };
  assert.equal(estimateUsd({ input: 1e6, cacheRead: 1e6, cacheCreate: 1e6, output: 1e5 }, price), 2 + 0.1 + 2.5 + 1);
  assert.equal(estimateUsd({ input: 1 }, {}), null);
  // Claude Code writes 1-hour cache: round 0's Claude A0 run (20 in, 244,618 read, 17,378 written for 1 h, 1,844 out) gives Claude Code's own $0.1124538
  const sonnet = { perMillionUsd: { input: 2, cachedInput: 0.1, cacheWrite: 2.5, cacheWrite1h: 4, output: 10 } };
  assert.equal(Number(estimateUsd({ input: 20, cacheRead: 244618, cacheCreate: 17378, cacheCreate1h: 17378, output: 1844 }, sonnet).toFixed(7)), 0.1124538);
  assert.equal(estimateUsd({ cacheCreate: 10, cacheCreate1h: 10 }, price), null);
});

test("Claude's command line: only the arm's MCP server, the git ban, Parallax's skill hidden outside A3", () => {
  const a0 = claude.args({ model: 'm', budgetUsd: 5 }, 'A0', 'P', '/c.json', null);
  const a3 = claude.args({ model: 'm', budgetUsd: 5 }, 'A3', 'P', '/c.json', null);
  for (const a of [a0, a3]) {
    assert.ok(a.includes('--strict-mcp-config') && a.includes('Bash(git:*)') && a.includes('WebFetch'));
    assert.ok(!a.includes('--effort'));
  }
  assert.ok(!a0.includes('mcp__parallax__*') && a0.includes('Skill(parallax)'));
  assert.ok(a3.includes('mcp__parallax__*') && !a3.includes('Skill(parallax)'));
  assert.deepEqual(claude.mcpConfig('A0', {}), { mcpServers: {} });
  assert.deepEqual(claude.mcpConfig('A1', {}), { mcpServers: {} });
  assert.deepEqual(claude.mcpConfig('A2', { argent: { bin: '/argent' } }), { mcpServers: { argent: { command: '/argent', args: ['mcp'] } } });
  assert.deepEqual(Object.keys(claude.mcpConfig('A3', { parallax: { bin: '/b.js' } }, '/px', 'http://localhost:8096').mcpServers), ['parallax']);
  const a2 = claude.args({ model: 'm', budgetUsd: 5 }, 'A2', 'P', '/c.json', null);
  assert.ok(a2.includes('mcp__argent__*') && !a2.includes('mcp__parallax__*') && a2.includes('Skill(parallax)'));
});

test("Codex's config: network on, only the arm's MCP server", () => {
  assert.match(codex.configToml('A0', {}), /network_access = true/);
  for (const arm of ['A0', 'A1']) assert.doesNotMatch(codex.configToml(arm, {}), /mcp_servers/);
  assert.match(codex.configToml('A2', { argent: { bin: '/argent' } }), /\[mcp_servers\.argent\]\ncommand = "\/argent"\nargs = \["mcp"\]/);
  assert.match(codex.configToml('A3', { parallax: { bin: '/b.js' } }, 'http://localhost:8096'), /\[mcp_servers\.parallax\]\ncommand = .*\nargs = \["\/b\.js", "--metro-url", "http:\/\/localhost:8096"\]/);
  assert.deepEqual(codex.execArgs({ model: 'm', effort: 'medium' }).slice(0, 4), ['--model', 'm', '--config', 'model_reasoning_effort="medium"']);
});

test("Claude's flags: an MCP server outside the arm, a note name in the agent's call, and git", () => {
  const init = servers => line({ type: 'system', subtype: 'init', mcp_servers: servers.map(name => ({ name, status: 'connected' })), model: 'm', claude_code_version: '2.1.336' });
  const call = input => line({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'x', name: 'Bash', input }] } });
  assert.deepEqual(claude.flags(init([]), 'A0'), []);
  assert.deepEqual(claude.flags(init(['parallax']), 'A0').map(f => f.kind), ['isolation']);
  assert.deepEqual(claude.flags(init([]), 'A3').map(f => f.kind), ['isolation']);
  assert.ok(claude.flags([init([]), call({ command: 'cat ../bench/r4/tasks/H1/key.json' })].join('\n'), 'A0').some(f => f.kind === 'note'));
  assert.ok(claude.flags([init([]), call({ command: 'git diff' })].join('\n'), 'A0').some(f => f.kind === 'git'));
  const rle = u => line({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: u }, seven_day: { utilization: 0.65 } } } });
  assert.deepEqual(claude.parse([rle(0.78), rle(0.79)].join('\n'), null).usage, { five_hour: { first: 78, last: 79 }, seven_day: { first: 65, last: 65 } });
  const parsed = claude.parse(init(['parallax']), null);
  assert.deepEqual(parsed.mcpServers, [{ name: 'parallax', status: 'connected' }]);
  assert.equal(parsed.agentVersion, '2.1.336');
});

test("Codex's flags and limits: git in a command, a server outside the arm, a usage limit in turn.failed", () => {
  const cmd = command => [line({ type: 'item.started', item: { id: 'i', type: 'command_execution', command } }), line({ type: 'item.completed', item: { id: 'i', type: 'command_execution', command, exit_code: 0, aggregated_output: '' } })].join('\n');
  assert.ok(codex.flags(cmd('/bin/zsh -lc "git status"'), 'A0').some(f => f.kind === 'git'));
  assert.deepEqual(codex.flags(cmd('/bin/zsh -lc "ls src"'), 'A0'), []);
  const failed = [line({ type: 'turn.started' }), line({ type: 'turn.failed', error: { message: "You've hit your usage limit. Try again later." } })].join('\n');
  assert.equal(codex.parse(failed, null).limitHit, true);
  assert.equal(codex.parse(cmd('ls'), null).limitHit, false);
  assert.ok(LIMIT_TEXT.test('Claude AI usage limit reached'));
  const rl = (p, s) => JSON.stringify({ payload: { info: {}, rate_limits: { limit_id: 'codex', primary: { used_percent: p, window_minutes: 300 }, secondary: { used_percent: s, window_minutes: 10080 } } } });
  assert.deepEqual(codex.sessionUsage([rl(10, 17), JSON.stringify({ rate_limits: { limit_id: 'other', primary: { used_percent: 99, window_minutes: 300 } } }), rl(12, 18)].join('\n')), { five_hour: { first: 10, last: 12 }, seven_day: { first: 17, last: 18 } });
  const mcp = [line({ type: 'item.started', item: { id: 'm', type: 'mcp_tool_call', server: 'parallax', tool: 'app_data', arguments: { source: 'network' } } }), line({ type: 'item.completed', item: { id: 'm', type: 'mcp_tool_call', server: 'parallax', tool: 'app_data', arguments: { source: 'network' }, status: 'completed' } })].join('\n');
  assert.deepEqual(codex.mcpCalls(mcp).map(c => c.tool), ['mcp__parallax__app_data']);
});

test("the agent's PATH: pinned AXe first, no folder with an unpinned device tool, extra folders before AXe", () => {
  const dir = mkdtempSync(join(tmpdir(), 'r4-path-'));
  try {
    const ad = join(dir, 'ad');
    mkdirSync(ad);
    writeFileSync(join(ad, 'agent-device'), '');
    assert.equal(agentPath(`/usr/bin:${ad}:/axe`, '/axe', ['/shim'], '/node'), '/shim:/axe:/node:/usr/bin');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every agent gets the same skills in an arm: agent-device in A1, the Argent skills of init in A2, Parallax in A3', () => {
  const dir = mkdtempSync(join(tmpdir(), 'r4-skills-'));
  try {
    for (const n of ['argent-a', 'argent-b']) { mkdirSync(join(dir, n)); writeFileSync(join(dir, n, 'SKILL.md'), ''); }
    mkdirSync(join(dir, 'not-a-skill'));
    const kit = { agentDevice: { skillDir: '/ad' }, argent: { skillsDir: dir }, parallax: { skillDir: '/px' } };
    assert.deepEqual(armSkills('A0', kit), []);
    assert.deepEqual(armSkills('A1', kit), [['/ad', 'agent-device']]);
    assert.deepEqual(armSkills('A2', kit).map(([, n]) => n), ['argent-a', 'argent-b']);
    assert.deepEqual(armSkills('A3', kit), [['/px', 'parallax']]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the cutoff pins both agents, the model and its price, and the run refuses a wrong simulator', () => {
  const cutoff = JSON.parse(readFileSync(join(here, 'cutoff.json'), 'utf8'));
  for (const a of ['claude', 'codex']) {
    const { pin, model } = pinsOf(cutoff, a);
    assert.match(pin.version, /^\d+\.\d+\.\d+$/);
    assert.ok(model.id && /^https:\/\//.test(model.priceSource) && Number.isFinite(model.perMillionUsd.output));
  }
  assert.ok(validate({ mode: 'run', agent: 'claude', arm: 'A0', udid: 'X', n: 1 }).some(p => /bench simulator/.test(p)));
  assert.deepEqual(validate({ mode: 'plan', agent: 'codex', arm: 'A3', n: 1 }), []);
  for (const p of ['agent-device', '@swmansion/argent']) assert.match(cutoff.packages[p].version, /^\d+\.\d+\.\d+$/);
});

test('the pinned Parallax archive unpacks to its version and skill (when the bench tools are installed)', t => {
  const cutoff = JSON.parse(readFileSync(join(here, 'cutoff.json'), 'utf8'));
  const pkg = cutoff.packages['@parallax-rn/mcp'];
  const archive = join(process.env.HOME, 'Documents/Pet/ParallaxBench', pkg.archive);
  if (!existsSync(archive)) return t.skip('no bench tools on this machine');
  const out = mkdtempSync(join(tmpdir(), 'r4-px-'));
  try {
    const s = stageParallax(pkg, out);
    assert.equal(s.version, pkg.version);
    assert.ok(existsSync(join(s.skillDir, 'SKILL.md')));
    assert.throws(() => stageParallax({ ...pkg, integrity: 'sha512-x' }, mkdtempSync(join(tmpdir(), 'r4-px-'))), /does not match/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
