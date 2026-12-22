// Someone who types on while the page is being saved, in a real Chrome and with a server that answers late: every
// letter is on the page, in what is stored and there after a reload, in order, and each paragraph is one Undo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR } from '../test-support/dev-editor-tab.mjs';
import { CTRL, NEXT, slowWriter, START } from '../test-support/slow-save.mjs';
import { findChrome } from './lib/chrome.mjs';

const TEN = ['Oil', 'Wick', 'Tea', 'Rye', 'Jam', 'Salt', 'Soap', 'Ink', 'Rope', 'Wax'];
const options = { timeout: 120000, skip: !findChrome() }, LETTERS = TEN.join('').length;
/** How many letters of `want` are not in `got`, in order. @param {string} want @param {string} got */
const lost = (want, got) => {
  let row = new Array(got.length + 1).fill(0);
  for (const a of want) row = row.reduce((/** @type {number[]} */ next, _, j) => {
    next.push(!j ? 0 : a === got[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]));
    return next;
  }, []);
  return want.length - row[got.length];
};

for (const answer of [300, 1500]) for (const gap of [25, 50, 100]) {
  test(`ten short paragraphs, an answer after ${answer} ms, a key each ${gap} ms`, options, async (t) => {
    const { begin, slow, race, press, three, rest, page } = await slowWriter(t);
    await begin();
    await slow(answer);
    await race(['', ...TEN].join('\n'), gap);
    await press('Escape');
    const all = await three(), want = [START, ...TEN, NEXT];
    const typed = (/** @type {string[]} */ words) => words.slice(1, -1).join('');
    t.diagnostic(`lost: ${all.map((words) => lost(TEN.join(''), typed(words))).join(', ')} of ${LETTERS}`
      + ` (page, stored, reload); stored: ${all[1].slice(1, -1).join(', ')}`);
    assert.deepEqual(all, [want, want, want]);
    // Undo is kept through the reload.
    await rest();
    for (let left = TEN.length - 1; left >= 0; left--) {
      await press('z', CTRL);
      await rest(150);
      assert.deepEqual(await page(), [START, ...TEN.slice(0, left), NEXT], 'one Undo for each paragraph');
    }
  });
}

/** What someone does right after Enter has started a save, and what must then be there.
 * @type {[string, (page: Awaited<ReturnType<typeof slowWriter>>) => Promise<unknown>, string[]][]} */
const CASES = [
  ['Backspace', async ({ press, race }) => { await press('Backspace'); await race('s', 50); }, ['Ones']],
  ['Enter twice', async ({ race }) => race('\nTwo', 50), ['One', 'Two']],
  ['Shift and Enter in the middle of a line', async ({ race, press }) => {
    await race('Two', 50);
    await press('Enter', 8);
    await race('three', 50);
  }, ['One', 'Two\nthree']],
  ['a paste', async ({ race, paste }) => { await paste('Pasted'); await race(' on', 50); }, ['One', 'Pasted on']],
  ['Escape, and then the last paragraph', async ({ race, press, open }) => {
    await race('Two', 50);
    await press('Escape');
    await open('p2');
    await sleep(300);
    await press('End');
    await race('Three', 50);
  }, ['One', 'Two', '+Three']],
  ['a press on the last paragraph', async ({ race, press, open }) => {
    await race('Two', 50);
    await open('p2');
    await sleep(300);
    await press('End');
    await race('Three', 50);
  }, ['One', 'Two', '+Three']],
];
for (const [name, act, words] of CASES) test(`during a save: ${name}`, options, async (t) => {
  const page = await slowWriter(t);
  await page.begin();
  await page.slow(1500);
  await page.race('\nOne\n', 50);
  assert.equal(await page.saving(), true);
  await act(page);
  assert.equal(await page.saving(), true, 'it all fits in one save');
  await page.press('Escape');
  const more = words.at(-1)?.startsWith('+') ? words.at(-1)?.slice(1) : '';
  const want = [START, ...more ? words.slice(0, -1) : words, NEXT + more], all = await page.three();
  t.diagnostic(`stored: ${JSON.stringify(all[1])}`);
  // A line break in a paragraph has no letter of its own on the page.
  const flat = (/** @type {string[]} */ list) => list.map((text) => text.replaceAll('\n', ''));
  assert.deepEqual([flat(all[0]), all[1], flat(all[2])], [flat(want), want, flat(want)]);
});

for (const status of [500, 409]) test(`a save that ends in ${status} meanwhile`, options, async (t) => {
  const { begin, race, press, evaluate, page, saved, three, rest } = await slowWriter(t);
  await begin();
  await evaluate(`(() => { const send = window.fetch;
    window.fetch = async (path, init) => {
      if (init?.method !== 'PUT') return send(path, init);
      window.fetch = send;
      await new Promise((done) => setTimeout(done, 600));
      return new Response('{"error":"No room"}', { status: ${status} });
    }; })()`);
  await race('\nOne\nTwo\nThree and so on', 50);
  const marked = await evaluate(`[${EDITOR}.getAttribute('draft-unsaved'),
    document.querySelector('#draft-error').textContent]`);
  const want = [START, 'One', 'Two', 'Three and so on', NEXT];
  t.diagnostic(`page: ${JSON.stringify(await page())}; ${JSON.stringify(marked)}`);
  assert.deepEqual(await page(), want, 'every letter is on the page');
  if (status === 409) {
    assert.equal(marked[0], 'conflict');
    assert.match(marked[1], /changed somewhere else/);
    await press('Escape');
    await rest();
    assert.deepEqual([await page(), await saved()], [want, [START, NEXT]], 'and is not written over the other version');
    return;
  }
  assert.equal(marked[0], '');
  assert.match(marked[1], /Your edits are still here/);
  await press('Escape'); // The next step sends it all again.
  assert.deepEqual(await three(), [want, want, want]);
});
