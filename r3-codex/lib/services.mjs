// R3's shop API process: bench/r3/mock-api.mjs sent to `node -` on stdin with its comments removed (R2's lesson: an agent that can read
// the API's file finds the bug's answer there; no real backend's source sits next to the app). Metro, the recording and the simulator
// helpers are R1's (bench/r1/lib/services.mjs).
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_PORT } from '../../r1/lib/services.mjs';

const here = fileURLToPath(new URL('..', import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The API as one program: no comments, no exports, its own listen. */
export function apiProgram(source = readFileSync(join(here, 'mock-api.mjs'), 'utf8')) {
  const main = /\nif \(import\.meta\.url === `file:\/\/\$\{process\.argv\[1\]\}`\) \{[\s\S]*?\n\}\n?/;
  if (!main.test(source)) throw new Error('the API program could not be assembled');
  const body = source.replace(main, '\n').split('\n').filter(l => !/^\s*\/\//.test(l)).map(l => l.replace(/\s+\/\/ .*$/, '')).join('\n').replace(/^export /gm, '');
  return `${body}\ncreateServer(handle).listen(port, '127.0.0.1', () => console.log(\`shop API on http://127.0.0.1:\${port}\`));\n`;
}

export async function startApi(outDir) {
  if (spawnSync('lsof', ['-nP', '-t', `-iTCP:${API_PORT}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).stdout.trim()) throw new Error(`port ${API_PORT} is busy: stop the other mock API first`);
  const child = spawn(process.execPath, ['--input-type=module', '-', '--port', String(API_PORT)], { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdin.end(apiProgram());
  const log = createWriteStream(join(outDir, 'mock-api.log'));
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  const end = Date.now() + 10000;
  while (!(await fetch(`http://127.0.0.1:${API_PORT}/profile`).catch(() => null))?.ok) {
    if (Date.now() > end) throw new Error('the R3 mock API did not come up');
    await sleep(300);
  }
  return {
    stop: () =>
      new Promise(resolve => {
        if (child.exitCode !== null) return resolve();
        child.once('exit', () => resolve());
        child.kill('SIGINT');
        setTimeout(() => child.kill('SIGKILL'), 5000).unref();
      }),
  };
}
