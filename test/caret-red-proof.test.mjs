// The app answers only when the author has gone back to the already selected paragraph.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mount } from '../src/chrome/palette-mount.js';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const paragraph = 'Another paragraph', heading = 'Write a heading';
const column = ['', heading, 'Write a paragraph.'];
const times = [['before', 'X', ''], ['after', '', 'X'], ['across', 'X', 'Y']];

async function page(t, open) {
  const me = await slow(t), { editor, canvas } = me, { accept } = editor;
  editor.contract = '0.2';
  editor.accept = async () => ({ ...await accept(), field_revs: {} });
  const { getComputedStyle } = view;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  editor.focusBlock('p1');
  if (open) await me.press('Enter');
  deepEqual(editor.selected, ['p1']);
  deepEqual(me.boxes(), open ? [paragraph] : []);
  return { ...me, hand: mouse(view, quiet) };
}

async function insert(me, source) {
  const { editor, hand } = me, doc = view.document;
  if (source === 'apply') {
    const block = { type: 'heading', id: 'h2', level: 2, heading };
    ok(editor.apply({ op: 'insert-after', afterId: 'p1', block }, 'Inserted Heading', block.id));
  } else {
    const nav = doc.body.appendChild(doc.createElement('nav'));
    const palette = mount({ nav, doc, editor });
    await hand.click(palette.trigger);
    palette.open(); // jsdom has no popover behaviour.
    const choice = palette.panel.querySelector(`[data-template-id="${source}"] [data-slot=button]`);
    choice.tabIndex = 0;
    await hand.click(choice);
  }
  equal(me.waiting(), 1);
  deepEqual(editor.selected, ['p1']);
  deepEqual(me.texts(), ['Draft', paragraph]);
}

async function back(me, stillOpen) {
  // The palette takes focus and ends a visit. The app can insert with the text still open.
  const target = me.canvas.querySelector(`[data-block-id=p1] ${stillOpen ? 'textarea' : 'p'}`);
  ok(target);
  await me.hand.click(target, placeOf(me.canvas, 'p1', paragraph.length));
  if (!stillOpen) await me.press('Enter');
  else deepEqual(me.caret(), ['p1', paragraph, paragraph.length, paragraph.length]);
  deepEqual(me.editor.selected, ['p1']);
}

async function write(me, before, after, refused = false) {
  for (const key of before) await me.press(key);
  equal(me.waiting(), 1);
  if (refused) me.fail('refused');
  await me.answer();
  me.fail('');
  await later(70); // A click waiting for its text retries every 30 ms.
  await me.settle();
  for (const key of after) await me.press(key);
  const caret = me.caret();
  await me.press('Escape');
  await me.settle();
  return caret;
}

// Count the letters after Escape, when even a click that lost focus has had its words saved.
// Remove intact starter words first: replacing a heading also removes its own e and n.
function checkPage(me, original, index, at, letters, caret) {
  const texts = me.texts(), blocks = me.editor.section.blocks;
  const additions = texts.map((text, i) => text.replace(original[i] ?? '', ''));
  const target = blocks[index]?.id;
  for (const letter of letters) {
    const found = additions.flatMap((text, i) => [...text].filter(c => c === letter).map(() => blocks[i].id));
    equal(found.length, 1, `${found.length ? 'Repeated' : 'Lost'} “${letter}” on page ${JSON.stringify(texts)}`);
    equal(found[0], target, `“${letter}” in wrong block ${found[0]}, expected ${target} on ${JSON.stringify(texts)}`);
  }
  const expected = [...original], word = expected[index];
  expected[index] = word.slice(0, at) + letters + word.slice(at);
  deepEqual(texts, expected, 'the other words, including all samples, stay intact');
  const end = at + letters.length;
  deepEqual(caret, [target, expected[index], end, end], 'the caret stays after the last letter in the chosen text');
}

for (const source of ['heading', 'two-columns', 'apply']) for (const open of [false, true]) {
  const name = source === 'apply' ? 'app.apply' : `+ Block ${source}`;
  const samples = source === 'two-columns' ? [...column, ...column] : [heading];
  const timing = source === 'heading' && !open
    ? [['before', 'Open', ''], ['after', '', 'Open'], ['across', 'Op', 'en']] : times;
  for (const [when, before, after] of timing) {
    test(`${name}, p1 initially ${open ? 'open' : 'selected'}, ${when} yes: keep ${before + after} in p1`, async t => {
      const me = await page(t, open);
      await insert(me, source);
      await back(me, open && source === 'apply');
      const caret = await write(me, before, after);
      checkPage(me, ['Draft', paragraph, ...samples], 1, paragraph.length, before + after, caret);
    });
  }
}

// jsdom does not perform the browser's default paste into a textarea.
async function paste(me, data) {
  const box = me.box(), options = { bubbles: true, cancelable: true };
  const clipboardData = { files: [], types: ['text/plain'], getData: () => data };
  if (!box.dispatchEvent(Object.assign(new view.Event('paste', options), { clipboardData }))) return;
  const input = { ...options, data, inputType: 'insertFromPaste' };
  if (!box.dispatchEvent(new view.InputEvent('beforeinput', input))) return;
  box.setRangeText(data, box.selectionStart, box.selectionEnd, 'end');
  box.dispatchEvent(new view.InputEvent('input', { ...input, cancelable: false }));
  await quiet();
}

for (const [when, before, after] of times) {
  test(`Enter split, ${when} yes: write at the start of the second half`, async t => {
    const me = await page(t, true);
    me.box().setSelectionRange(8, 8);
    await me.press('Enter');
    equal(me.waiting(), 1);
    await me.hand.click(me.box(), placeOf(me.canvas, 'p1', 0, 1));
    deepEqual(me.caret(), ['p1', 'Another \nparagraph', 9, 9]);
    const caret = await write(me, before, after);
    checkPage(me, ['Draft', 'Another', 'paragraph'], 2, 0, before + after, caret);
  });

  test(`paste two paragraphs in a draft, ${when} yes: write at the start of the last one`, async t => {
    const me = await page(t, true);
    await me.press('Enter');
    await paste(me, 'First\n\nSecond');
    // A paste preserves line breaks. Enter at the boundary submits both new blocks together.
    me.box().setSelectionRange(7, 7);
    await me.press('Enter');
    equal(me.waiting(), 1);
    await me.hand.click(me.box(), placeOf(me.canvas, 'p1', 0, 3));
    deepEqual(me.caret(), ['p1', 'First\n\n\nSecond', 8, 8]);
    const caret = await write(me, before, after);
    checkPage(me, ['Draft', paragraph, 'First', 'Second'], 3, 0, before + after, caret);
  });
}

test('no return to p1: the new heading opens with its sample selected for typing', async t => {
  const me = await page(t, false);
  await insert(me, 'heading');
  await me.answer();
  deepEqual(me.caret(), ['heading-block-1', heading, 0, heading.length]);
  await me.press('X');
  const caret = me.caret();
  await me.press('Escape');
  await me.settle();
  checkPage(me, ['Draft', paragraph, ''], 2, 0, 'X', caret);
});

test('refused heading: keep Op and en together in p1', async t => {
  const me = await page(t, false);
  await insert(me, 'heading');
  await back(me, false);
  const caret = await write(me, 'Op', 'en', true);
  checkPage(me, ['Draft', paragraph], 1, paragraph.length, 'Open', caret);
});
