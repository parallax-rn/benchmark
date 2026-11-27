// Scoped host file relay for A0 (shell-only: pinned AXe 2.0.4 + scoped simctl).
// Same host-validated mailbox pattern as agent-device-relay.mjs so Codex stays inside
// its workspace-write Seatbelt sandbox while interacting only with the dedicated simulator.
import { execFile } from 'node:child_process';
import {
  appendFileSync, closeSync, copyFileSync, chmodSync, fstatSync, ftruncateSync, mkdirSync,
  openSync, readSync, unlinkSync, writeSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { APPROVED_UDID } from './agent-device-relay.mjs';

const bundle = 'com.benchshop.r1';
const maxRequest = 16_384;
const pollMs = 25;
const execute = promisify(execFile);

const AXE_VERBS = new Set([
  'describe-ui', 'tap', 'touch', 'swipe', 'drag', 'draw', 'gesture',
  'type', 'key', 'key-sequence', 'button', 'screenshot', 'batch',
  'list-simulators', '--version', '--help', 'help',
]);
const AXE_DEVICE_VERBS = new Set([
  'describe-ui', 'tap', 'touch', 'swipe', 'drag', 'draw', 'gesture',
  'type', 'key', 'key-sequence', 'button', 'screenshot', 'batch',
]);
const SIMCTL_VERBS = new Set(['list', 'launch', 'terminate', 'get_app_container', 'io', 'openurl', 'ui', 'help']);

function isInsideProject(targetPath, projectDir) {
  if (!targetPath || targetPath.includes('\0')) return false;
  const resolved = isAbsolute(targetPath) ? resolve(targetPath) : resolve(projectDir, targetPath);
  const root = resolve(projectDir);
  return resolved === root || resolved.startsWith(`${root}/`);
}

export function validateAxeArgs(argv, projectDir = '/project') {
  if (!Array.isArray(argv) || argv.length === 0 || argv.length > 48 ||
      argv.some(a => typeof a !== 'string' || a.length > 2048 || a.includes('\0'))) return { error: 'invalid argv' };
  const args = [...argv];
  let idx = 0;
  if (args[idx] === '--output' && args[idx + 1] === 'json') idx += 2;
  const verb = args[idx];
  if (!verb || !AXE_VERBS.has(verb)) return { error: `unsupported axe command ${verb ?? ''}`.trim() };
  let sawUdid = false;
  for (let i = idx + 1; i < args.length; i++) {
    const a = args[i];
    if (a === '--udid' || a === '-u' || a === '--device') {
      const val = args[++i];
      if (val !== APPROVED_UDID) return { error: `unsupported udid ${val ?? ''}`.trim() };
      sawUdid = true;
    } else if (/^(--udid|-u|--device)=/.test(a)) {
      const val = a.slice(a.indexOf('=') + 1);
      if (val !== APPROVED_UDID) return { error: `unsupported udid ${val}` };
      sawUdid = true;
    } else if (a === '--output' || a === '-o') {
      const val = args[++i];
      if (!val || (val !== 'json' && !isInsideProject(val, projectDir))) return { error: `output path outside workspace: ${val ?? ''}`.trim() };
    } else if (/^(--output|-o)=/.test(a)) {
      const val = a.slice(a.indexOf('=') + 1);
      if (!val || (val !== 'json' && !isInsideProject(val, projectDir))) return { error: `output path outside workspace: ${val}` };
    }
  }
  const finalArgs = AXE_DEVICE_VERBS.has(verb) && !sawUdid ? [...args, '--udid', APPROVED_UDID] : args;
  return { error: null, verb, finalArgs };
}

export function validateSimctlArgs(argv, projectDir = '/project') {
  if (!Array.isArray(argv) || argv.length === 0 || argv.length > 32 ||
      argv.some(a => typeof a !== 'string' || a.length > 2048 || a.includes('\0'))) return { error: 'invalid argv' };
  const [verb, ...rest] = argv;
  if (!SIMCTL_VERBS.has(verb)) return { error: `unsupported simctl command ${verb}` };
  if (verb === 'list' || verb === 'help') return { error: null, verb, finalArgs: ['simctl', verb, ...rest] };
  const target = rest[0];
  if (target !== APPROVED_UDID && target !== 'booted') return { error: `unsupported simctl target ${target ?? ''}`.trim() };
  const scoped = [APPROVED_UDID, ...rest.slice(1)];
  if (['launch', 'terminate', 'get_app_container'].includes(verb)) {
    if (scoped[1] !== bundle) return { error: `${verb} requires ${bundle}` };
  }
  if (verb === 'io') {
    if (scoped[1] !== 'screenshot' || !scoped[2] || !isInsideProject(scoped[2], projectDir)) {
      return { error: 'simctl io supports only screenshot inside workspace' };
    }
  }
  return { error: null, verb, finalArgs: ['simctl', verb, ...scoped] };
}

export function startShellRelay({ axeBin, project, outDir, env }) {
  const hostDir = join(outDir, 'shell-host');
  const axeTrace = join(outDir, 'axe.jsonl');
  const simctlTrace = join(outDir, 'simctl.jsonl');
  const audit = join(outDir, 'shell-relay.jsonl');
  const requestPath = join(project, '.r3-shell.request');
  const replyPath = join(project, '.r3-shell.reply');
  mkdirSync(hostDir, { mode: 0o700 });
  const axeLauncher = join(hostDir, 'axe');
  const simctlLauncher = join(hostDir, 'simctl');
  copyFileSync(new URL('./shell-cli.mjs', import.meta.url), axeLauncher);
  copyFileSync(new URL('./shell-cli.mjs', import.meta.url), simctlLauncher);
  chmodSync(axeLauncher, 0o500);
  chmodSync(simctlLauncher, 0o500);
  const requestFd = openSync(requestPath, 'wx+', 0o600);
  let replyFd;
  try { replyFd = openSync(replyPath, 'wx+', 0o600); }
  catch (error) { closeSync(requestFd); unlinkSync(requestPath); throw error; }
  env.PATH = [hostDir, env.PATH].join(':');
  env.R3_SHELL_MAILBOX = project;
  const hostEnv = { HOME: homedir(), PATH: `${dirname(axeBin)}:${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin` };
  const invoke = async (bin, args, timeout = 55_000) => {
    try {
      return { status: 0, ...await execute(bin, args, { cwd: project, env: hostEnv, timeout, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024 }) };
    } catch (error) {
      return {
        status: Number.isInteger(error.code) ? error.code : 1,
        stdout: error.stdout ?? '',
        stderr: error.stderr || (error.killed ? 'Host shell relay exceeded its execution budget.\n' : `${error.code ?? 'Host command failed'}\n`),
      };
    }
  };
  const buffer = Buffer.alloc(maxRequest);
  const seen = new Set();
  const log = (path, row) => appendFileSync(path, `${JSON.stringify(row)}\n`, { mode: 0o600 });
  let pending, failure, closed = false;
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
    let reply, rejected = null;
    if (request.tool === 'axe') {
      const v = validateAxeArgs(request.argv, project);
      if (v.error) {
        rejected = v.error;
        reply = { status: 2, stdout: '', stderr: `shell relay rejected: ${v.error}\n` };
      } else {
        const startedAt = Date.now();
        reply = await invoke(axeBin, v.finalArgs);
        log(axeTrace, { startedAt, finishedAt: Date.now(), verb: v.verb, args: v.finalArgs, ...reply });
      }
    } else if (request.tool === 'simctl') {
      const v = validateSimctlArgs(request.argv, project);
      if (v.error) {
        rejected = v.error;
        reply = { status: 2, stdout: '', stderr: `shell relay rejected: ${v.error}\n` };
      } else {
        const startedAt = Date.now();
        reply = await invoke('/usr/bin/xcrun', v.finalArgs);
        log(simctlTrace, { startedAt, finishedAt: Date.now(), verb: v.verb, args: v.finalArgs, ...reply });
      }
    } else {
      rejected = 'unsupported relay tool';
      reply = { status: 2, stdout: '', stderr: 'shell relay rejected: unsupported relay tool\n' };
    }
    const replyBytes = Buffer.from(JSON.stringify({ id: request.id, ...reply }));
    ftruncateSync(replyFd, 0);
    for (let offset = 0; offset < replyBytes.length;) {
      offset += writeSync(replyFd, replyBytes, offset, replyBytes.length - offset, offset);
    }
    log(audit, { id: request.id, tool: request.tool, admittedAt, repliedAt: Date.now(), status: reply.status, rejected });
  }
  const timer = setInterval(() => {
    if (!pending && !failure) pending = dispatch().catch(error => { failure = error; }).finally(() => { pending = null; });
  }, pollMs);
  return {
    axeTrace, simctlTrace, audit, axeLauncher, simctlLauncher, hostDir,
    async stop() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      await pending;
      closeSync(requestFd);
      closeSync(replyFd);
      for (const path of [requestPath, replyPath, join(project, '.r3-shell.lock')]) {
        try { unlinkSync(path); } catch (error) { if (!['ENOENT', 'EPERM', 'EISDIR'].includes(error.code)) failure ??= error; }
      }
      if (failure) throw failure;
    },
  };
}
