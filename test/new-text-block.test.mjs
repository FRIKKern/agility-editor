// The insertion starts a real save. Its answer comes only when the test lets it.
import { deepEqual, equal, match, notDeepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { mount } from '../src/chrome/palette-mount.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

async function add(t, kind, keys = false, start = undefined) {
  const p = await ownPage(t, start), { document: doc, editor, s } = p;
  const palette = mount({ doc, editor, nav: doc.querySelector('nav') });
  editor.focusBlock('p1');
  const before = editor.section;
  palette.open();
  const view = doc.defaultView;
  if (keys) {
    const filter = palette.panel.querySelector('input[type=search]');
    filter.focus();
    filter.value = kind.slice(0, 3);
    filter.dispatchEvent(new view.Event('input', { bubbles: true }));
    filter.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  } else {
    const button = palette.panel.querySelector(`[data-template-id=${kind}] [data-slot=button]`);
    button.tabIndex = 0;
    button.focus();
    button.click();
  }
  const id = kind + '-block-1';
  const words = (section) => {
    const block = section.blocks.find(b => b.id === id);
    return block?.heading ?? block?.text;
  };
  equal(s.asked.at(-1), 'PUT /api/draft');
  equal(s.waiting(), 1);
  deepEqual(editor.selected, [id]);
  // jsdom dispatches the keys but doesn't insert text. Replace the actual selection, without moving focus.
  function type(text, composing = false) {
    for (const key of text) {
      const box = p.at(), how = { bubbles: true, cancelable: true, isComposing: composing };
      if (!box.dispatchEvent(new view.KeyboardEvent('keydown', { ...how, key }))) continue;
      if (box.localName !== 'textarea' || box.disabled || box.readOnly) continue;
      const input = { ...how, data: key, inputType: composing ? 'insertCompositionText' : 'insertText' };
      if (!box.dispatchEvent(new view.InputEvent('beforeinput', input))) continue;
      box.setRangeText(key, box.selectionStart, box.selectionEnd, 'end');
      box.dispatchEvent(new view.InputEvent('input', input));
    }
  }
  return { ...p, before, id, words, type, view };
}

for (const [kind, sample] of [['paragraph', 'Write a paragraph.'], ['heading', 'Write a heading'],
  ['quote', 'Add a quotation']]) {
  test(`+ Block, ${kind}: type across the save, undo words then block, redo both`, async (t) => {
    const p = await add(t, kind), { s, editor, words, id } = p;
    const added = editor.section;
    equal(words(added), sample);
    p.type('Fresh');
    await s.answer();
    deepEqual(s.page.section, added);
    equal(p.at().value, 'Fresh');
    ok(p.asks(), 'the open words are unsaved');
    p.type(' bread');
    await p.key('Escape');
    equal(p.at().dataset.blockId, id);
    equal(words(editor.section), 'Fresh bread');
    ok(p.asks());
    await s.settle();
    const written = s.page.section;
    deepEqual(written, editor.section);
    equal(p.asks(), false);
    const page = renderPageShape({ ...initialPage(), sections: [written], readingOrder: ['h1', 'p1', id] });
    equal(page.status, 200);
    const doc = new p.view.DOMParser().parseFromString(page.html, 'text/html');
    equal(doc.querySelector(`[data-block="${id}"]`).textContent, 'Fresh bread');
    for (const [side, want] of [['Undo', added], ['Undo', p.before], ['Redo', added], ['Redo', written]]) {
      await p.pressBar(side);
      await s.settle();
      deepEqual(editor.section, want);
      deepEqual(s.page.section, want);
    }
  });
}

for (const kind of ['paragraph', 'heading']) {
  test(`+ Block, ${kind}: Enter in the filter, Escape without writing, then move by key`, async (t) => {
    const p = await add(t, kind, true);
    const added = p.editor.section;
    await p.s.answer();
    const box = p.at();
    equal(box.value, p.words(added));
    deepEqual([box.selectionStart, box.selectionEnd], [0, box.value.length]);
    await p.key('Escape');
    equal(p.at().dataset.blockId, p.id);
    equal(p.asks(), false);
    await p.key(' ');
    ok(p.at().matches('[aria-grabbed=true]'));
    await p.key('ArrowRight');
    notDeepEqual(p.editor.section, added);
    await p.key('Escape');
    deepEqual(p.editor.section, added);
    deepEqual(p.s.page.section, added);
    equal(p.s.waiting(), 0);
  });

  test(`+ Block, ${kind}: keep typing after refusal and leave the box`, async (t) => {
    const p = await add(t, kind);
    p.type('New');
    await p.s.answer('denied');
    match(p.line(), /You may not/);
    equal(p.at().value, 'New');
    ok(p.asks());
    p.type(' words');
    p.editor.focusBlock('p1');
    await p.s.settle();
    equal(p.words(p.s.page.section), 'New words');
    equal(p.asks(), false);
  });

  test(`+ Block, ${kind}: Retry save includes words finished before the failure`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    const p = await add(t, kind, true);
    p.type('At nine');
    await p.key('Escape');
    await p.s.answer('no');
    match(p.line(), /Retry save/);
    ok(p.asks());
    deepEqual(p.s.page.section, p.before);
    ok(await p.press(p.byId('retry-save')));
    await p.s.settle();
    equal(p.words(p.s.page.section), 'At nine');
    deepEqual(p.s.page.section, p.editor.section);
    equal(p.asks(), false);
  });

  test(`+ Block, ${kind}: finish composing while the save waits`, async (t) => {
    const p = await add(t, kind);
    const box = p.at();
    box.dispatchEvent(new p.view.CompositionEvent('compositionstart', { bubbles: true }));
    p.type('春', true);
    await p.key('Enter', { isComposing: true });
    equal(p.at(), box);
    box.dispatchEvent(new p.view.CompositionEvent('compositionend', { bubbles: true, data: '春' }));
    p.type('分');
    await p.key('Escape');
    equal(p.s.waiting(), 1);
    await p.s.settle();
    equal(p.words(p.s.page.section), '春分');
    deepEqual(p.editor.section, p.s.page.section);
  });

  test(`+ Block, ${kind}: a newer draft keeps its words and mine stay here`, async (t) => {
    const p = await add(t, kind);
    p.type('Mine');
    await p.key('Escape');
    p.s.theirs('Theirs');
    await p.s.settle();
    equal(p.words(p.editor.section), 'Mine');
    equal(p.stored()[0], 'Theirs');
    equal(p.words(p.s.page.section), undefined);
    ok(p.asks());
  });
}

test('+ Block, action: focus stays on the block', async (t) => {
  const p = await add(t, 'action');
  equal(p.at().dataset.blockId, p.id);
  await p.s.settle();
  equal(p.asks(), false);
});

for (const [level, pending] of /** @type {[number, boolean][]} */ ([[0, true], [3, false]])) {
  const kind = level ? 'heading' : 'paragraph';
  const name = level ? 'heading ' + level : kind;
  test(`Redo + Block, ${name} with insertion save ${pending ? 'waiting' : 'done'}`, async t => {
    const start = initialPage().sections[0];
    start.blocks[1].text = 'Seats available.';
    if (level > 1) start.blocks[0] = { id: 'h1', type: 'heading', level: 1, heading: 'Tickets' };
    if (level > 2) start.blocks.splice(1, 0, { id: 'sub', type: 'heading', level, heading: 'Evening' });
    const p = await add(t, kind, false, start), { editor, s, id, words } = p;
    const added = editor.section;
    const block = added.blocks.find(b => b.id === id);
    equal(block.type, kind);
    if (level) equal(block.level, level);
    if (!pending) await s.settle();
    equal(s.waiting(), pending ? 1 : 0);
    await p.key('z', { ctrlKey: true });
    deepEqual(editor.section, p.before);
    await p.key('z', { ctrlKey: true, shiftKey: true });
    deepEqual(editor.section, added);
    p.type('Open today');
    await p.key('Escape');
    await s.settle();
    const pair = section => [section.blocks.find(b => b.id === 'p1').text, words(section)];
    const want = ['Seats available.', 'Open today'];
    const shown = ['p1', id].map(key => editor.querySelector(`[data-block-id="${key}"]`).firstElementChild.textContent);
    deepEqual([shown, pair(editor.section), pair(s.page.section)], [want, want, want]);
  });
}

test('Redo the heading and its words, then keep typing in it', async t => {
  const p = await add(t, 'heading'), { editor, s, words } = p;
  const added = editor.section;
  p.type('Open');
  equal(p.at().value, 'Open');
  // The browser owns Ctrl+Z after a letter. Use the bar for that first step, keeping focus in the text.
  p.bar('Undo').click();
  await settled();
  deepEqual(editor.section, added);
  await p.key('z', { ctrlKey: true });
  deepEqual(editor.section, p.before);
  await p.key('z', { ctrlKey: true, shiftKey: true });
  deepEqual(editor.section, added);
  await p.key('z', { ctrlKey: true, shiftKey: true });
  equal(words(editor.section), 'Open');
  p.type(' today');
  await p.key('Escape');
  await s.settle();
  equal(words(editor.section), 'Open today');
  deepEqual(editor.section.blocks.slice(0, 2), p.before.blocks);
  deepEqual(s.page.section, editor.section);
});
