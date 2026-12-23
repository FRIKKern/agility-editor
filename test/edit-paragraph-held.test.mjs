// A paragraph is carried with its own "Edit paragraph" form open and words in it. What stands in a carried block is
// hidden, and the drop draws the page again: the form must be in sight again, with its words, however the drag ends.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { open, quiet, sleep, view } from '../test-support/held-article.mjs';

const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]', X = 300;
/** Each way a drag ends, and whether the block has another place then.
 * @type {[string, (page: any, y: number) => Promise<unknown>, boolean][]} */
const ENDS = [
  ['it is dropped in another place', (page, y) => page.letGo(X, y + 250), true],
  ['it is dropped where it was', async (page, y) => { await page.move(X, y + 2); await page.letGo(X, y + 2); }, false],
  ['Escape', async (page) => {
    doc.activeElement?.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true,
      cancelable: true }));
    await sleep(60);
  }, false],
  ['the page is drawn again in the middle of it', async (page) => {
    page.editor.refreshValues();
    await sleep(60);
  }, false],
];
for (const [how, end, moves] of ENDS) {
  test(`a paragraph with its own form open is carried: ${how}`, async (t) => {
    const page = open(t, 6), { editor, canvas } = page, order = page.order();
    const binding = mountBindingPanel(editor, doc.querySelector('main'));
    t.after(() => binding.destroy());
    editor.focusBlock('b1');
    doc.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
    const form = canvas.querySelector(FORM), box = form.querySelector('textarea');
    box.value = 'New words';
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    const style = form.getAttribute('style'), y = page.band('b1').top + 10;
    await page.take('b1', X, y);
    await page.move(X, y + 120);
    await page.move(X, y + 250);
    assert.equal(page.held(), true);
    assert.equal(form.style.visibility, 'hidden', 'the block in the hand hides it');
    await end(page, y);
    assert.equal(page.held(), false);
    assert.equal(page.order() !== order, moves);
    assert.ok(canvas.querySelector(`[data-block-id=b1] ${FORM}`) === form, 'the same form, in its block');
    assert.deepEqual([form.getAttribute('style') || '', box.value], [style, 'New words'], 'as it was before');
    // Escape and a new drawing end the drag, not the press: until the button is let go, the form waits.
    page.hand.send(canvas, 'pointerup', { x: X, y });
    await sleep(10);
    editor.focusBlock('b1');
    canvas.querySelector('[data-block-id=b1]').dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter',
      bubbles: true, cancelable: true }));
    assert.ok(doc.activeElement === box, 'the author can go on in it');
    editor.focusBlock('b0');
    await quiet();
    assert.match(JSON.stringify(editor.section.blocks.find((/** @type {any} */ block) => block.id === 'b1')),
      /New words/);
  });
}
