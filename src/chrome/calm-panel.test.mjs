// The real fields and line together. No second set of inputs when Details opens.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { panelPage } from '../../test-support/panel-page.mjs';

test('Heading names the block, Text names the field both visibly and by voice', (t) => {
  const i = panelPage(t);
  i.select('h1');
  i.press('Details');
  const box = i.box('heading');
  equal(i.doc.querySelector('#block-inspector-label')?.textContent, 'Heading');
  equal(box.closest('ui-field')?.querySelector('ui-field-label')?.textContent, 'Text');
  equal(box.getAttribute('aria-label'), 'Text');
});

test('the picture has its address first, then its words, in reading and tab order', (t) => {
  const i = panelPage(t);
  i.select('img');
  i.press('Details');
  const boxes = i.doc.querySelectorAll('.inspector [data-block-type]:not([hidden]) input[name]');
  deepEqual(Array.from(boxes, (box) => box.getAttribute('name')), ['src', 'alt', 'caption']);
});

test('a new picture and its words, filled in from the top, are all kept', (t) => {
  const i = panelPage(t, { img: { src: '/sea.png', alt: 'Wave', caption: 'Calm' } });
  i.select('img');
  i.press('Details');
  const said = { src: '/coast.png', alt: 'My wave', caption: 'Clouds' };
  const names = [...i.doc.querySelectorAll('.inspector [data-block-type]:not([hidden]) input[name]')]
    .map((box) => /** @type {'src' | 'alt' | 'caption'} */ (box.getAttribute('name')));
  equal(names.length, 3);
  for (const name of names) {
    i.type(name, said[name]);
    i.box(name).blur();
  }
  const { src, alt, caption } = i.block('img');
  deepEqual({ src, alt, caption }, said);
});

test('Details by key on a phone goes to Image URL, and the same box survives a change of width', (t) => {
  const i = panelPage(t);
  i.select('img');
  const src = i.box('src');
  i.narrower();
  equal(i.open(), false);
  equal(i.button('Move up').textContent, '↑');
  i.key(i.button('Details'), 'Enter');
  i.button('Details').click();
  equal(i.open(), true);
  equal(i.doc.activeElement === src, true);
});

test('as the line gets tight Alt text goes before the file choice', (t) => {
  const i = panelPage(t);
  i.select('img');
  const alt = i.box('alt'), group = alt.closest('[data-block-type]');
  ok(group);
  const here = (/** @type {Element} */ node) => !node.closest('[data-form]');
  Object.defineProperty(group, 'scrollWidth', { get: () => Number(here(alt) && here(i.button('Choose image…'))) });
  i.press('Details');
  i.press('Details');
  deepEqual([here(alt), here(i.button('Choose image…'))], [false, true]);
});

for (const leave of ['Tab', 'blur', 'Enter', 'Escape', 'Apply', 'Details', 'another block']) {
  test(`Alt text goes in once on ${leave}, and Undo and Redo cover that step`, (t) => {
    const i = panelPage(t), words = 'A sail in the mist';
    i.select('img');
    i.press('Details');
    const before = i.block('img').alt;
    i.type('alt', words);
    equal(i.block('img').alt, before);
    if (leave === 'Tab') i.box('caption').focus();
    else if (leave === 'blur') i.box('alt').blur();
    else if (leave === 'Enter' || leave === 'Escape') i.key(i.box('alt'), leave);
    else if (leave === 'Apply') i.button('Apply').click();
    else if (leave === 'Details') i.press('Details');
    else i.select('p1');
    deepEqual([i.steps.length, i.block('img').alt], [1, words]);
    ok(i.editor.undo());
    equal(i.block('img').alt, before);
    ok(i.editor.redo());
    equal(i.block('img').alt, words);
  });
}

for (const refused of [false, true]) {
  test(`an unfinished description stays through a ${refused ? 'refused' : 'completed'} save and reselection`,
    async (t) => {
      const i = panelPage(t), words = 'The harbour at dusk';
      i.select('img');
      i.press('Details');
      i.type('src', 'wrong address');
      i.type('alt', words);
      const alt = i.box('alt');
      alt.setSelectionRange(3, 3);
      i.editor.setAttribute('draft-saving', 'save');
      await i.said();
      i.editor.removeAttribute('draft-saving');
      i.editor.toggleAttribute('draft-unsaved', refused);
      await i.said();
      deepEqual([i.doc.activeElement === alt, alt.selectionStart, alt.value], [true, 3, words]);
      i.press('Details');
      match(await i.said(), /Image URL not saved/);
      i.select('p1');
      i.select('img');
      deepEqual([i.box('alt').value, i.steps.length], [words, 0]);
      i.press('Details');
      i.type('src', '/harbour.png');
      i.box('src').blur();
      deepEqual([i.block('img').alt, i.steps.length], [words, 1]);
    });
}
