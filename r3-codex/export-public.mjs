// R3 Codex Luna: the sanitized runs for the public benchmark repository (`r3-codex/results/`), built locally; nothing is pushed by this.
//   node bench/r3-codex/export-public.mjs --out <folder> [--results <ParallaxBench/r3-codex/results>]
// Copies result.json, check.json and transcript.jsonl of every run in runs.csv (counted and excluded) to <out>/sanitized/<run>/ and of the
// earlier A1 agent-device 0.21.41 relay runs to <out>/sanitized-archive-a1-0.21.41/<run>/. Sanitized: the bench folder becomes
// ~/ParallaxBench, the home folder ~, Codex's per-run sandbox folders <sandbox-tmp>, the staged Codex binary <staging-tmp>, the macOS
// user's name <user>, the full name Jane Appleseed, a real iPhone's hardware id <device-id>, e-mail addresses <redacted-email>, keys and
// JWTs <token>. Then every copy is checked: no home path, user name,
// full name, hardware id, e-mail address, the Codex login's tokens or account id. Screen recordings and logs are not copied. Exit 1 on any problem.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOME = homedir();
const USER = userInfo().username;
const FULL_NAME = spawnSync('id', ['-F'], { encoding: 'utf8' }).stdout.trim();
const IMAGE = /("data":"|"image_url":"data:[^"]*base64,)[A-Za-z0-9+/=]+/g;

/** One text as the public repository has it. Image data is left as is. */
export function sanitize(text, { home = HOME, user = USER, fullName = FULL_NAME } = {}) {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(IMAGE)) {
    parts.push(clean(text.slice(last, m.index), home, user, fullName), m[0]);
    last = m.index + m[0].length;
  }
  parts.push(clean(text.slice(last), home, user, fullName));
  return parts.join('');
}

function clean(text, home, user, fullName) {
  let out = text
    .split(`${home}/Documents/Pet/ParallaxBench`).join('~/ParallaxBench')
    .split(home).join('~')
    .replace(/(?:\/private)?\/tmp\/oacp-[^\s"'\\]+/g, '<sandbox-tmp>')
    .replace(/(?:\/private)?\/tmp\/parallax-benchmark-[^\s"'\\]+/g, '<staging-tmp>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<redacted-email>')
    .replace(/\b(?:sk|pk|ghp|gho|xox[bap])-[A-Za-z0-9_-]{16,}\b/g, '<token>')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '<token>');
  if (user && user.length > 2) {
    out = out.split(user).join('<user>');
    // Codex cuts a long output ("... N bytes omitted ...") inside a path, which leaves the user name's tail before "/" or its head after
    // "/Users/"
    const alt = list => list.map(escape).join('|');
    const tails = []; for (let i = 1; i <= user.length - 4; i++) tails.push(user.slice(i));
    const heads = []; for (let i = user.length - 1; i >= 1; i--) heads.push(user.slice(0, i));
    if (tails.length) out = out.replace(new RegExp(`(?:${alt(tails)})(?=/)`, 'g'), '<user>');
    out = out.replace(new RegExp(`/Users/(?:${alt(heads)})(?![A-Za-z0-9._-])`, 'g'), '/Users/<user>');
  }
  // a tool that lists every device names the maintainer's own iPhone ("<Full Name>'s iPhone") with its hardware id
  out = out.replace(/\b0000[0-9A-F]{4}-[0-9A-F]{16}\b/g, '<device-id>');
  if (fullName) {
    out = out.replace(new RegExp(escape(fullName), 'gi'), 'Jane Appleseed');
    const [first, ...rest] = words(fullName);
    if (first) out = out.replace(new RegExp(`\\b${escape(first)}\\b`, 'gi'), 'Jane');
    for (const w of rest) out = out.replace(new RegExp(`\\b${escape(w)}\\b`, 'gi'), 'Appleseed');
  }
  return out;
}
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = name => name.split(/\s+/).filter(w => w.length > 2);

/** What must not be in a published copy. */
export function leaks(text, { home = HOME, user = USER, fullName = FULL_NAME, secrets = [] } = {}) {
  const t = text.replace(IMAGE, '');
  const found = [];
  if (t.includes(home)) found.push('home path');
  if (/\/Users\/(?!me\b|<user>)[A-Za-z0-9._-]+/.test(t)) found.push('a /Users path');
  if (user && t.toLowerCase().includes(user.toLowerCase())) found.push('user name');
  for (const w of words(fullName)) if (new RegExp(`\\b${escape(w)}\\b`, 'i').test(t)) found.push('full name');
  // any 6 characters of the user name or of a word of the full name, as a truncated output leaves them, unless inside a NOISE word
  for (const name of [user, ...words(fullName)].filter(Boolean)) for (let i = 0; i + 6 <= name.length; i++) {
    for (const m of t.matchAll(new RegExp(escape(name.slice(i, i + 6)), 'gi'))) {
      const frag = m[0].toLowerCase();
      const noise = NOISE.some(w => w.includes(frag) && t.slice(m.index - w.indexOf(frag), m.index - w.indexOf(frag) + w.length).toLowerCase() === w);
      if (!noise) { found.push('part of a name'); break; }
    }
  }
  if (/\b0000[0-9A-F]{4}-[0-9A-F]{16}\b/.test(t)) found.push('a hardware device id');
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(t)) found.push('e-mail address');
  for (const s of secrets) if (s && s.length > 8 && t.includes(s)) found.push('codex login secret');
  return [...new Set(found)];
}

// English words that hold 6 characters of the maintainer's names (checked over the whole R3 Codex export); a match inside one is not a leak
const NOISE = ['equivalent', 'sentinel'];

const FILES = ['result.json', 'check.json', 'transcript.jsonl'];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
  const out = arg('--out');
  const src = arg('--results') ?? join(HOME, 'ParallaxBench', 'r3-codex', 'results');
  if (!out) throw new Error('usage: export-public.mjs --out <folder> [--results <folder>]');
  const runsCsv = join(out, 'runs.csv');
  if (!existsSync(runsCsv)) throw new Error(`${runsCsv} not found: the run list comes from the public runs.csv`);
  const counted = readFileSync(runsCsv, 'utf8').trim().split('\n').slice(1).map(l => l.split(',')[0]);
  // the earlier A1 relay runs (0.21.41): every A1 run that is neither a pilot nor in runs.csv
  const archive = readdirSync(src).filter(r => /-A1-codex-n\d+$/.test(r) && !counted.includes(r)
    && existsSync(join(src, r, 'result.json')) && JSON.parse(readFileSync(join(src, r, 'result.json'), 'utf8')).pilot === false);
  let auth = {};
  try { auth = JSON.parse(readFileSync(join(HOME, '.codex', 'auth.json'), 'utf8')); } catch {}
  const secrets = [auth.OPENAI_API_KEY, ...Object.values(auth.tokens ?? {})].filter(v => typeof v === 'string');
  const problems = [];
  let files = 0;
  for (const [dir, runs] of [['sanitized', counted], ['sanitized-archive-a1-0.21.41', archive]]) {
    rmSync(join(out, dir), { recursive: true, force: true });
    for (const run of runs) for (const f of FILES) {
      if (!existsSync(join(src, run, f))) { problems.push(`${run}/${f}: missing`); continue; }
      const text = sanitize(readFileSync(join(src, run, f), 'utf8'));
      const bad = leaks(text, { secrets });
      if (bad.length) { problems.push(`${dir}/${run}/${f}: ${bad.join(', ')}`); continue; }
      mkdirSync(join(out, dir, run), { recursive: true });
      writeFileSync(join(out, dir, run, f), text);
      files++;
    }
  }
  // the public numbers once more
  for (const f of ['runs.csv', 'summary.json', 'summary.md']) if (existsSync(join(out, f))) {
    const bad = leaks(readFileSync(join(out, f), 'utf8'), { secrets });
    if (bad.length) problems.push(`${f}: ${bad.join(', ')}`);
  }
  console.log(`${out}: ${counted.length} runs, ${archive.length} archived runs, ${files} files; ${problems.length} problems`);
  for (const p of problems) console.log(`problem: ${p}`);
  process.exit(problems.length ? 1 : 0);
}
