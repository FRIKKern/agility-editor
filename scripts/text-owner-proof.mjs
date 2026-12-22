// That the text-owner cases which pass can also fail: each one here runs over an editor with one line changed, or a
// server that writes over anything, and must then say what is wrong. Nothing under src/ changes; the server in front of
// the page hands out the changed line. A line that is no longer there is an error: then this file needs the new one.
//   node --test scripts/text-owner-proof.mjs
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { author, Refused } from '../test-support/text-owner-author.mjs';
import { BREAKS } from '../test-support/text-owner-breaks.mjs';
import { casesOf, titleOf } from '../test-support/text-owner-cases.mjs';
import { startTestChrome } from './lib/chrome.mjs';

const all = casesOf({}), parts = Array.from({ length: 4 }, (_, at) => BREAKS.filter((_, i) => i % 4 === at));
describe('each case refuses a page that is wrong', { concurrency: 4 }, () => {
  for (const [i, part] of parts.entries()) test(`part ${i + 1}`, { timeout: 840000 }, async (t) => {
    const port = await freePort();
    assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
    for (const [name, broken, wrong] of part) await t.test(name, { timeout: 120000 }, async (s) => {
      const found = all.find((one) => titleOf(one) === name);
      assert.ok(found, 'there is such a case');
      const a = await author(port, found.at, { ...found.start, broken });
      try {
        const { why } = await found.run(a).catch((error) => {
          if (error instanceof Refused) return { why: [error.message] };
          throw error;
        });
        s.diagnostic(why.join('; '));
        assert.match(why.join('; '), wrong);
      } finally { await a.close(); }
    });
  });
});
