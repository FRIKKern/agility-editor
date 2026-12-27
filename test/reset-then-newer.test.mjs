// A Reset the server failed at, and then somebody else's page. When the newer version can't be loaded either, the page
// still says why it has to be: nothing of the Reset is unclear any more (src/chrome/standalone-save-state.js). Whole,
// and without a browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { ownPage } from '../test-support/own-page.mjs';

for (const [what, change, why] of /** @type {[string, (p: any) => Promise<any>, string][]} */ ([
  ['a save', (p) => p.write('p1', ' NEW'), 'This page changed somewhere else, so your last edit wasn’t saved.'],
  ['another Reset', (p) => p.reset(), 'This page changed somewhere else, so it wasn’t reset.'],
])) {
  test(`Reset fails, and ${what} meets a newer version: that is still said when it can’t be loaded`, async (t) => {
    const p = await ownPage(t);
    await p.write('h1', ' mine');
    await p.s.settle();
    await p.reset();
    await p.s.answer('no');
    ok(p.line().startsWith('It isn’t clear whether the page was reset.'), p.line());
    p.s.theirs('Theirs');
    await change(p);
    await p.s.settle();
    ok(p.line().startsWith(why), p.line());
    const words = p.words();
    await p.press(p.byId('load-newer'));
    if (p.question()) await p.say('load');
    await p.s.answer('no');
    equal(p.byId('draft-error').textContent,
      `Could not load the newer version. The page is unchanged. The disk is full. ${why}`);
    deepEqual([p.words(), p.stored()[0], p.asks()], [words, 'Theirs', true]);
  });
}
