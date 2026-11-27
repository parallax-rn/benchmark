#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { closeSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const dir = process.env.R3_AGENT_DEVICE_MAILBOX;
if (!dir) {
  console.error('R3 agent-device relay is not configured.');
  process.exit(2);
}

const id = randomUUID();
const lock = join(dir, '.r3-agent-device.lock');
let fd;
try {
  fd = openSync(lock, 'wx', 0o600);
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.error('Another agent-device command is pending.');
  process.exit(2);
}

try {
  writeFileSync(join(dir, '.r3-agent-device.request'), JSON.stringify({ id, argv: process.argv.slice(2) }));
  const deadline = Date.now() + 65_000;
  while (Date.now() < deadline) {
    let reply;
    try { reply = JSON.parse(readFileSync(join(dir, '.r3-agent-device.reply'), 'utf8')); }
    catch (error) { if (!(error instanceof SyntaxError)) throw error; }
    if (reply?.id === id) {
      process.stdout.write(reply.stdout);
      process.stderr.write(reply.stderr);
      process.exitCode = reply.status;
      break;
    }
    await sleep(25);
  }
  if (process.exitCode === undefined) {
    console.error('The host agent-device relay did not reply in time.');
    process.exitCode = 1;
  }
} finally {
  closeSync(fd);
  unlinkSync(lock);
}
