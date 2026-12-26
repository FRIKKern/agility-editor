// The repo's own types and checks, in the lab.
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { equal } from 'node:assert/strict';
for (const [name, args] of [['types', ['node_modules/typescript/bin/tsc', '-p', 'jsconfig.json']],
  ['checks', ['scripts/check.mjs']]]) test(name, { timeout: 300000 }, () => {
  const { status, stdout, stderr } = spawnSync(process.execPath, args, { encoding: 'utf8' });
  equal(status, 0, (stdout + stderr).split('\n').filter((l) => !l.startsWith('ok')).slice(0, 30).join(' / '));
});
