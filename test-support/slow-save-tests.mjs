// Someone who types on while the page is being saved, in a real Chrome and with a server that answers late: every
// letter is on the page, in what is stored and there after a reload, in order, and each paragraph is one Undo. The
// same for Agility's own page and for an app that mounts the editor.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { findChrome } from '../scripts/lib/chrome.mjs';
import { until } from './dev-editor-tab.mjs';
import { CTRL, NEXT, REDO, slowWriter, START } from './slow-save.mjs';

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
  ['Undo, and then writing where it left the author', async ({ race, press }) => {
    await race('Two', 50);
    await press('Escape');
    await press('z', CTRL);
    await press('Enter');
    await sleep(300);
    await press('End');
    await race(' more', 50);
  }, ['One more']],
  ['Undo, Redo, and then writing', async ({ race, press }) => {
    await race('Two', 50);
    await press('Escape');
    await press('z', CTRL);
    await press('z', REDO);
    await press('Enter');
    await sleep(300);
    await press('End');
    await race(' more', 50);
  }, ['One', 'Two more']],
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
      const { begin, slow, race, press, three, rest, page, warns, watchCaret, strays, place } =
        await slowWriter(t, mounted);
      const all = [START, ...TEN];
      const undoAll = async (places = true) => {
        for (let left = TEN.length - 1; left >= 0; left--) {
          await press('z', CTRL);
          await rest(150);
          assert.deepEqual(await page(), [...all.slice(0, left + 1), NEXT], 'one Undo for each paragraph');
          if (places) assert.equal(await place(), all[left], 'at the paragraph above the one that went');
        }
      };
      await begin();
      await slow(answer);
      await press('Enter');
      await sleep(40);
      await watchCaret();
      await race(TEN.join('\n'), gap);
      assert.equal(await warns(), true, 'leaving now asks first');
      await sleep(answer * 2 + 700); // The answers come while the last paragraph is still open.
      const [stray, frames] = await strays();
      t.diagnostic(`the caret was elsewhere in ${stray.length} of ${frames} frames: ${stray.slice(0, 5).join(' | ')}`);
      await press('Escape');
      await slow(0);
      await rest();
      const want = [...all, NEXT];
      if (String(await page()) === String(want)) {
        await undoAll();
        for (let more = 1; more <= TEN.length; more++) {
          await press('z', REDO);
          await rest(150);
          assert.deepEqual(await page(), [...all.slice(0, more + 1), NEXT], 'one Redo for each paragraph');
          assert.equal(await place(), all[more], 'at the paragraph that came back');
        }
      }
      const got = await three();
      const typed = (/** @type {string[]} */ words) => words.slice(1, -1).join('');
      t.diagnostic(`lost: ${got.map((words) => lost(TEN.join(''), typed(words))).join(', ')} of ${LETTERS}`
        + ` (page, stored, reload); stored: ${got[1].slice(1, -1).join(', ')}`);
      assert.deepEqual(got, [want, want, want]);
      assert.deepEqual(stray, [], 'the caret stays after the last letter, in sight');
      assert.ok(frames > 20, `${frames} frames`);
      assert.equal(await warns(), false, 'all is stored');
      // Agility's own page keeps Undo through the reload.
      await rest();
      if (!mounted) await undoAll(false);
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

  test('a letter is being composed when the answers come', options, async (t) => {
    const { begin, slow, race, press, send, three, evaluate } = await slowWriter(t, mounted);
    const compose = (/** @type {string} */ text) =>
      send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await begin();
    await slow(600);
    await race('\nOne\nTwo ', 50);
    await compose('か');
    await sleep(1500);
    await compose('かさ');
    assert.equal(await evaluate('document.activeElement.value'), 'Two かさ', 'it goes on in the same text');
    await send('Input.insertText', { text: '傘' });
    await press('Escape');
    const want = [START, 'One', 'Two 傘', NEXT];
    assert.deepEqual(await three(), [want, want, want]);
  });

  // When nobody says which version is there now, the Paper app offers to try again as well.
  const UNNAMED = '409, no version named', FAILS = ['500', 'lost', '422', '409', ...mounted ? [UNNAMED] : []];
  for (const how of FAILS) test(`saves that fail meanwhile: ${how}`, options, async (t) => {
    const { begin, race, press, refuse, said, page, saved, three, rest, warns } = await slowWriter(t, mounted);
    await begin();
    await refuse(how);
    await race('\nOne\nTwo\nThree and so on', 50);
    await until(said, 'the word that it is not saved').catch(() => {});
    const want = [START, 'One', 'Two', 'Three and so on', NEXT];
    t.diagnostic(`page: ${JSON.stringify(await page())}; ${await said()}`);
    assert.deepEqual(await page(), want, 'every letter is on the page');
    const word = { 409: 'conflict', [UNNAMED]: 'conflict, or try again' }[how];
    assert.equal(await said(), word ?? 'failed');
    assert.equal(await warns(), true, 'leaving now asks first');
    if (!word) await refuse('');
    await press('Escape'); // The next step sends it all again, but never over another version.
    if (!word) {
      assert.deepEqual(await three(), [want, want, want]);
      return assert.deepEqual([await said(), await warns()], ['', false], 'nothing is left to save');
    }
    await rest();
    assert.deepEqual([await page(), await saved(), await warns()], [want, [START, NEXT], true]);
  });
}
