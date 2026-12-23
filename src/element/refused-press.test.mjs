// Texts that wait in their boxes while the author presses on the canvas. The page can be drawn again before the press
// is over: each text then waits for the release, and none takes the place of another.
import { deepEqual, equal, ok } from 'node:assert/strict';
import test from 'node:test';
import { open, settled } from '../../test-support/recovered-page.mjs';
import { window } from '../../test-support/refused-page.mjs';
import { createM1Page } from '../model/m1-page.js';

const WORDS = { h1: 'Heading words', p1: 'Paragraph words', a1: 'Action words' };
/** @type {[string, (el: any) => void, string[]][]} what happens during the press, and whose place is gone after it */
const DURING = [
  ['another block is dragged',
    el => { el.apply({ op: 'place', frame: el.frame, id: 'img', area: [30, 1, 34, 5] }); }, []],
  ['the page is drawn again', el => { el.refreshValues(); }, []],
  ['it is drawn again twice', el => { el.refreshValues(); el.refreshValues(); }, []],
  ['a block is deleted', el => { el.apply({ op: 'remove-block', id: 'p1' }); }, ['p1']],
  ['the page is replaced', el => { el.section = createM1Page(); }, ['h1', 'p1', 'a1']],
];

for (const ids of [['h1', 'p1'], ['h1', 'p1', 'a1']]) for (const [what, happens, gone] of DURING) {
  test(`${ids.length} texts wait, and ${what} during a press on the canvas: every word is there after`, async t => {
    const page = open(t), { el } = page, canvas = page.find('agility-canvas');
    for (const id of ids) await page.refused(id, WORDS[id]);
    el.accept = async (/** @type {any[]} */ ops) => {
      if (ops.some(({ op }) => op === 'patch-block')) throw new Error('No');
      return { rev: `r${Math.random()}` };
    };
    const send = (/** @type {string} */ type) =>
      canvas.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true }));
    send('pointerdown');
    happens(el);
    await settled();
    send('pointerup');
    await settled();
    await settled();
    const lost = ids.filter(id => gone.includes(id)), kept = ids.filter(id => !gone.includes(id));
    deepEqual(kept.map(id => page.box(id)?.value), kept.map(id => WORDS[id]), 'in their boxes');
    ok(kept.every(id => !page.box(id).readOnly));
    if (!lost.length) return equal(page.slot(), null);
    page.show();
    deepEqual(page.texts().map(([, words]) => words).sort(), lost.map(id => WORDS[id]).sort(), 'in Recovered text');
  });
}
