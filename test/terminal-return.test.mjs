import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountSurfaceSwitch } from '../src/chrome/surface-switch.js';
import { article } from '../test-support/held-article.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

async function page(t, n = 2) {
  const a = await ownPage(t, article(n));
  const { document: doc, editor } = a;
  const p = mountSurfaceSwitch(doc.querySelector('nav'), doc.querySelector('main'), editor);
  p.sync(editor.section, undefined);
  async function web() {
    const item = p.bar.querySelector('[value=web]');
    item.tabIndex = 0;
    item.focus();
    item.parentElement.dispatchEvent(new CustomEvent('valuechange', { detail: { value: 'web' } }));
    item.click();
    await settled();
    ok(p.previews.tui.region.hidden);
  }
  return { ...a, p, web, go: () => a.key('F8', { ctrlKey: true, shiftKey: true }) };
}

test('Escape from Terminal leaves Delete acting on the same group', async t => {
  const { editor, key, go, at } = await page(t);
  editor.focusBlock('b0');
  await key('ArrowDown', { shiftKey: true });
  await key('Delete');
  deepEqual(editor.selected, ['b0', 'b1']);
  await go();
  equal(at().dataset.focusBlock, 'b1');
  await key('Escape');
  equal(at().dataset.blockId, 'b1');
  await key('Delete');
  equal(editor.section.blocks.length, 2);
  deepEqual(editor.selected, ['b0', 'b1']);
});

test('Web keeps the surviving selection when its focused end is removed', async t => {
  const { editor, go, web, at } = await page(t, 4);
  editor.select(['b0', 'b2', 'b3']);
  editor.querySelector('[data-block-id=b2]').focus();
  await go();
  equal(at().dataset.focusBlock, 'b2');
  ok(editor.apply({ op: 'remove-block', id: 'b2' }, 'Removed'));
  await web();
  deepEqual(editor.selected, ['b0', 'b3']);
  ok(editor.selected.includes(at().dataset.blockId));
});

test('a vanished group never hands Delete to an unselected neighbour', async t => {
  const { editor, key, go, at } = await page(t, 4);
  editor.focusBlock('b1');
  await key('ArrowDown', { shiftKey: true });
  deepEqual(editor.selected, ['b1', 'b2']);
  await go();
  equal(at().dataset.focusBlock, 'b2');
  ok(editor.apply(['b1', 'b2'].map(id => ({ op: 'remove-block', id })), 'Removed'));
  await key('Escape');
  await key('Delete');
  deepEqual(editor.section.blocks.map(b => b.id), ['b0', 'b3']);
  deepEqual(editor.selected, []);
});

test('Terminal follows a new paragraph through its save and Escape restores the caret', async t => {
  const { editor, p, key, type, go, s, at } = await page(t);
  editor.focusBlock('b1');
  await key('Enter');
  await key('Enter');
  await type('Fresh');
  at().setSelectionRange(2, 2);
  await go();
  equal(at().dataset.focusBlock, 'b1');
  await s.settle();
  p.sync(s.page.section, undefined);
  match(at().textContent, /Fresh/);
  const id = at().dataset.focusBlock;
  await key('Escape');
  deepEqual([id, editor.selected[0], at().value, at().selectionStart, at().selectionEnd],
    ['paragraph-1', 'paragraph-1', 'Fresh', 2, 2]);
});
