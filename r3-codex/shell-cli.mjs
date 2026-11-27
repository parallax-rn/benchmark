#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { closeSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const mailbox = process.env.R3_SHELL_MAILBOX;
if (!mailbox) {
  process.stderr.write('shell relay error: R3_SHELL_MAILBOX is not set\n');
  process.exit(2);
}
const tool = basename(process.argv[1]);
const lockPath = join(mailbox, '.r3-shell.lock');
const requestPath = join(mailbox, '.r3-shell.request');
const replyPath = join(mailbox, '.r3-shell.reply');
const deadline = Date.now() + 65_000;

let lockFd = null;
while (Date.now() < deadline) {
  try {
    lockFd = openSync(lockPath, 'wx', 0o600);
    break;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    await sleep(25);
  }
}
if (lockFd === null) {
  process.stderr.write('shell relay error: timed out waiting for relay lock\n');
  process.exit(1);
}
const id = randomUUID();
try {
  writeFileSync(requestPath, JSON.stringify({ id, tool, argv: process.argv.slice(2) }));
  while (Date.now() < deadline) {
    let reply;
    try { reply = JSON.parse(readFileSync(replyPath, 'utf8')); }
    catch (error) { if (!(error instanceof SyntaxError)) throw error; }
    if (reply?.id === id) {
      if (reply.stdout) process.stdout.write(reply.stdout);
      if (reply.stderr) process.stderr.write(reply.stderr);
      process.exitCode = Number.isInteger(reply.status) ? reply.status : 1;
      break;
    }
    await sleep(25);
  }
  if (process.exitCode === undefined) {
    process.stderr.write('shell relay error: timed out waiting for host reply\n');
    process.exitCode = 1;
  }
} finally {
  try { closeSync(lockFd); } catch {}
  try { unlinkSync(lockPath); } catch {}
}
