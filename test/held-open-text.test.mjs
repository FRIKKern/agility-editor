// A block that is carried with a text open in it. The page is drawn round an open text, so its block isn't replaced
// when an app has answered: what is in the hand lands all the same, once, and the words are still there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { open, quiet, sleep, view } from '../test-support/held-article.mjs';

const TEXT = '[data-slot=agility-text]';
const key = (/** @type {string} */ key) => view.document.activeElement?.dispatchEvent(
  new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

/** What the author does while the app decides. @type {Record<string, (page: any) => unknown>} */
const MEANWHILE = {
  'nothing else': () => {},
  'a press beside the blocks': async ({ hand, canvas }) => {
    await hand.down(canvas, { x: 5, y: 600 });
    await hand.up(canvas, { x: 5, y: 600 });
  },
  'a press on another block': async ({ hand, canvas, node, band }) => {
    const at = { x: 300, y: band('b1').top + 20 };
    await hand.down(node('b1').firstElementChild, at);
    await hand.up(canvas, at);
  },
  'ArrowDown and Enter on another block': ({ node }) => {
    node('b0').focus();
    key('ArrowDown');
    key('Enter');
  },
  'the app focuses another block and the author presses F2': ({ editor }) => {
    editor.focusBlock('b1');
    key('F2');
  },
  'the app selects another block and the author double clicks': ({ editor, node }) => {
    editor.select(['b1']);
    node('b1').focus();
    node('b1').firstElementChild.dispatchEvent(new view.MouseEvent('dblclick', { bubbles: true }));
  },
  'a click on Start writing in another block': async ({ hand, node, band }) => {
    await hand.click(node('b1').firstElementChild, { x: 300, y: band('b1').top + 20 });
  },
  'a letter on Start writing in another block': ({ editor }) => {
    editor.focusBlock('b1');
    if (key('x')) {
      const box = /** @type {HTMLTextAreaElement} */ (view.document.activeElement);
      box.setRangeText('x', 0, 0, 'end');
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
    }
  },
  'a paste on Start writing in another block': ({ editor, node }) => {
    editor.focusBlock('b1');
    node('b1').dispatchEvent(Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
      { clipboardData: { types: ['text/plain'], getData: () => 'More' } }));
  },
  'nothing is chosen any more': ({ editor }) => editor.select([]),
};
for (const count of [1, 4]) for (const answer of ['yes', 'no'])
for (const [what, meanwhile] of Object.entries(MEANWHILE)) {
  if (count === 1 && what.includes('another block')) continue;
  const title = `${count} on the page: an app says ${answer} to a block with a refused text in it, and meanwhile: ${what}`;
  test(title, async (t) => {
    /** @type {((well: boolean) => void)[]} */ const waiting = [];
    let late = false, rev = 1;
    const yes = () => ({ rev: `${++rev}`, field_revs: {} });
    const page = open(t, count, { accept: () => !late ? yes() : new Promise((done, fail) => {
      waiting.push((well) => well ? done(yes()) : fail(new Error('No room')));
    }) }), { editor } = page, id = 'b0';
    if (what.includes('Start writing')) {
      const section = editor.section;
      section.blocks[1].text = '';
      editor.section = section;
      equal(page.node('b1').dataset.sample, 'text');
    }
    editor.focusBlock(id);
    view.document.activeElement?.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const box = /** @type {HTMLTextAreaElement} */ (page.node(id).querySelector(TEXT));
    box.setRangeText(' mine', 5, 5, 'end');
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    ok(editor.apply({ op: 'patch-block', id, set: { heading: 'Theirs' } }, 'Changed'));
    await quiet();
    equal(editor.section.blocks[0].heading, 'Theirs');
    const { top } = page.band(id), y = top + 40;
    late = true;
    await page.take(id, 300, y);
    await page.move(310, y);
    await page.move(420, y);
    await page.letGo(420, y);
    ok(box.isConnected && page.node(id).contains(box), 'the text is still open, with its words');
    deepEqual([page.held(), page.node(id).dataset.area.split(',')[1]], [false, '9']);
    equal(waiting.length, 1);
    await meanwhile(page);
    await quiet();
    equal(page.held(), false, 'it stays on the page while the app decides');
    equal(editor.section.layout.frames.wide.places[id].area[1], 5);
    waiting[0](answer === 'yes');
    await sleep(100);
    equal(page.held(), false, 'the app has answered');
    equal(page.editor.section.layout.frames.wide.places[id].area[1], answer === 'yes' ? 9 : 5);
    ok(box.isConnected && box.value === 'Title mine');
    if (what.includes('another block')) {
      const other = page.node('b1').querySelector(TEXT);
      ok(other && other === view.document.activeElement);
      if (what.startsWith('a letter')) equal(other.value, 'x');
      if (what.startsWith('a paste')) equal(other.value, 'More');
    }
    const { style, children } = page.node(id);
    deepEqual([style.outline, style.opacity, ...[...children].map((part) => part.style.visibility)]
      .filter(Boolean), [], 'and nothing of it is hidden');
  });
}
