// Someone who types on while the page is being saved, in a real Chrome and with a server that answers late: every
// letter is on the page, in what is stored and there after a reload, in order, and each paragraph is one Undo. The
// same for Agility's own page and for an app that mounts the editor.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { findChrome } from '../scripts/lib/chrome.mjs';
import { EDITOR, until } from './dev-editor-tab.mjs';
import { CTRL, NEXT, slowWriter, START } from './slow-save.mjs';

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

/** @param {boolean} mounted in an app, not on Agility's own page */
export function slowSaveTests(mounted) {
  for (const answer of [300, 1500]) for (const gap of [25, 50, 100]) {
    test(`ten short paragraphs, an answer after ${answer} ms, a key each ${gap} ms`, options, async (t) => {
      const { begin, slow, race, press, three, rest, page, warns, evaluate } = await slowWriter(t, mounted);
      const undoAll = async () => {
        for (let left = TEN.length - 1; left >= 0; left--) {
          await press('z', CTRL);
          await rest(150);
          assert.deepEqual(await page(), [START, ...TEN.slice(0, left), NEXT], 'one Undo for each paragraph');
        }
      };
      await begin();
      await slow(answer);
      await race(['', ...TEN].join('\n'), gap);
      assert.equal(await warns(), true, 'leaving now asks first');
      await press('Escape');
      // An app starts a new history when it opens, so there Undo and Redo come before the reload.
      if (mounted) {
        await slow(0);
        await rest();
        if (String(await page()) === String([START, ...TEN, NEXT])) {
          await undoAll();
          for (const _ of TEN) { await evaluate(`${EDITOR}.redo()`); await rest(150); }
        }
      }
      const all = await three(), want = [START, ...TEN, NEXT];
      const typed = (/** @type {string[]} */ words) => words.slice(1, -1).join('');
      t.diagnostic(`lost: ${all.map((words) => lost(TEN.join(''), typed(words))).join(', ')} of ${LETTERS}`
        + ` (page, stored, reload); stored: ${all[1].slice(1, -1).join(', ')}`);
      assert.deepEqual(all, [want, want, want]);
      assert.equal(await warns(), false, 'all is stored');
      // Agility's own page keeps Undo through the reload.
      await rest();
      if (!mounted) await undoAll();
    });
  }

  for (const [name, act, words] of CASES) test(`during a save: ${name}`, options, async (t) => {
    const page = await slowWriter(t, mounted);
    await page.begin();
    await page.slow(1500);
    await page.race('\nOne\n', 50);
    await until(page.saving, 'the save');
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
    const { begin, race, press, refuse, said, page, saved, three, rest, warns } = await slowWriter(t, mounted);
    await begin();
    await refuse(status);
    await race('\nOne\nTwo\nThree and so on', 50);
    await until(said, 'the word that it is not saved').catch(() => {});
    const want = [START, 'One', 'Two', 'Three and so on', NEXT];
    t.diagnostic(`page: ${JSON.stringify(await page())}; ${await said()}`);
    assert.deepEqual(await page(), want, 'every letter is on the page');
    assert.equal(await said(), status === 409 ? 'conflict' : 'failed');
    assert.equal(await warns(), true, 'leaving now asks first');
    await press('Escape'); // The next step sends it all again, but never over another version.
    if (status === 500) return assert.deepEqual(await three(), [want, want, want]);
    await rest();
    assert.deepEqual([await page(), await saved(), await warns()], [want, [START, NEXT], true]);
  });
}
