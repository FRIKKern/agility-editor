// The proof lines this branch changed: each must turn its case red (scripts/text-owner-proof.mjs, only those).
import assert from 'node:assert/strict';
import { test } from 'node:test';
const at = (path) => import(`${process.cwd()}/${path}`);
const [{ freePort }, { author }, { casesOf, titleOf }, { NINE }, { startTestChrome }] = await Promise.all([
  at('test-support/chrome-env.mjs'), at('test-support/text-owner-author.mjs'), at('test-support/text-owner-cases.mjs'),
  at('test-support/text-owner-nine.mjs'), at('scripts/lib/chrome.mjs')]);
const POINTS = [['3'], ['7.3', 'while a box holds words'], ['7.4'], ['8.2']];
const all = casesOf({});
for (const [point, what, names, broken, wrong] of NINE) {
  if (!POINTS.some(([p, part]) => p === point && (!part || what.includes(part)))) continue;
  for (const name of names) test(`${point}, ${what}: ${name}`, { timeout: 120000 }, async (t) => {
    const port = await freePort();
    assert.ok(await startTestChrome(t, port));
    const found = all.find((one) => titleOf(one) === name);
    assert.ok(found, 'there is such a case');
    const a = await author(port, found.at, { ...found.start, broken });
    try {
      const { why } = await found.run(a).catch((error) => ({ why: [error.message] }));
      t.diagnostic(why.join('; ') || 'right');
      if (wrong) assert.match(why.join('; '), wrong); else assert.deepEqual(why, []);
    } finally { await a.close(); }
  });
}
