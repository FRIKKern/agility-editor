// A new size for a block with a refused text open in it. The handles are hidden while a text is open (layout.css), so
// an author comes here by pressing Enter in the middle of a pull. The block isn't replaced when an app has answered
// (../src/canvas/kept-text.js): it gets its new size all the same, or the old one back, and the words stay.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { open, quiet, sleep, view } from '../test-support/held-article.mjs';

const TEXT = '[data-slot=agility-text]';

for (const answer of ['at once', 'yes', 'no']) for (const away of [false, true]) {
  if (answer === 'at once' && away) continue;
  test(`an app says ${answer} to a new size${away ? ', and the author has chosen something else' : ''}`, async (t) => {
    /** @type {((well: boolean) => void)[]} */ const waiting = [];
    let late = false, rev = 1;
    const yes = () => ({ rev: `${++rev}`, field_revs: {} });
    const page = open(t, 5, { accept: () => !late ? yes() : new Promise((done, fail) => {
      waiting.push((well) => well ? done(yes()) : fail(new Error('No room')));
    }) }), { editor, hand, canvas } = page, id = 'b1';
    editor.focusBlock(id);
    view.document.activeElement?.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const box = /** @type {HTMLTextAreaElement} */ (page.node(id).querySelector(TEXT)), end = box.value.length;
    box.setRangeText(' mine', end, end, 'end');
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    const { value } = box;
    ok(editor.apply({ op: 'patch-block', id, set: { text: 'Theirs' } }, 'Changed'));
    await quiet();
    late = answer !== 'at once';
    const y = page.band(id).top + 40, was = page.node(id).style.cssText;
    await hand.down(page.node(id).querySelector('[data-resize=e]'), { x: 600, y });
    await page.move(540, y);
    await page.move(450, y);
    equal(page.node(id).style.width, '330px', 'it has the size of the hand');
    await page.letGo(450, y);
    ok(box.isConnected && page.node(id).contains(box), 'the text is open still');
    if (late) {
      equal(page.node(id).style.width, '330px', 'it waits');
      if (away) editor.select([]);
      await quiet();
      waiting[0](answer === 'yes');
      await sleep(100);
    }
    const area = editor.section.layout.frames.wide.places[id].area.join(), { style, dataset } = page.node(id);
    equal(area, answer === 'no' ? '2,5,3,21' : '2,5,3,16');
    deepEqual([style.width, style.position, canvas.style.gridTemplateRows], ['', '', ''], 'the hand has let go');
    deepEqual([dataset.area, style.gridColumn], [area, answer === 'no' ? '5 / 21' : '5 / 16'], 'as it is stored');
    if (answer === 'no') equal(style.cssText, was);
    ok(box.isConnected);
    equal(box.value, value);
  });
}
