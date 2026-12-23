// A block that is carried with a text open in it. The page is drawn round an open text, so its block isn't replaced
// when an app has answered: what is in the hand lands all the same, once, and the words are still there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { open, quiet, sleep, view } from '../test-support/held-article.mjs';

const TEXT = '[data-slot=agility-text]';

for (const count of [1, 4]) for (const answer of ['yes', 'no']) {
  test(`${count} on the page: an app says ${answer} to a block with a refused text open in it`, async (t) => {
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
    equal(page.held(), true, 'it waits where it was let go');
    equal(waiting.length, 1);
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
