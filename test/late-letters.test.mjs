// An app takes its time to say yes to a step (`accept`). What the author writes meanwhile, after Enter, Ctrl/Cmd+Enter
// or Escape, is kept, and ends up where they saw it.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const META = { metaKey: true };
const ENDS = /** @type {[string, object][]} */ ([['Escape', {}], ['Enter', META], ['Enter', { ctrlKey: true }]]);

test('letters after Enter go into the new paragraph, on a yes', async (t) => {
  const me = await slow(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Enter');
  await me.type('New');
  equal(me.box().value, 'Another paragraph!\nNew', 'they are seen on a line of their own');
  await me.answer();
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph!'], ['New']]);
  equal(me.box().selectionStart, 3);
  await me.type(' one');
  await me.key('Escape');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph!', 'New one'], []]);
  me.undo();
  await me.all();
  deepEqual(me.texts(), ['Draft', 'Another paragraph!'], 'it is a step of its own');
});

for (const [key, how] of ENDS) {
  test(`letters after ${JSON.stringify(how)} ${key} stay in the text, which stays open, on a yes`, async (t) => {
    const me = await slow(t);
    await me.open('p1');
    await me.type('!');
    await me.key(key, how);
    me.box().setSelectionRange(7, 7);
    await me.type(' long');
    await me.answer();
    deepEqual([me.texts()[1], me.caret()], ['Another paragraph!', ['p1', 'Another long paragraph!', 12, 12]]);
    await me.key('Escape');
    await me.all();
    deepEqual([me.texts(), me.boxes()], [['Draft', 'Another long paragraph!'], []]);
  });

  test(`nothing written after ${JSON.stringify(how)} ${key}: the text closes, and no word goes by a key`, async (t) => {
    const me = await slow(t);
    await me.open('p1');
    await me.type('!');
    await me.key(key, how);
    for (const name of ['Backspace', 'Delete']) {
      const ev = new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
      me.box().dispatchEvent(ev);
      ok(ev.defaultPrevented);
      match(me.said(), /that key did nothing/);
    }
    await me.answer();
    deepEqual([me.texts(), me.boxes(), me.caret()], [['Draft', 'Another paragraph!'], [], ['p1']]);
  });
}

test('on a no everything stays in the text, with the reason, and can be sent again', async (t) => {
  for (const [key, how] of [['Enter', {}], ...ENDS]) await t.test(`${key} ${JSON.stringify(how)}`, async (t) => {
    const me = await slow(t), enter = key === 'Enter' && !('metaKey' in how) && !('ctrlKey' in how);
    await me.open('p1');
    await me.type('!');
    await me.key(key, how);
    await me.type('New');
    me.fail('no');
    await me.answer();
    const all = `Another paragraph!${enter ? '\n' : ''}New`;
    deepEqual(me.caret(), ['p1', all, all.length, all.length]);
    deepEqual([me.texts()[1], me.waiting()], ['Another paragraph', 0]);
    match(me.said(), /not saved: the editor refused the edit\. The words stay in the box/);
    me.fail('');
    await me.type('s');
    await me.key('Escape');
    await me.all();
    equal(me.texts()[1], `${all}s`);
  });
});

test('on a no to Enter with nothing written after it, the text is as it was', async (t) => {
  for (const at of [18, 7]) {
    const me = await slow(t);
    await me.open('p1');
    await me.type('!');
    me.box().setSelectionRange(at, at);
    await me.key('Enter');
    me.fail('no');
    await me.answer();
    deepEqual(me.caret(), ['p1', 'Another paragraph!', at, at]);
  }
});

test('Enter in the middle of a text: the letters stand before its last half, on a yes and on a no', async (t) => {
  for (const well of [true, false]) {
    const me = await slow(t);
    await me.open('p1');
    me.box().setSelectionRange(7, 7);
    await me.key('Enter');
    equal(me.box().value, 'Another\n paragraph');
    await me.type('A new');
    if (!well) me.fail('no');
    await me.answer();
    me.fail('');
    if (well) deepEqual([me.texts(), me.boxes()], [['Draft', 'Another', 'paragraph'], ['A new paragraph']]);
    else deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph'], ['Another\nA new paragraph']]);
    await me.type('er');
    await me.key('Escape');
    await me.all();
    deepEqual(me.texts(), well ? ['Draft', 'Another', 'A newer paragraph'] : ['Draft', 'Another\nA newer paragraph']);
  }
});

test('Enter once more, before the answer: each line is a paragraph', async (t) => {
  const me = await slow(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Enter');
  await me.key('Enter');
  equal(me.box().value, 'Another paragraph!\n', 'there is nothing on the line yet');
  await me.type('One');
  await me.key('Enter');
  await me.type('Two');
  await me.key('Enter');
  equal(me.waiting(), 1, 'nothing is sent before the answer');
  await me.answer();
  await later();
  await me.type('Three');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph!', 'One', 'Two'], ['Three']]);
  await me.key('Escape');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph!', 'One', 'Two', 'Three'], []]);
});

test('no to the second paragraph: the first is on the page, and the rest is in the text', async (t) => {
  const me = await slow(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Enter');
  await me.type('One');
  await me.key('Enter');
  await me.type('Two');
  await me.answer();
  me.fail('no');
  await me.answer();
  await later();
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph!'], ['One\nTwo']]);
  match(me.said(), /not saved/);
});

test('Enter, words and Escape before the answer: the words are stored too', async (t) => {
  const me = await slow(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Enter');
  await me.type('New');
  await me.key('Escape');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph!', 'New'], []]);
});

test('Escape, and then Enter and words before the answer: they are a new paragraph, also when the author leaves',
  async (t) => {
    for (const leave of [false, true]) {
      const me = await slow(t);
      await me.open('p1');
      await me.type('!');
      await me.key('Escape');
      await me.key('Enter');
      await me.type('New');
      if (leave) me.box().blur(); else await me.key('Escape');
      await me.all();
      deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph!', 'New'], []]);
    }
  });

test('letters after Escape in a new paragraph, a heading, and a paragraph that is taken away', async (t) => {
  const me = await slow(t);
  await me.open('p1');
  await me.key('Enter');
  await me.type('New');
  await me.key('Escape');
  await me.type('er');
  await me.answer();
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph', 'New'], ['Newer']]);
  await me.key('Escape');
  await me.all();
  equal(me.texts()[2], 'Newer');

  const other = await slow(t, [{ id: 'h1', type: 'heading', level: 2, heading: 'Nets' },
    { id: 'p1', type: 'paragraph', text: 'Hung' }, { id: 'p2', type: 'paragraph', text: '' }]);
  await other.open('h1');
  await other.type('!');
  await other.key('Escape');
  await other.type('?');
  await other.answer();
  deepEqual(other.caret(), ['h1', 'Nets!?', 6, 6]);
  await other.key('Escape');
  await other.all();
  await other.open('p2');
  await other.key('Backspace');
  equal(other.waiting(), 1);
  await other.type(' up');
  await other.all();
  deepEqual([other.texts(), other.boxes()], [['Nets!?', 'Hung'], ['Hung up']]);
});

test('the page is drawn again before the answer: the text and what is written in it stay', async (t) => {
  for (const well of [true, false]) {
    const me = await slow(t);
    await me.open('p1');
    await me.type('!');
    await me.key('Enter');
    await me.type('Ne');
    const box = me.box();
    me.editor.refreshValues();
    await quiet();
    ok(box.isConnected && me.box() === box);
    await me.type('w');
    if (!well) me.fail('no');
    await me.answer();
    deepEqual(me.boxes(), [well ? 'New' : 'Another paragraph!\nNew']);
  }
});

test('the app sets another layout before the answer: what is written is kept', async (t) => {
  for (const well of [true, false]) {
    const me = await slow(t);
    await me.open('p1');
    await me.type('!');
    await me.key('Enter');
    await me.type('New');
    me.editor.frame = 'compact';
    if (!well) me.fail('no');
    await me.answer();
    deepEqual(me.boxes(), [well ? 'New' : 'Another paragraph!\nNew']);
  }
});

test('the answer comes while a letter is composed: the letter is finished first, and is kept', async (t) => {
  for (const well of [true, false]) for (const [key, how] of /** @type {[string, object][]} */ ([['Enter', {}],
    ['Escape', {}]])) await t.test(`${well ? 'yes' : 'no'} to ${key}`, async (t) => {
    const me = await slow(t);
    await me.open('p1');
    await me.type('!');
    await me.key(key, how);
    const box = me.box(), from = box.selectionStart, before = box.value;
    me.event('compositionstart');
    box.setRangeText('´', from, from, 'end');
    me.event('input');
    if (!well) me.fail('no');
    await me.answer();
    ok(box.isConnected && me.box() === box, 'nothing is drawn under it');
    box.setRangeText('é', from, from + 1, 'end');
    me.event('input');
    me.event('compositionend');
    await later();
    await me.type('t');
    equal(me.boxes().length, 1);
    equal(me.box().value, well && key === 'Enter' ? 'ét' : `${before}ét`);
    equal(me.texts()[1], well ? 'Another paragraph!' : 'Another paragraph');
  });
});

test('Escape in a heading, then paragraphs below it before the answer: what is written next goes after them',
  async (t) => {
  for (const level of [1, 2]) for (const text of ['Hung', '', 'Write a paragraph.']) {
    const me = await slow(t, [{ id: 'h1', type: 'heading', level, heading: 'Nets' },
      { id: 'p1', type: 'paragraph', text }]);
    await me.open('h1');
    await me.type('!');
    await me.key('Escape');
    await me.key('Enter');
    await me.type('b');
    await me.key('Enter');
    await me.answer();
    await later();
    await me.type('cd');
    await me.all();
    await me.key('Escape');
    await me.all();
    deepEqual([me.texts(), me.boxes()], [['Nets!', 'b', 'cd', text], []]);
  }
});
