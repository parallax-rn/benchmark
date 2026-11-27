import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leaks, sanitize } from './export-public.mjs';

const who = { home: '/Users/jdoe', user: 'jdoe', fullName: 'John Doe' };

test('export: paths, names, a real iPhone and e-mail are replaced, JSON escapes survive', () => {
  const raw = JSON.stringify({ line: JSON.stringify({
    cmd: '/Users/jdoe/Documents/Pet/ParallaxBench/tools/x && cat /Users/jdoe/.zshrc',
    warn: 'set it in /private/tmp/oacp-501/ab/run-1/config.toml.',
    log: 'Log: /tmp/oacp-501/ab/run-1/x.ndjson\nError',
    bin: '/private/tmp/parallax-benchmark-2026-11-23/codex',
    device: { udid: '00008110-000A1B2C3D4E5F60', name: 'John Doe’s iPhone' },
    owner: '-rw-r--r-- 1 jdoe staff', mail: 'a@b.io',
  }) });
  const out = sanitize(raw, who);
  const inner = JSON.parse(JSON.parse(out).line);
  assert.equal(inner.cmd, '~/ParallaxBench/tools/x && cat ~/.zshrc');
  assert.equal(inner.warn, 'set it in <sandbox-tmp>');
  assert.equal(inner.log, 'Log: <sandbox-tmp>\nError');
  assert.equal(inner.bin, '<staging-tmp>');
  assert.deepEqual(inner.device, { udid: '<device-id>', name: 'Jane Appleseed’s iPhone' });
  assert.equal(inner.owner, '-rw-r--r-- 1 <user> staff');
  assert.equal(inner.mail, '<redacted-email>');
  assert.deepEqual(leaks(out, { ...who, secrets: ['tok_123456789'] }), []);
  assert.deepEqual(leaks(raw, who).sort(), ['a /Users path', 'a hardware device id', 'e-mail address', 'full name', 'home path', 'user name']);
});

test('export: a user name cut by a truncated output is replaced and caught', () => {
  const ada = { home: '/Users/adalovelace', user: 'adalovelace', fullName: 'Ada Lovelace' };
  // the shape of a Codex line whose output was cut inside a path
  const raw = JSON.stringify({ line: JSON.stringify({ aggregated_output:
    '"guid":"8699ad\n... 2246586 bytes omitted ...\nalovelace/ParallaxBench/r1-base/ios/Pods/Headers/x.h\ncd /Users/adalov\n... 12 bytes omitted ...' }) });
  assert.deepEqual(leaks(raw, ada), ['a /Users path', 'part of a name']);
  const out = sanitize(raw, ada);
  assert.equal(JSON.parse(JSON.parse(out).line).aggregated_output,
    '"guid":"8699ad\n... 2246586 bytes omitted ...\n<user>/ParallaxBench/r1-base/ios/Pods/Headers/x.h\ncd /Users/<user>\n... 12 bytes omitted ...');
  assert.deepEqual(leaks(out, ada), []);
});
