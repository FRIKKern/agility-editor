// A block that is carried with a text open in it. The page is drawn round an open text, so its block isn't replaced
// when an app has answered: what is in the hand lands all the same, once, and the words are still there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { open, quiet, sleep, view } from '../test-support/held-article.mjs';

const TEXT = '[data-slot=agility-text]';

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
    const { style, children } = page.node(id);
    deepEqual([style.outline, style.opacity, ...[...children].map((part) => part.style.visibility)]
      .filter(Boolean), [], 'and nothing of it is hidden');
  });
}
