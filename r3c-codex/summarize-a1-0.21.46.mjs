// R3c-A1-0.21.46 summary: runs.csv, per-run agent-device facts and summary.md; R3 (2026-11-24) and R3c (2026-11-29) A1 are read the same way.
// Row fields as r3c-codex/summarize.mjs. Wall = the Codex turn (transcript durationMs).
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const B = join(process.env.HOME, 'Documents/Pet/ParallaxBench');
const OUT = join(B, 'r3c-a1-0.21.46-codex/results');
const load = (dir, only) => readdirSync(dir).filter(d => existsSync(join(dir, d, 'result.json')) && (!only || only.includes(d)))
  .map(d => ({ dir: d, ...JSON.parse(readFileSync(join(dir, d, 'result.json'), 'utf8')) })).filter(r => r.arm === 'A1');
const med = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
const usd = x => '$' + x.toFixed(6);

// agent-device calls from the transcript: inner command of `zsh -c '…'`, its time from item.started to item.completed (host clock),
// a prefix_rule miss = the pinned binary chained with other commands or refused by the sandbox, or agent-device called bare or quoted;
// a wrong path = an absolute path to agent-device that is not the pinned one (the shell answers 127, the rule is never reached); a pull to refresh = `scroll refresh` or a downward swipe.
const adCalls = (path, bin) => {
  const started = {}, calls = [];
  for (const l of readFileSync(path, 'utf8').split('\n')) {
    let o, e; try { o = JSON.parse(l); e = JSON.parse(o.line); } catch { continue; }
    const it = e.item;
    if (it?.type !== 'command_execution') continue;
    if (e.type === 'item.started') started[it.id] = o.t;
    if (e.type !== 'item.completed') continue;
    const inner = it.command.replace(/^\/bin\/zsh -lc |^\/bin\/zsh -c /, '').replace(/^(['"])([\s\S]*)\1$/, '$2');
    if (!/agent-device/.test(inner) || /^(cat|sed|rg|grep|ls|head)\b/.test(inner)) continue;
    const out = String(it.aggregated_output ?? '');
    const sub = inner.slice(bin.length).trim().split(/\s+/).slice(0, 2).join(' ');
    calls.push({
      ms: o.t - (started[it.id] ?? o.t), exit: it.exit_code, sub,
      miss: inner.startsWith(bin) ? /[;&|]/.test(inner) || (it.exit_code !== 0 && /Operation not permitted|sandbox denied|not allowed by/i.test(out)) : /^agent-device\b|^["']/.test(inner),
      wrongPath: !inner.startsWith(bin) && /^\/\S*agent-device\S*\s/.test(inner),
      refresh: /^scroll refresh|^swipe\b.*\b(down)\b/.test(inner.slice(bin.length).trim()) || /^swipe/.test(sub) && /Pulled to refresh/.test(out),
      settledMs: Number(out.match(/settled after (\d+)ms/)?.[1] ?? NaN), unchanged: /\+0 -0/.test(out),
    });
  }
  return calls;
};
const row = r => {
  const t = r.transcript ?? {}, k = t.tokens ?? {};
  const bin = r.agentDeviceBin ?? JSON.parse(readFileSync(join(r.outDir, 'codex-route.json'), 'utf8')).agentDeviceBin;
  const ad = adCalls(join(r.outDir, 'transcript.jsonl'), bin);
  const warm = existsSync(join(r.outDir, 'agent-device-warmstart.json')) ? JSON.parse(readFileSync(join(r.outDir, 'agent-device-warmstart.json'), 'utf8')) : null;
  const ran = JSON.stringify(warm?.doctor ?? '').match(/agent-device (\d+\.\d+\.\d+) using/)?.[1] ?? null;
  const refresh = ad.filter(c => c.refresh);
  return {
    run: r.dir, task: r.task, arm: r.arm, n: r.n, counts: r.counts, fixed: r.fixed, outcome: r.outcome, wall: (t.durationMs ?? 0) / 1000,
    calls: t.toolCalls ?? 0, gestures: r.gestures?.gestureCalls ?? 0, failedGestures: r.gestures?.failedGestures ?? 0,
    input: (k.input ?? 0) + (k.cacheRead ?? 0), cached: k.cacheRead ?? 0, output: k.output ?? 0, reasoning: k.reasoning ?? 0, cost: t.costUsd ?? 0,
    checkedAfterEdit: r.checkedAfterEdit, flags: (r.flags ?? []).length, deviceHub: r.deviceHubOpened ?? null,
    adVersionRan: ran, adCalls: ad.length, adFailed: ad.filter(c => c.exit !== 0).length, prefixMisses: ad.filter(c => c.miss).length, wrongPath: ad.filter(c => c.wrongPath).length,
    refreshCalls: refresh.length, refreshVerbs: refresh.map(c => c.sub).join(' / '),
    refreshMs: refresh.map(c => c.ms).join(' / '), refreshSettledMs: refresh.map(c => Number.isNaN(c.settledMs) ? '-' : c.settledMs).join(' / '),
    refreshUnchanged: refresh.filter(c => c.unchanged).length,
  };
};

const today = load(join(B, 'r3c-a1-0.21.46-codex/results')).map(row);
const r3c = load(join(B, 'r3c-codex/results')).map(row);
const r3list = readFileSync(join(process.env.HOME, 'Documents/Pet/parallax-benchmark/r3-codex/results/runs.csv'), 'utf8').trim().split('\n').slice(1)
  .map(l => l.split(',')).filter(c => c[4] === 'true').map(c => c[0]);
const r3 = load(join(B, 'r3-codex/results'), r3list).map(row);

const cols = ['run', 'task', 'arm', 'n', 'counts', 'fixed', 'outcome', 'wall', 'calls', 'gestures', 'failedGestures', 'input', 'cached', 'output', 'reasoning', 'cost', 'checkedAfterEdit', 'flags', 'deviceHub'];
const adCols = ['run', 'task', 'n', 'counts', 'adVersionRan', 'adCalls', 'adFailed', 'prefixMisses', 'wrongPath', 'refreshCalls', 'refreshVerbs', 'refreshMs', 'refreshSettledMs', 'refreshUnchanged'];
const csv = (rows, c) => [c.join(','), ...[...rows].sort((a, b) => a.run.localeCompare(b.run)).map(r => c.map(x => (x === 'wall' ? r[x].toFixed(2) : r[x])).join(','))].join('\n') + '\n';
writeFileSync(join(OUT, 'runs.csv'), csv(today, cols));
writeFileSync(join(OUT, 'agent-device-runs.csv'), csv(today, adCols));

const cell = (rows, task) => rows.filter(r => r.task === task && r.counts);
const line = (label, rows, task) => {
  const x = cell(rows, task);
  return `| ${label} | ${task} | ${x.length} | ${x.filter(r => r.fixed).length}/${x.length} | ${med(x.map(r => r.wall)).toFixed(2)} | ${med(x.map(r => r.calls))} | ${med(x.map(r => r.gestures))} | ${x.reduce((s, r) => s + r.failedGestures, 0)} | ${x.reduce((s, r) => s + r.prefixMisses, 0)} | ${x.reduce((s, r) => s + r.wrongPath, 0)} | ${Math.round(med(x.map(r => r.input))).toLocaleString('en-US')} | ${Math.round(med(x.map(r => r.output))).toLocaleString('en-US')} | ${usd(med(x.map(r => r.cost)))} |`;
};
const perRun = today.sort((a, b) => a.run.localeCompare(b.run)).map(r =>
  `| ${r.task} n${r.n} | ${r.counts ? 'yes' : `no (${r.flags} flag)`} | ${r.fixed ? 'yes' : 'no'} | ${r.adVersionRan} | ${r.adCalls} | ${r.adFailed} | ${r.prefixMisses} | ${r.wrongPath} | ${r.refreshVerbs || '-'} | ${r.refreshMs || '-'} | ${r.refreshSettledMs || '-'} |`);
const counted = today.filter(r => r.counts);
const md = [
  '# R3c-A1-0.21.46 Codex Luna summary (2026-12-01)',
  '',
  '- Only A1 rerun: agent-device 0.21.46 with the official skill of tag v0.21.46, prefix_rule on the pinned absolute path, warm start (`doctor` + `prepare ios-runner`), the device set linked in HOME. Everything else as R3c: Codex 0.171.0 + gpt-6-luna (medium), the same tasks, scorer, prices and simulator.',
  '- Cutoff: bench/r3-codex/cutoff-r3c-a1-0.21.46.json, frozen 2026-12-01T12:53:30Z; corrected at 15:10Z before any run (the Argent and Parallax pins copied unchanged from R3c, which the harness requires in every round).',
  `- Counted runs: ${counted.length}/${today.length}; excluded by the transcript scanner: ${today.filter(r => !r.counts).map(r => `${r.task} n${r.n}`).join(', ') || 'none'} (the word "git" in Xcode build settings that an \`rg\` printed; no git command ran), replaced by a clean run with the next n. Device Hub opened ${today.filter(r => r.deviceHub).length}.`,
  `- Modeled API cost (counted): ${usd(counted.reduce((s, r) => s + r.cost, 0))}.`,
  '',
  '## A1: R3 (0.21.42, 2026-11-24), R3c (0.21.42, 2026-11-29), today (0.21.46)', '',
  '| Series | Task | Counted | Fixed | Median wall (s) | Median calls | Median gestures | Failed gestures | Chained calls (ran, exit 0) | Wrong-path calls | Median input | Median output | Median cost ($) |',
  '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...['G5', 'G7'].flatMap(task => [line('R3, 0.21.42', r3, task), line('R3c, 0.21.42', r3c, task), line('today, 0.21.46', today, task)]), '',
  '## Today per run', '', 'No agent-device call was refused by the sandbox or the prefix_rule in any series. Chained: two pinned calls joined with && in one command; both ran. Wrong path: the agent typed `…/tools/agent-device` (no version folder) instead of the pinned path; zsh answers 127 and the call never reaches the rule or the tool.', '',
  '| Run | Counts | Fixed | agent-device ran | agent-device calls | Non-zero exit | Chained calls (ran, exit 0) | Wrong-path calls | Pull-to-refresh calls | Their host time (ms) | Settled after (ms, agent-device) |',
  '|---|---|---|---|---:|---:|---:|---:|---|---|---|',
  ...perRun, '',
  'Caveats: only A1 was rerun, on another day than R3 and R3c, so this is a cross-day comparison; n = 3 per task; the changes in 0.21.43 to 0.21.46 are the maintainers\' own (pull-to-refresh intents, settle on a deadline, faster coordinate taps, the shell-literal ref format). The new skill line on hosts that allow agent-device by command name does not apply here: our rule allows the absolute path, as in R3 and R3c.',
  '',
].join('\n');
writeFileSync(join(OUT, 'summary.md'), md);
console.log(md);
