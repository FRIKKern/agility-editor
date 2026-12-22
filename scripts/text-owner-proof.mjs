// That the text-owner cases can fail, and that a page which is right in another way still passes: each case here runs
// over an editor with a line or two changed, or a server that writes over anything. Nothing under src/ changes; the
// server in front of the page hands out the changed line. A line that is no longer there is an error: then
// test-support/text-owner-breaks.mjs, -box-breaks.mjs, -nine.mjs or -six.mjs needs the new one. TEXT_OWNER_ONLY picks
// proofs by name.
//   node --test scripts/text-owner-proof.mjs
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { author } from '../test-support/text-owner-author.mjs';
import { BOX_BREAKS } from '../test-support/text-owner-box-breaks.mjs';
import { BREAKS } from '../test-support/text-owner-breaks.mjs';
import { casesOf, titleOf } from '../test-support/text-owner-cases.mjs';
import { NINE } from '../test-support/text-owner-nine.mjs';
import { SIX } from '../test-support/text-owner-six.mjs';
import { startTestChrome } from './lib/chrome.mjs';

/** @type {{ title: string, name: string, broken: object, wrong?: RegExp }[]} */
const proofs = [
  ...[...NINE.map((each) => ['review 1', each]), ...SIX.map((each) => ['review 2', each])]
    .flatMap(([review, [point, what, names, broken, wrong]]) => names.map((/** @type {string} */ name) => ({
      title: `${review}, ${point}, ${what}: ${name}`, name, broken, wrong }))),
  ...[...BREAKS, ...BOX_BREAKS].map(([name, broken, wrong]) => ({ title: name, name, broken, wrong })),
];
const all = casesOf({}), wanted = new RegExp(process.env.TEXT_OWNER_ONLY || '');
const chosen = proofs.filter(({ title }) => wanted.test(title));
assert.ok(chosen.length, 'there are proofs to run');
const parts = Array.from({ length: 4 }, (_, at) => chosen.filter((_, i) => i % 4 === at));
describe('each case refuses a page that is wrong', { concurrency: 4 }, () => {
  for (const [i, part] of parts.entries()) test(`part ${i + 1}`, { timeout: 840000 }, async (t) => {
    const port = await freePort();
    assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
    for (const { title, name, broken, wrong } of part) await t.test(title, { timeout: 120000 }, async (s) => {
      const found = all.find((one) => titleOf(one) === name);
      assert.ok(found, 'there is such a case');
      const a = await author(port, found.at, { ...found.start, broken });
      try {
        // A case that never gets to its question says why in its error.
        const { why } = await found.run(a).catch((error) => ({ why: [error.message] }));
        s.diagnostic(why.join('; ') || 'right');
        if (wrong) assert.match(why.join('; '), wrong);
        else assert.deepEqual(why, []);
      } finally { await a.close(); }
    });
  });
});
