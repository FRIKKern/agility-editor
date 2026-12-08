import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

test('npm run tui renders a frame and exits when stdin is closed', () => {
  const result = spawnSync('npm', ['run', 'tui'], {
    cwd: new URL('../../', import.meta.url),
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /AGILITY\s+\/\s+EDITOR/);
  assert.doesNotMatch(result.stderr, /Detected unsettled top-level await/);
});
