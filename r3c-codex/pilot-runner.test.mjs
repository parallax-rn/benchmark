import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APPROVED_UDID, benchRulesFor, codexCommonArgs, GIT_RULES, parseOptions, plan, resolveRunFlags, validatePilotOptions } from './pilot-runner.mjs';
import { parsePairOptions, planPair, validatePairOptions } from './pair-runner.mjs';
import { validateAgentDeviceArgs } from '../r3-codex/agent-device-relay.mjs';
import { validateAxeArgs, validateSimctlArgs } from '../r3-codex/shell-relay.mjs';

test('A1 accepts argv for scoped app interactions and rejects scope, host and file-output options', () => {
  for (const argv of [
    ['apps', '--json'],
    ['open', 'com.benchshop.r1', '--foreground'],
    ['press', 'id="home/products"', '--settle'],
    ['snapshot', '-i', '--depth=3'],
    ['swipe', '200', '650', '200', '280'],
  ]) assert.equal(validateAgentDeviceArgs(argv), null, argv.join(' '));
  for (const argv of [
    ['apps', '--udid', 'foreign'],
    ['apps', '--state-dir=/tmp/other'],
    ['apps', '--platform', 'android'],
    ['apps', '--provider=remote'],
    ['apps', '--session=other'],
    ['apps', '--ios-simulator-device-set=/tmp/other'],
    ['apps', '--', '--udid', 'foreign'],
    ['apps', { extra: '--udid' }],
    ['snapshot', '--scope', '--udid=foreign'],
    ['open', 'https://example.com'],
    ['open', 'com.benchshop.r1', 'https://example.com'],
    ['open', 'com.benchshop.r1', '--launch-args=x'],
    ['open', 'com.benchshop.r1', '--launch-console=/tmp/other'],
    ['screenshot', '/tmp/other.png'],
    ['screenshot', '--out=/tmp/other.png'],
    ['daemon', 'stop'],
    ['close'],
    ['/bin/sh', '-c', 'echo no'],
  ]) assert.ok(validateAgentDeviceArgs(argv), argv.join(' '));
});

test('G7 A1 plans an excluded CLI-only run in Codex workspace-write with prefix_rule and rejects a different UDID', () => {
  const o = parseOptions(['--plan', '--task', 'G7', '--arm', 'A1', '--udid', APPROVED_UDID,
    '--codex-bin', '/codex', '--codex-home', '/auth', '--agent-device-bin', '/tools/agent-device-0.21.42/node_modules/.bin/agent-device']);
  assert.deepEqual(validatePilotOptions(o), []);
  assert.match(validatePilotOptions({ ...o, udid: 'other' }).join(' '), /dedicated simulator/);
  assert.equal(plan(o).counted, false);
  assert.deepEqual(plan(o).expectedMcpServers, []);
  assert.match(plan(o).agentDeviceTransport, /prefix_rule/);
  assert.deepEqual(codexCommonArgs().slice(4, 6), ['--sandbox', 'workspace-write']);
  const rules = benchRulesFor({ agentDeviceBin: '/tools/agent-device-0.21.42/node_modules/.bin/agent-device' });
  assert.match(rules, /decision = "forbidden"/);
  assert.match(rules, /pattern = \["\/tools\/agent-device-0\.21\.42\/node_modules\/\.bin\/agent-device"\], decision = "allow"/);
});

test('G7 A3 plans an excluded Parallax MCP run in Codex workspace-write and requires --parallax-archive', () => {
  const o = parseOptions(['--plan', '--task', 'G7', '--arm', 'A3', '--udid', APPROVED_UDID,
    '--codex-bin', '/codex', '--codex-home', '/auth', '--parallax-archive', '/parallax.tgz']);
  assert.deepEqual(validatePilotOptions(o), []);
  assert.match(validatePilotOptions({ ...o, parallaxArchive: undefined }).join(' '), /parallax-archive/);
  assert.equal(plan(o).eligiblePilot, true);
  assert.equal(plan(o).counted, false);
  assert.deepEqual(plan(o).expectedMcpServers, ['parallax']);
  assert.equal(plan(o).parallaxTransport, 'pinned local stdio MCP server');
});

test('G5 plans cleanly for both A1 and A3, and GIT_RULES covers direct, absolute, and env-wrapped git', () => {
  for (const [arm, extra] of [['A1', ['--agent-device-bin', '/ad']], ['A3', ['--parallax-archive', '/px.tgz']]]) {
    const o = parseOptions(['--plan', '--task', 'G5', '--arm', arm, '--udid', APPROVED_UDID, '--codex-bin', '/codex', '--codex-home', '/auth', ...extra]);
    assert.deepEqual(validatePilotOptions(o), []);
    assert.equal(plan(o).eligiblePilot, true);
    assert.equal(plan(o).counted, false);
  }
  assert.match(GIT_RULES, /"git"/);
  assert.match(GIT_RULES, /"\/usr\/bin\/git"/);
  assert.match(GIT_RULES, /"env"/);
});

test('resolveRunFlags preserves pilot=true/counts=false and enforces clean counted runs', () => {
  assert.deepEqual(resolveRunFlags({ counted: false, flags: [], timedOut: false, foreignBootedAfter: 0, crashBefore: 0, crashAfter: 0 }), { pilot: true, counts: false });
  assert.deepEqual(resolveRunFlags({ counted: true, flags: [], timedOut: false, foreignBootedAfter: 0, crashBefore: 0, crashAfter: 0 }), { pilot: false, counts: true });
  assert.deepEqual(resolveRunFlags({ counted: true, flags: [{ kind: 'git' }], timedOut: false, foreignBootedAfter: 0, crashBefore: 0, crashAfter: 0 }), { pilot: false, counts: false });
  assert.deepEqual(resolveRunFlags({ counted: true, flags: [], timedOut: true, foreignBootedAfter: 0, crashBefore: 0, crashAfter: 0 }), { pilot: false, counts: false });
  assert.deepEqual(resolveRunFlags({ counted: true, flags: [], timedOut: false, foreignBootedAfter: 1, crashBefore: 0, crashAfter: 0 }), { pilot: false, counts: false });
  assert.deepEqual(resolveRunFlags({ counted: true, flags: [], timedOut: false, foreignBootedAfter: 0, crashBefore: 0, crashAfter: 1 }), { pilot: false, counts: false });
});

test('pair-runner plans 4-arm matched block (A0,A1,A2,A3) in counted or pilot mode and rejects invalid inputs', () => {
  const o = parsePairOptions(['--plan', '--task', 'G5', '--n', '1', '--arms', 'A0,A1,A2,A3', '--udid', APPROVED_UDID,
    '--codex-bin', '/codex', '--agent-device-bin', '/ad', '--argent-bin', '/argent', '--parallax-archive', '/px.tgz']);
  assert.deepEqual(validatePairOptions(o), []);
  const p = planPair(o);
  assert.equal(p.counted, true);
  assert.equal(p.requiredCutoffStatus, 'COUNTED_READY');
  assert.deepEqual(p.arms, ['A0', 'A1', 'A2', 'A3']);
  assert.equal(planPair({ ...o, mode: 'pilot' }).counted, false);
  assert.match(validatePairOptions({ ...o, udid: 'other' }).join(' '), /dedicated simulator/);
  assert.match(validatePairOptions({ ...o, task: 'G2' }).join(' '), /G5 or G7/);
  assert.match(validatePairOptions({ ...o, argentBin: undefined }).join(' '), /argent-bin/);
});

test('A0 shell relay validates axe and simctl args and rejects foreign UDIDs, lifecycle commands, and host writes', () => {
  assert.equal(validateAxeArgs(['describe-ui']).error, null);
  assert.deepEqual(validateAxeArgs(['describe-ui']).finalArgs, ['describe-ui', '--udid', APPROVED_UDID]);
  assert.equal(validateAxeArgs(['tap', '--id', 'home/products', '--udid', APPROVED_UDID]).error, null);
  assert.ok(validateAxeArgs(['describe-ui', '--udid', 'foreign']).error);
  assert.ok(validateAxeArgs(['screenshot', '--output', '/tmp/escape.png'], '/project').error);
  assert.equal(validateAxeArgs(['screenshot', '--output', 'screen.png'], '/project').error, null);
  assert.equal(validateSimctlArgs(['list', 'devices', 'booted']).error, null);
  assert.equal(validateSimctlArgs(['launch', 'booted', 'com.benchshop.r1']).error, null);
  assert.ok(validateSimctlArgs(['boot', APPROVED_UDID]).error);
  assert.ok(validateSimctlArgs(['launch', 'foreign', 'com.benchshop.r1']).error);
  assert.ok(validateSimctlArgs(['launch', APPROVED_UDID, 'com.other.app']).error);
  assert.ok(validateSimctlArgs(['io', APPROVED_UDID, 'screenshot', '/tmp/escape.png'], '/project').error);
});

test('processTree: the tool-server and its descendants only', async () => {
  const { processTree } = await import('./pilot-runner.mjs');
  const ps = ['PID PPID STARTED COMMAND',
    '  10     1 Sun Nov 29 14:00:00 2026     node tool-server.cjs start',
    '  11    10 Sun Nov 29 14:00:01 2026     simulator-server ios --udid X',
    '  12    11 Sun Nov 29 14:00:02 2026     helper',
    '  13     1 Sun Nov 29 14:00:03 2026     unrelated'].join('\n');
  assert.deepEqual(processTree(10, ps).map(r => [r.pid, r.started]), [[10, 'Sun Nov 29 14:00:00 2026'], [11, 'Sun Nov 29 14:00:01 2026'], [12, 'Sun Nov 29 14:00:02 2026']]);
});

test('toolServersOf: only the pinned Argent bundle', async () => {
  const { toolServersOf } = await import('./pilot-runner.mjs');
  const b = '/x/tools/argent-0.35.0/node_modules/@swmansion/argent/dist/tool-server.cjs';
  const ps = [`  44226 /usr/bin/node ${b} start`, '  500 /usr/bin/node /y/argent-0.34.0/node_modules/@swmansion/argent/dist/tool-server.cjs start', '  7 /bin/zsh'].join('\n');
  assert.deepEqual(toolServersOf(b, ps).map(p => p.pid), [44226]);
});

test('warmVerdict: the agent used our server, or not', async () => {
  const { warmVerdict } = await import('./pilot-runner.mjs');
  assert.equal(warmVerdict({ statusPid: 5, states: [{ pid: 5, managed: 'cli' }], live: [{ pid: 5 }] }).pass, true);
  const cold = warmVerdict({ statusPid: 5, states: [{ pid: 5, managed: 'cli' }, { pid: 9, managed: 'autospawn' }], live: [{ pid: 5 }, { pid: 9 }] });
  assert.equal(cold.pass, false);
  assert.deepEqual(cold.autospawn, [9]);
  assert.equal(warmVerdict({ statusPid: 5, states: [], live: [{ pid: 5 }] }).pass, false);
});
