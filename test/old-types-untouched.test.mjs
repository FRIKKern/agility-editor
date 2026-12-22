// Older types got their words on Web alone. Email, its text part, Terminal and the export give the same bytes as
// before for each example, each ordinary block and the cases where a shared reader could tell the difference. The
// hashes were made on the code from before (test-support/mail-and-terminal.mjs). Pure Node and jsdom.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BLOCKS, hashesBefore, hashesNow } from '../test-support/mail-and-terminal.mjs';

test('Email, its text part, Terminal and the export are what they were, byte for byte', () => {
  const before = hashesBefore(), now = hashesNow(), routes = ['email', 'email, text part', 'Terminal', 'the export'];
  assert.deepEqual(Object.keys(before), Object.keys(BLOCKS));
  assert.ok(Object.keys(BLOCKS).length > 190, `${Object.keys(BLOCKS).length} blocks`);
  const changed = Object.keys(now).flatMap((name) => now[name].split(' ').flatMap((hash, i) =>
    hash === before[name].split(' ')[i] ? [] : [`${name}, ${routes[i]}`]));
  assert.deepEqual(changed, []);
});
