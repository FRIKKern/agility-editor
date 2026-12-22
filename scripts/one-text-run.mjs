// Every case of "one text", each a test of its own: an author pastes and writes several paragraphs, in a real Chrome.
// scripts/one-text.mjs runs this file and counts; ONE_TEXT_CASES runs the pasting cases of another file instead.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { JOURNEY_CASES } from '../test-support/one-text-journeys.mjs';
import { KEY_CASES } from '../test-support/one-text-keys.mjs';
import { pasteCases } from '../test-support/one-text-pastes.mjs';
import { author, runCase } from '../test-support/one-text-tab.mjs';

const other = process.env.ONE_TEXT_CASES, pastes = pasteCases(other);
/** @type {[string, typeof pastes][]} */ const groups = [...new Set(pastes.map((each) => each.place))]
  .map((place) => [`pasted: ${place}`, pastes.filter((each) => each.place === place)]);
if (!other) groups.push(['keys', KEY_CASES], ['longer', JOURNEY_CASES]);

describe('one text', { concurrency: 3 }, () => {
  for (const [name, cases] of groups) test(name, { timeout: 780000 }, async (t) => {
    assert.ok(cases.length, 'there are cases to run');
    const page = await author(t);
    for (const each of cases) await runCase(t, page, each);
  });
});
