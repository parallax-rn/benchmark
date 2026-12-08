// R4's blind grade of "cause found" (plan 0056 item 12, pre-registered before the H4 block): each counted run's final answer, with tool,
// product and agent names masked (bench/r2/blind.mjs's mask), shuffled under a random id, next to the key's symptom, cause and the
// criterion; the map goes to a folder the grader never sees. The grader (a fresh agent that has not seen the runs) writes grades.json:
// [{ "id": "g001", "cause": true|false, "note": "..." }]. --merge writes causeBlind into each result.json; the write-up reports it next to
// the key's automatic terms (causeAuto) and lists every run where they disagree.
//   node bench/r4/blind.mjs --task H4 --out <packet dir> --map <map dir> [--seed 27]
//   node bench/r4/blind.mjs --merge <grades.json> --map <map dir>
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shuffle } from '../r1/blind.mjs';
import { mask } from '../r2/blind.mjs';
import { keyOf, RESULTS_DIR } from './bench.mjs';

/** The counted runs of a task in a results folder. */
export const counted = (task, dir = RESULTS_DIR) => readdirSync(dir).filter(f => existsSync(join(dir, f, 'result.json')))
  .map(folder => ({ folder, r: JSON.parse(readFileSync(join(dir, folder, 'result.json'), 'utf8')) })).filter(x => x.r.task === task && x.r.counts);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = n => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : undefined);
  const mapDir = arg('--map');
  if (!mapDir) throw new Error('--map <dir> is required');
  if (arg('--merge')) {
    const map = JSON.parse(readFileSync(join(mapDir, 'map.json'), 'utf8'));
    const grades = JSON.parse(readFileSync(arg('--merge'), 'utf8'));
    for (const g of grades) {
      const file = join(RESULTS_DIR, map[g.id].folder, 'result.json');
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), causeBlind: g.cause, causeBlindNote: g.note ?? '' }, null, 2));
    }
    console.log(`merged ${grades.length} grades`);
  } else {
    const task = arg('--task');
    const out = arg('--out');
    if (!task || !out) throw new Error('--task <id> and --out <dir> are required');
    const key = keyOf(task);
    const items = shuffle(counted(task), Number(arg('--seed') ?? 27)).map((x, i) => ({ id: `g${String(i + 1).padStart(3, '0')}`, ...x }));
    mkdirSync(out, { recursive: true });
    mkdirSync(mapDir, { recursive: true });
    writeFileSync(join(out, 'packet.json'), JSON.stringify({ symptom: key.symptom, keyCause: key.cause, criterion: key.blindCriterion, answers: items.map(x => ({ id: x.id, answer: mask(x.r.finalText ?? '') })) }, null, 2));
    writeFileSync(join(mapDir, 'map.json'), JSON.stringify(Object.fromEntries(items.map(x => [x.id, { folder: x.folder, agent: x.r.agent, arm: x.r.arm, n: x.r.n, causeAuto: x.r.causeAuto }])), null, 2));
    console.log(`${items.length} answers in ${join(out, 'packet.json')}; the map is in ${join(mapDir, 'map.json')} (not for the grader)`);
  }
}
