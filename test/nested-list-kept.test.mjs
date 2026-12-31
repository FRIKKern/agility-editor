import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { panelPage } from '../test-support/panel-page.mjs';

test('Apply keeps unseen children of other items until the author removes their row', (t) => {
  const drinks = { children: [{ type: 'orderedList', items: ['Tea', 'Coffee'] }] };
  const rest = [
    { children: [{ type: 'bulletList', items: ['Milk'] }], checked: true },
    { children: [{ type: 'paragraph', text: 'Serve hot' }] },
    { children: [{ type: 'recipe', ingredients: ['Water'] }] },
    { children: [{ type: 'list', items: ['Sugar'] }] },
  ];
  const items = ['Rice', drinks, ...rest, { text: ' ', children: [] }];
  const i = panelPage(t, { p1: { type: 'list', ordered: true, start: 3, task: true, items } });
  i.select('p1');
  const before = structuredClone(i.block('p1'));
  const note = () => i.doc.querySelector('[data-slot=agility-list-note]')?.textContent;
  const initial = note();
  i.type('list-item', 'Bread');
  i.button('Apply').click();
  const edited = { ...before, items: ['Bread', drinks, ...rest] };
  deepEqual(i.block('p1'), edited);
  equal(initial, 'Blank item 1 is empty, so it will be dropped when the list is applied.');
  equal(note(), 'Dropped 1 blank item when the list was applied.');
  const warning = i.button('Remove item 2').getAttribute('aria-describedby');
  equal(i.doc.getElementById(warning)?.textContent, 'Removing this item also removes content not shown here.');
  i.press('Remove item 2');
  i.button('Apply').click();
  deepEqual(i.block('p1'), { ...before, items: ['Bread', ...rest] });
  ok(i.editor.undo());
  deepEqual(i.block('p1'), edited);
  ok(i.editor.undo());
  i.select();
  deepEqual(i.block('p1'), before);
});

test('an item with unseen children can be ticked, and the other changes go in with it', (t) => {
  const drinks = { children: [{ type: 'orderedList', items: ['Tea', 'Coffee'] }] };
  const i = panelPage(t, { p1: { type: 'list', ordered: false, task: true, items: ['Rice', drinks] } });
  i.select('p1');
  const box = i.doc.querySelector('[aria-label="Item 2 completed"]');
  box.toggleAttribute('default-checked', true);
  box.dispatchEvent(new i.doc.defaultView.Event('change', { bubbles: true }));
  i.type('list-item', 'Bread');
  i.button('Apply').click();
  deepEqual(i.block('p1').items, ['Bread', { ...drinks, checked: true }]);
});

test('a patch cannot drop content the author never saw from an item with unseen children', (t) => {
  const children = [{ type: 'orderedList', items: ['Tea', 'Coffee'] }];
  const drinks = { children, content: { type: 'orderedList', items: ['Milk'] } };
  const i = panelPage(t, { p1: { type: 'list', ordered: false, task: true, items: ['Rice', drinks] } });
  const patch = (item) => i.editor.apply({ op: 'patch-block', id: 'p1', set: { items: ['Rice', item] } });
  equal(patch({ children, checked: true }), false);
  deepEqual(i.block('p1').items, ['Rice', drinks]);
  equal(patch({ ...drinks, checked: true }), true);
  deepEqual(i.block('p1').items, ['Rice', { ...drinks, checked: true }]);
});
