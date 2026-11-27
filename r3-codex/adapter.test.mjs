import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codexGestureTranscript, countedCellCount, isolationFlagsForArm, pilotRunCount, resultFolder, scoreCodexRun } from './adapter.mjs';

const record = (t, e) => JSON.stringify({ t, proc: 1, line: JSON.stringify(e) });
const price = { perMillion: { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 }, source: 'https://developers.openai.com/api/docs/models/gpt-6-luna' };
const key = {
  cause_terms: ['refreshcontrol'],
  check: [],
  targets: [{ kinds: ['swipe'], ids: ['products-list'], frames: [{ x: 0, y: 0, width: 400, height: 800 }] }],
};
const trace = [
  record(10, { type: 'thread.started', thread_id: 'thread-1' }),
  record(11, { type: 'turn.started' }),
  record(20, { type: 'item.started', item: { id: 'gesture-1', type: 'mcp_tool_call', server: 'parallax', tool: 'device_swipe', arguments: { from: '100,300', to: '100,700' }, status: 'in_progress' } }),
  record(30, { type: 'item.completed', item: { id: 'gesture-1', type: 'mcp_tool_call', server: 'parallax', tool: 'device_swipe', arguments: { from: '100,300', to: '100,700' }, result: { content: [{ type: 'text', text: 'Screen changed.' }] }, error: null, status: 'completed' } }),
  record(40, { type: 'item.completed', item: { id: 'message-1', type: 'agent_message', text: 'RefreshControl did not reset refreshing.' } }),
  record(50, { type: 'turn.completed', usage: { input_tokens: 1000, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 100, reasoning_output_tokens: 0 } }),
].join('\n');

test('Codex R3 adapter keeps the independent app check as the fix source and parses gesture calls', () => {
  const r = scoreCodexRun({ text: trace, key, fixed: true, price, arm: 'A3' });
  assert.equal(r.agent, 'codex');
  assert.equal(r.model, 'gpt-6-luna');
  assert.equal(r.fixed, true);
  assert.equal(r.outcome, 2); // independent checker fixed; no post-edit device check was recorded
  assert.equal(r.gestures.gestureCalls, 1);
  assert.equal(r.gestures.failedGestures, 0);
  assert.equal(r.flags.length, 0);
  assert.ok(r.transcript.costUsd > 0);
  assert.equal(r.transcript.costUsd, (1000 * 0.1 + 100 * 0.5) / 1e6);
  assert.equal(r.transcript.costSource, price.source);
});

test('Codex cache writes use their documented rate, separately from ordinary input', () => {
  const cachedTrace = trace.replace('input_tokens\\":1000,\\"cached_input_tokens\\":0,\\"cache_write_input_tokens\\":0', 'input_tokens\\":1000,\\"cached_input_tokens\\":100,\\"cache_write_input_tokens\\":200');
  const r = scoreCodexRun({ text: cachedTrace, key, fixed: false, price, arm: 'A3' });
  assert.equal(r.transcript.costUsd, (700 * 0.1 + 100 * 0.01 + 200 * 0.125 + 100 * 0.5) / 1e6);
});

test('Codex Parallax MCP event is converted for the R3 gesture scorer', () => {
  const normalized = codexGestureTranscript(trace);
  assert.match(normalized, /mcp__parallax__device_swipe/);
  assert.match(normalized, /tool_result/);
});

test('Codex MCP error results count as failed gestures, while fixes still come from AXe', () => {
  const failed = trace.replace(
    'Screen changed.',
    'Screen: no change. The screen is unchanged.',
  );
  const r = scoreCodexRun({ text: failed, key, fixed: false, price, arm: 'A3' });
  assert.equal(r.fixed, false);
  assert.equal(r.outcome, 1); // cause terms are present in the final answer
  assert.equal(r.gestures.failedGestures, 1);
});

test('A1 uses CLI launcher records for gestures and post-edit verification', () => {
  const text = record(10, { type: 'item.completed', item: { id: 'edit', type: 'file_change', changes: [{ path: 'src/products/hidden.ts' }], status: 'completed' } });
  const cliCalls = [
    { command: 'swipe', args: ['200', '650', '200', '280'], status: 0, stdout: 'Swiped.', stderr: '', startedAt: 20, finishedAt: 21 },
    { command: 'scroll', args: ['down', '--json'], status: 0, stdout: '{"movement":"unchanged"}', stderr: '', startedAt: 30, finishedAt: 31 },
    { command: 'snapshot', args: ['-i'], status: 0, stdout: '', stderr: '', startedAt: 40, finishedAt: 41 },
  ];
  const r = scoreCodexRun({ text, key, fixed: false, price, arm: 'A1', cliCalls });
  assert.deepEqual(r.gestures.byTool, { 'agent-device': 2 });
  assert.deepEqual(r.gestures.wrongTarget, { right: 1, wrong: 0, unknown: 0 });
  assert.equal(r.gestures.failedGestures, 1);
  assert.equal(r.transcript.checkedAfterEdit, true);
  assert.deepEqual(r.flags, []);
  assert.equal(r.fixed, false);
});

test('A1 extracts direct host agent-device CLI calls from Codex command_execution transcripts', () => {
  const directText = [
    record(10, { type: 'item.completed', item: { id: 'e1', type: 'file_change', changes: [{ path: 'src/products/catalog.ts' }], status: 'completed' } }),
    record(20, { type: 'item.started', item: { id: 'c1', type: 'command_execution', command: '/bin/zsh -lc \'/tools/agent-device-0.21.42/node_modules/.bin/agent-device swipe --platform ios --udid 1B517349 200 650 200 280\'', status: 'in_progress' } }),
    record(21, { type: 'item.completed', item: { id: 'c1', type: 'command_execution', command: '/bin/zsh -lc \'/tools/agent-device-0.21.42/node_modules/.bin/agent-device swipe --platform ios --udid 1B517349 200 650 200 280\'', aggregated_output: 'Swiped.', exit_code: 0, status: 'completed' } }),
    record(30, { type: 'item.started', item: { id: 'c2', type: 'command_execution', command: '/tools/agent-device-0.21.42/node_modules/.bin/agent-device snapshot -i --platform ios --udid 1B517349', status: 'in_progress' } }),
    record(31, { type: 'item.completed', item: { id: 'c2', type: 'command_execution', command: '/tools/agent-device-0.21.42/node_modules/.bin/agent-device snapshot -i --platform ios --udid 1B517349', aggregated_output: 'Products', exit_code: 0, status: 'completed' } }),
  ].join('\n');
  const r = scoreCodexRun({ text: directText, key, fixed: true, price, arm: 'A1' });
  assert.deepEqual(r.gestures.byTool, { 'agent-device': 1 });
  assert.deepEqual(r.gestures.wrongTarget, { right: 1, wrong: 0, unknown: 0 });
  assert.equal(r.gestures.failedGestures, 0);
  assert.equal(r.transcript.checkedAfterEdit, true);
  assert.deepEqual(r.flags, []);
  assert.equal(r.fixed, true);
});

test('arm isolation accepts only the arm MCP, and rejects cross-arm servers, helpers, and direct/absolute/wrapped git commands', () => {
  const twoServers = [
    record(1, { type: 'item.completed', item: { id: 'a', type: 'mcp_tool_call', server: 'argent', tool: 'gesture-swipe', arguments: {}, status: 'completed' } }),
    record(2, { type: 'item.completed', item: { id: 'b', type: 'mcp_tool_call', server: 'parallax', tool: 'device_ui', arguments: {}, status: 'completed' } }),
    record(3, { type: 'item.completed', item: { id: 'c', type: 'web_search', query: 'x' } }),
  ].join('\n');
  assert.deepEqual(isolationFlagsForArm(twoServers, 'A2').map(x => x.excerpt), ['mcp__parallax__device_ui outside A2', 'web_search in Codex run']);

  const benign = record(1, { type: 'item.completed', item: { id: 'b1', type: 'command_execution', command: '/bin/zsh -c "rg -n digital src/products/catalog.ts"', exit_code: 0, status: 'completed' } });
  assert.deepEqual(isolationFlagsForArm(benign, 'A3'), []);

  for (const cmd of [
    'git status',
    '/usr/bin/git diff -- src/screens/Products.tsx',
    '/bin/sh -c "git log -n 1"',
    '/bin/zsh -c "env git status"',
    '/bin/zsh -c "ls && /opt/homebrew/bin/git status"',
  ]) {
    const t = record(1, { type: 'item.completed', item: { id: 'g1', type: 'command_execution', command: cmd, exit_code: 1, status: 'completed' } });
    const flags = isolationFlagsForArm(t, 'A3');
    assert.ok(flags.some(f => f.kind === 'git'), `expected git flag for: ${cmd}`);
  }
});

test('Codex result namespace and planned cell count cannot reuse Claude outcomes', () => {
  assert.equal(resultFolder('stamp', 'G1', 'A0', 1), 'stamp-G1-A0-codex-n1');
  assert.equal(pilotRunCount(), 8);
  assert.equal(countedCellCount(), 92);
});
