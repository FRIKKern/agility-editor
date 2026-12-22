// The pasting cases: each text of one-text-cases.json in an empty paragraph, in the middle of one, and over selected
// words. Ctrl+V is the browser's own paste, from its own clipboard.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { between } from './one-text-blocks.mjs';
import { around, PLACES, pasted, readCases } from './one-text-judge.mjs';
import { SHIFT } from './one-text-tab.mjs';

/** The cases of a file, the shared ones when none is named. @param {string} [file]
 * @returns {import('./one-text-case.mjs').Case[]} */
export const pasteCases = (file) => /** @type {(keyof typeof PLACES)[]} */ (Object.keys(PLACES)).flatMap((place) =>
  readCases(file ? resolve(file) : undefined).map((each) => {
    const { words, from, select } = PLACES[place];
    return { name: each.name, place, counts: each.counts, blocks: between(words), want: pasted(each, place),
      rule: { signs: each.signs, refusable: each.refusable, blank: !words,
        start: around(words ? [{ text: words }] : []) },
      async act(page) {
        await page.copy(each);
        await page.open(words, { right: from });
        if (select) await page.hit('ArrowRight', SHIFT, select);
        const before = await page.notes();
        page.counts.total = 0;
        await page.paste();
        const said = await page.heard(before);
        await page.rest(400);
        // A page busy with a long text may only tell once it is done.
        said.push(...(await page.notes()).filter((words) => !before.includes(words)));
        const [came, ...more] = await page.pastes();
        assert.ok(came && !more.length, 'the browser pasted once');
        const lines = (/** @type {string} */ text) => text.replace(/\r\n/g, '\n');
        assert.equal(lines(came.plain), lines(each.plain), 'all of the plain text came');
        assert.equal(!!came.html, !!each.html, 'with its formatting, if it has any');
        return { said };
      } };
  }));
