// R3c summary: runs.csv and summary.md from result.json, with the same field meanings as R3's public runs.csv; R3 (2026-11-24) is read
// the same way, for the A2 0.34.0 (cold, gestures failing) against 0.35.0 (warm) table. Wall is the Codex turn (transcript.durationMs).
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const B = process.env.BENCH_ROOT ?? join(process.env.HOME, 'ParallaxBench'); // the raw run folders (not in this repository)
const load = (dir, only) => readdirSync(dir).filter(d => existsSync(join(dir, d, 'result.json')) && (!only || only.includes(d)))
  .map(d => ({ dir: d, ...JSON.parse(readFileSync(join(dir, d, 'result.json'), 'utf8')) }));
const row = r => {
  const t = r.transcript ?? {}, k = t.tokens ?? {};
  return {
    run: r.dir, task: r.task, arm: r.arm, n: r.n, counts: r.counts, fixed: r.fixed, outcome: r.outcome, wall: (t.durationMs ?? 0) / 1000,
    calls: t.toolCalls ?? 0, gestures: r.gestures?.gestureCalls ?? 0, failedGestures: r.gestures?.failedGestures ?? 0,
    input: (k.input ?? 0) + (k.cacheRead ?? 0), cached: k.cacheRead ?? 0, output: k.output ?? 0, reasoning: k.reasoning ?? 0, cost: t.costUsd ?? 0,
    argent: r.arm === 'A2' ? argentGestures(join(r.outDir, 'transcript.jsonl')) : null,
    checkedAfterEdit: r.checkedAfterEdit, flags: (r.flags ?? []).length, deviceHub: r.deviceHubOpened ?? null, warm: r.a2Warm?.pass ?? null,
  };
};
const med = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
const usd = x => '$' + x.toFixed(6);
// Argent's gestures read from the transcript itself (the scorer did not count R3's failed ones): mcp gesture-* calls, and those that failed
const argentGestures = path => {
  let calls = 0, failed = 0;
  for (const l of readFileSync(path, 'utf8').split('\n')) {
    let e; try { e = JSON.parse(JSON.parse(l).line); } catch { continue; }
    const it = e.item;
    if (e.type !== 'item.completed' || it?.type !== 'mcp_tool_call' || !/^gesture-/.test(it.tool ?? '')) continue;
    calls++;
    const out = JSON.stringify(it.result ?? it.error ?? '');
    if (it.status !== 'completed' || /Service dependency failed|Failed to initialize|"isError":true/.test(out)) failed++;
  }
  return { calls, failed };
};

const r3c = load(join(B, 'r3c-codex/results')).map(row);
const cold = load(join(B, 'r3c-cold-codex/results')).map(row);
const r3list = readFileSync(new URL('../r3-codex/results/runs.csv', import.meta.url), 'utf8').trim().split('\n').slice(1)
  .map(l => l.split(',')).filter(c => c[4] === 'true').map(c => c[0]);
const r3 = load(join(B, 'r3-codex/results'), r3list).map(row);

const cols = ['run', 'task', 'arm', 'n', 'counts', 'fixed', 'outcome', 'wall', 'calls', 'gestures', 'failedGestures', 'input', 'cached', 'output', 'reasoning', 'cost', 'checkedAfterEdit', 'flags', 'deviceHub', 'warm'];
const sorted = [...r3c].sort((a, b) => a.run.localeCompare(b.run));
const csv = rows => [cols.join(','), ...[...rows].sort((a, b) => a.run.localeCompare(b.run)).map(r => cols.map(c => (c === 'wall' ? r[c].toFixed(2) : r[c])).join(','))].join('\n') + '\n';
writeFileSync(join(B, 'r3c-codex/results/runs.csv'), csv(sorted));
writeFileSync(join(B, 'r3c-cold-codex/results/runs.csv'), csv(cold));

const cell = (rows, task, arm) => rows.filter(r => r.task === task && r.arm === arm && r.counts);
const table = (rows, task) => [
  '| Arm | Counted | Fixed | Median wall (s) | Median calls | Median gestures | Failed gestures | Median input | Median output | Median cost ($) |',
  '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...['A0', 'A1', 'A2', 'A3'].map(a => {
    const x = cell(rows, task, a);
    return `| ${a} | ${x.length}/3 | ${x.filter(r => r.fixed).length}/${x.length} | ${med(x.map(r => r.wall)).toFixed(2)} | ${med(x.map(r => r.calls))} | ${med(x.map(r => r.gestures))} | ${x.reduce((s, r) => s + r.failedGestures, 0)} | ${Math.round(med(x.map(r => r.input))).toLocaleString('en-US')} | ${Math.round(med(x.map(r => r.output))).toLocaleString('en-US')} | ${usd(med(x.map(r => r.cost)))} |`;
  }),
].join('\n');
const a2 = (rows, label) => ['G5', 'G7'].map(task => {
  const x = cell(rows, task, 'A2');
  return `| ${label} | ${task} | ${x.filter(r => r.fixed).length}/${x.length} | ${med(x.map(r => r.wall)).toFixed(2)} | ${med(x.map(r => r.calls))} | ${x.reduce((s, r) => s + r.argent.calls, 0)} | ${x.reduce((s, r) => s + r.argent.failed, 0)} | ${usd(med(x.map(r => r.cost)))} |`;
}).join('\n');
const others = ['A0', 'A1', 'A3'].flatMap(a => ['G5', 'G7'].map(task => {
  const p = cell(r3, task, a), q = cell(r3c, task, a);
  return `| ${a} | ${task} | ${p.filter(r => r.fixed).length}/${p.length} | ${q.filter(r => r.fixed).length}/${q.length} | ${med(p.map(r => r.wall)).toFixed(2)} | ${med(q.map(r => r.wall)).toFixed(2)} | ${usd(med(p.map(r => r.cost)))} | ${usd(med(q.map(r => r.cost)))} |`;
})).join('\n');

const counted = r3c.filter(r => r.counts);
const md = [
  '# R3c Codex Luna summary (2026-11-29)',
  '',
  '- Agent / model: Codex 0.171.0 + gpt-6-luna (medium), ChatGPT subscription. Cutoffs: r3c-codex/cutoff-r3c.json (frozen 2026-11-29T12:14:05Z) and, for the 6 cold A2 runs, r3c-codex/cutoff-r3c-cold.json (frozen 13:19:35Z).',
  '- Arms: A0 AXe 2.0.4 relay, A1 agent-device 0.21.42 (prefix_rule), A2 Argent 0.35.0 with a warm tool-server its MCP uses, A3 Parallax 0.1.0-beta.16.',
  `- Counted runs: ${counted.length}/${r3c.length}; flagged ${r3c.filter(r => r.flags).length}; Device Hub opened ${r3c.filter(r => r.deviceHub).length}; A2 warm check passed ${r3c.filter(r => r.arm === 'A2' && r.warm).length}/${r3c.filter(r => r.arm === 'A2').length}.`,
  `- Modeled API cost (counted): ${usd(counted.reduce((s, r) => s + r.cost, 0))}.`,
  `- Excluded by the transcript scanner: ${r3c.filter(r => !r.counts).map(r => `${r.task}/${r.arm} n${r.n}`).join(', ') || 'none'} (a git command), replaced by a clean run with the next n.`,
  "- Wall = the Codex turn (transcript durationMs). R3's public runs.csv used another wall measure, so R3 is re-read here the same way.",
  '',
  '## G5 (pull to refresh)', '', table(r3c, 'G5'), '',
  '## G7 (persisted hidden storage)', '', table(r3c, 'G7'), '',
  '## A2: R3 (Argent 0.34.0) against R3c-cold and R3c (Argent 0.35.0)', '',
  "R3's A2 ran with its own tool-server autospawned inside the turn and with no simulator device set in its HOME, so every Argent gesture failed (\"Failed to initialize SimulatorControl\"). R3c-cold (Argent 0.35.0) has the device set but stays cold the R3 way; R3c (Argent 0.35.0) has both. R3 against R3c-cold changes the version and the device set together.", '',
  '| Series | Task | Fixed | Median wall (s) | Median calls | Argent gesture calls (all runs) | Of them failed | Median cost ($) |',
  '|---|---|---:|---:|---:|---:|---:|---:|',
  a2(r3, 'R3, 0.34.0 cold, no device set'),
  a2(cold, 'R3c-cold, 0.35.0 cold, device set'),
  a2(r3c, 'R3c, 0.35.0 warm'), '',
  `R3c-cold (${cold.filter(r => r.counts).length}/${cold.length} counted): the agent's own tool-server autospawned inside the turn; Argent's simulator-server started 1 to 10 s after the agent's first tool call in every run. In R3c (warm) it was up before the clock in every run. With n = 3 the medians do not show that start as a cost.`, '',
  '## The other arms, R3 against R3c (run-to-run noise; only the device-set link in HOME changed for them)', '',
  '| Arm | Task | R3 fixed | R3c fixed | R3 median wall (s) | R3c median wall (s) | R3 median cost ($) | R3c median cost ($) |',
  '|---|---|---:|---:|---:|---:|---:|---:|',
  others, '',
].join('\n');
writeFileSync(join(B, 'r3c-codex/results/summary.md'), md);
console.log(md);
