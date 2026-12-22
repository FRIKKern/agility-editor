// Older types got their words on Web alone. Email, its text part, Terminal and the export give the same bytes as
// before for each example, each ordinary block and the cases where a shared reader could tell the difference. The
// hashes were made on the code from before (test-support/mail-and-terminal.mjs). Pure Node and jsdom.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BLOCKS, hashesBefore, hashesNow } from '../test-support/mail-and-terminal.mjs';

test('Email, its text part, Terminal, the export and their names for blocks are what they were', () => {
  const before = hashesBefore(), now = hashesNow(), names = Object.keys(BLOCKS);
  assert.ok(names.length > 190, `${names.length} blocks`);
  assert.deepEqual(Object.keys(before), ['names', 'email', 'email, text part', 'terminal', 'export']);
  const changed = Object.entries(before).flatMap(([route, all]) => {
    assert.equal(all.length, 8 * names.length, `one hash for each block, ${route}`);
    return names.filter((_, i) => all.slice(8 * i, 8 * i + 8) !== now[route].slice(8 * i, 8 * i + 8))
      .map((name) => `${name}, ${route}`);
  });
  assert.deepEqual(changed, []);
});
