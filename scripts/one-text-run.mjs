// Every case of "one text", each a test of its own: an author pastes and writes several paragraphs, in a real Chrome.
// scripts/one-text.mjs runs this file and counts.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { groupsOf } from '../test-support/one-text-all.mjs';
import { runCase } from '../test-support/one-text-case.mjs';
import { author } from '../test-support/one-text-tab.mjs';

const groups = groupsOf();
assert.ok(groups.length, 'there are cases to run');

describe('one text', { concurrency: 3 }, () => {
  for (const [name, cases] of groups) test(name, { timeout: 780000 }, async (t) => {
    const page = await author(t);
    for (const each of cases) await runCase(t, page, each);
  });
});
