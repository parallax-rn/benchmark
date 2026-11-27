import { execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync, closeSync, copyFileSync, chmodSync, fstatSync, ftruncateSync, mkdirSync,
  openSync, readFileSync, readSync, unlinkSync, writeFileSync, writeSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

export const APPROVED_UDID = '1B517349-AB15-4B98-B0B9-7E328FB06475';
const bundle = 'com.benchshop.r1';
const archivePin = '550318117cdc341c023cbad61c333489cd69583f86ae85ae923d231c2cd2f73a1bf5e7874956094d54a0c9d2da0e7d9cd9a307dcdb821ebd6f2ef67606097b53';
const maxRequest = 16_384;
const pollMs = 25;
const execute = promisify(execFile);

// Keep option names explicit. In particular the native CLI accepts provider,
// transport, launch arguments and host output paths on otherwise normal verbs.
const readFlags = ['--raw', '--depth:', '-d:', '--scope:', '-s:'];
const settle = ['--settle', '--settle-quiet:', '--timeout:'];
const stabilization = '--no-post-gesture-stabilization';
const commands = {
  help: [], apps: [], open: ['--foreground', '--relaunch', stabilization],
  snapshot: [...readFlags, '-i', '--diff', '--actions', '--force-full', '--observe-only'],
  screenshot: ['--overlay-refs', '--crop-on:', '--pixel-density:', '--scale:', '--no-stabilize'],
  appstate: [], get: readFlags, is: readFlags, wait: readFlags,
  find: ['--first', '--last', '--raw', '--depth:', '-d:'],
  press: [...readFlags, ...settle, '--count:', '--hold-ms:', '--interval-ms:', '--double-tap', '--verify'],
  click: [...readFlags, ...settle, '--count:', '--hold-ms:', '--interval-ms:', '--double-tap', '--verify'],
  longpress: [...readFlags, ...settle], fill: [...readFlags, ...settle], type: [],
  back: settle,
  scroll: [...settle, stabilization, '--until:', '--max-passes:', '--pixels:', '--duration-ms:'],
  swipe: ['--count:', '--pause-ms:', '--pattern:', stabilization],
  gesture: ['--count:', '--hold-ms:', '--pointer-count:', '--pause-ms:', stabilization],
};

export function validateAgentDeviceArgs(argv) {
  if (!Array.isArray(argv) || argv.length === 0 || argv.length > 48 ||
      argv.some(arg => typeof arg !== 'string' || arg.length > 2048 || arg.includes('\0'))) return 'invalid argv';
  const [command, ...args] = argv;
  if (!Object.hasOwn(commands, command)) return 'unsupported command';
  const flags = [...commands[command], '--json'];
  const operands = [];
  const isFlag = arg => arg.startsWith('-') && !/^-\d+(?:\.\d+)?$/.test(arg);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!isFlag(arg)) {
      operands.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const name = eq < 0 ? arg : arg.slice(0, eq);
    if (flags.includes(name + ':')) {
      const value = eq < 0 ? args[++i] : arg.slice(eq + 1);
      if (!value || isFlag(value)) return `invalid value for ${name}`;
    } else if (eq >= 0 || !flags.includes(name)) {
      return `unsupported option ${name}`;
    }
  }
  if (command === 'open' && (operands.length !== 1 || operands[0] !== bundle)) return 'open requires the benchmark bundle';
  if (['apps', 'appstate', 'snapshot', 'screenshot', 'back'].includes(command) && operands.length) return 'unexpected positional argument';
  if (command === 'help' && (operands.length > 1 || operands.some(item => !/^[a-z-]+$/.test(item)))) return 'invalid help topic';
  return null;
}

export function startAgentDeviceRelay({ archive, project, outDir, env }) {
  const bytes = readFileSync(archive);
  if (createHash('sha512').update(bytes).digest('hex') !== archivePin) throw new Error('agent-device archive does not match the pinned 0.21.41 package');
  const hostDir = join(outDir, 'agent-device-host');
  const state = join(hostDir, 'daemon');
  const trace = join(outDir, 'agent-device.jsonl');
  const audit = join(outDir, 'agent-device-relay.jsonl');
  const requestPath = join(project, '.r3-agent-device.request');
  const replyPath = join(project, '.r3-agent-device.reply');
  mkdirSync(hostDir, { mode: 0o700 });
  // Invoke only the full verified package unpacked outside the shell's writable roots.
  const unpack = spawnSync('/usr/bin/tar', ['-xzf', '-', '-C', hostDir], { input: bytes, timeout: 10_000 });
  if (unpack.status !== 0) throw new Error('could not unpack the pinned agent-device archive');
  const bin = join(hostDir, 'package', 'bin', 'agent-device.mjs');
  const launcher = join(hostDir, 'agent-device');
  copyFileSync(new URL('./agent-device-cli.mjs', import.meta.url), launcher);
  chmodSync(launcher, 0o500);
  const config = join(hostDir, 'agent-device.json');
  writeFileSync(config, '{}\n', { mode: 0o600 });
  // Keep the original inodes open. Neither a replaced mailbox file nor a
  // symlink in the fixture can redirect a host read or write.
  const requestFd = openSync(requestPath, 'wx+', 0o600);
  let replyFd;
  try { replyFd = openSync(replyPath, 'wx+', 0o600); }
  catch (error) { closeSync(requestFd); unlinkSync(requestPath); throw error; }
  env.PATH = [hostDir, env.PATH].join(':');
  env.R3_AGENT_DEVICE_MAILBOX = project;
  const scope = ['--platform', 'ios', '--udid', APPROVED_UDID, '--state-dir', state];
  const hostEnv = { HOME: homedir(), PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`, AGENT_DEVICE_CONFIG: config };
  const invoke = async (args, timeout = 55_000) => {
    try {
      return { status: 0, ...await execute(process.execPath, [bin, ...args], {
        cwd: hostDir, env: hostEnv, timeout, killSignal: 'SIGKILL', maxBuffer: 2 * 1024 * 1024,
      }) };
    } catch (error) {
      return {
        status: Number.isInteger(error.code) ? error.code : 1,
        stdout: error.stdout ?? '',
        stderr: error.stderr || (error.killed ? 'Host CLI exceeded its execution budget.\n' : `${error.code ?? 'Host CLI failed'}\n`),
      };
    }
  };
  const buffer = Buffer.alloc(maxRequest);
  const seen = new Set();
  const log = (path, row) => appendFileSync(path, `${JSON.stringify(row)}\n`, { mode: 0o600 });
  let pending, failure, closed = false, invoked = false;
  async function dispatch() {
    const { size } = fstatSync(requestFd);
    if (size === 0 || size > maxRequest) return;
    let request;
    try {
      const bytes = readSync(requestFd, buffer, 0, size, 0);
      request = JSON.parse(buffer.toString('utf8', 0, bytes));
    } catch (error) {
      if (error instanceof SyntaxError) return;
      throw error;
    }
    if (typeof request?.id !== 'string' || !/^[\da-f-]{36}$/.test(request.id) || seen.has(request.id) || seen.size >= 1024) return;
    seen.add(request.id);
    const admittedAt = Date.now();
    const rejected = validateAgentDeviceArgs(request.argv);
    let reply;
    if (rejected) {
      reply = { status: 2, stdout: '', stderr: `agent-device relay rejected: ${rejected}\n` };
    } else {
      const [command, ...args] = request.argv;
      const appliedScope = command === 'help' ? [] : scope;
      invoked ||= command !== 'help';
      const startedAt = Date.now();
      reply = await invoke([command, ...appliedScope, ...args]);
      log(trace, { startedAt, finishedAt: Date.now(), command, args, scope: appliedScope, ...reply });
    }
    const replyBytes = Buffer.from(JSON.stringify({ id: request.id, ...reply }));
    ftruncateSync(replyFd, 0);
    for (let offset = 0; offset < replyBytes.length;) {
      offset += writeSync(replyFd, replyBytes, offset, replyBytes.length - offset, offset);
    }
    log(audit, { id: request.id, admittedAt, repliedAt: Date.now(), status: reply.status, rejected });
  }
  const timer = setInterval(() => {
    if (!pending && !failure) pending = dispatch().catch(error => { failure = error; }).finally(() => { pending = null; });
  }, pollMs);
  return {
    trace, audit, launcher, bin,
    async stop() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      await pending;
      closeSync(requestFd);
      closeSync(replyFd);
      // Both paths live directly beneath the host-owned project root. Unlink
      // entries without following links or walking model-created directories.
      for (const path of [requestPath, replyPath, join(project, '.r3-agent-device.lock')]) {
        try { unlinkSync(path); } catch (error) { if (!['ENOENT', 'EPERM', 'EISDIR'].includes(error.code)) failure ??= error; }
      }
      if (invoked) {
        const result = await invoke(['daemon', 'stop', '--state-dir', state], 15_000);
        writeFileSync(join(hostDir, 'daemon-stop.json'), JSON.stringify(result, null, 2));
        if (result.status !== 0) failure ??= new Error('scoped agent-device daemon cleanup failed');
      }
      if (failure) throw failure;
    },
  };
}
