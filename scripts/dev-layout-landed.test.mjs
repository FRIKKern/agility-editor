// Polish window 76 (left out of #578). Layout → Row 2 on the top heading closes the row it leaves, as a drag and a
// key move do, so the heading is in row 1 again. The Row field kept "2" and nothing was said. Now the Row field shows
// the row the heading is in, and a status under the Row box says why, in a key move's words. Light and dark, at
// 390 px with 200 % text and at 1440. Polish window 78: that put the heading back in row 1 with the paragraph slid up
// under it. The row now stays while the heading sits on the paragraph: Row shows 2, and the status says the overlap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OPEN_DETAILS } from '../test-support/details.mjs';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { EDITOR, LOOKS, devLooks, lookName } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPEN = '.inspector [data-slot=agility-place-disclosure]';
const TOGGLE = '.inspector [data-slot=agility-place-toggle] [data-slot=button]';
const ROW = `${OPEN} input[name=row]`;
const SAID = `${OPEN} [data-slot=agility-place-said]`;
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
// The words under the Row box, and whether they and Row show whole in the sheet.
const SHOWN = `(() => {
  const sheet = document.querySelector('main > .inspector').getBoundingClientRect();
  const whole = (el) => {
    const r = el.getBoundingClientRect();
    return el.checkVisibility() && r.top >= Math.max(sheet.top, 0) && r.bottom <= Math.min(sheet.bottom, innerHeight);
  };
  return { row: ${q(ROW)}.value, said: ${q(SAID)}.textContent, role: ${q(SAID)}.getAttribute('role'),
    whole: whole(${q(SAID)}) && whole(${q(ROW)}), focus: document.activeElement === ${q(ROW)} };
})()`;

test('Row 2 on the top block: Row shows where it lands, and the editor says what it overlaps', {
  skip: !findChrome(), timeout: 240000,
}, async (t) => {
  const tab = await devLooks(t);
  const { evaluate, open, saved, draft, still, shot, sideways, wait } = tab;
  const { press } = keyboard(tab);
  for (const at of LOOKS) {
    await t.test(lookName(at), async () => {
      const frame = at[1];
      await open(at);
      await evaluate(`(${EDITOR}.select(['h1']), ${EDITOR}.focusBlock('h1'))`);
      // By keys: at 390 px and 200 % text the button sits below the sheet's scrolled part, where a press can't reach.
      await evaluate(OPEN_DETAILS); // on a phone Layout is in the form
      await evaluate(`(${q(TOGGLE)}.focus(), true)`);
      await press('Enter');
      await wait(`!${q(OPEN)}.hidden && document.activeElement === ${q(ROW)}`);
      assert.equal(await evaluate(`${q(ROW)}.value`), '1');
      await evaluate(`(${q(ROW)}.focus(), ${q(ROW)}.select(), true)`);
      await press('2');
      await wait(`${q(ROW)}.value === '2'`);
      const was = await evaluate(`${EDITOR}.rev`);
      await press('Enter');
      await saved(was);
      await still();
      const [row] = (await draft()).section.layout.frames[frame].places.h1.area;
      assert.equal(row, 2, 'the heading is in row 2, over the paragraph: the row it left stays');
      // The sheet settles its height and scroll for a frame or two after the save.
      await wait(`${SHOWN}.whole`, 3000).catch(() => {});
      const shown = await evaluate(SHOWN);
      t.diagnostic(JSON.stringify(shown));
      if (!shown.whole) t.diagnostic(await evaluate(`JSON.stringify([${q(SAID)}, ${q(ROW)},
        document.querySelector('main > .inspector')].map((el) => { const r = el.getBoundingClientRect();
        return [Math.round(r.top), Math.round(r.bottom), el.scrollTop]; }).concat([innerHeight, scrollY]))`));
      await shot('layout-landed');
      assert.deepEqual(shown, { row: '2', said: 'Overlaps Paragraph: one hides part of the other.', role: 'status',
        whole: true, focus: true }, 'Row shows where the heading is, and the words say what it covers, in view');
      assert.equal(await sideways(), true, 'no sideways page');
    });
  }
});
