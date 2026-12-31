// An app takes its time to say yes to Enter at the end of the page's title. What is written meanwhile becomes a new
// text right under the title, and never goes in front of the words that stand there already. On a no it stays below the
// title in the same text, and is sent again as what it is: the title, and a paragraph for each line.
import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const page = () => [{ id: 'h1', type: 'heading', level: 1, heading: 'Nets' },
  { id: 'p1', type: 'paragraph', text: 'The first boats go out.' }];

test('letters after Enter at the end of the title are a new text under it, on a yes', async (t) => {
  const me = await slow(t, page());
  await me.open('h1');
  await me.type('!');
  await me.key('Enter');
  await me.type('We row');
  await me.answer();
  deepEqual([me.texts(), me.boxes()], [['Nets!', 'The first boats go out.'], ['We row']]);
  await me.type(' out.');
  await me.key('Escape');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Nets!', 'We row out.', 'The first boats go out.'], []]);
});

test('Escape in the title, then Enter before the answer: a new text under it', async (t) => {
  for (const early of ['', 'We row']) {
    const me = await slow(t, page());
    await me.open('h1');
    await me.type('!');
    await me.key('Escape');
    await me.key('Enter');
    if (early) await me.type(early);
    await me.answer();
    await later();
    await me.all();
    await me.type(early ? ' out.' : 'We row out.');
    await me.key('Escape');
    await me.all();
    deepEqual([me.texts(), me.boxes()], [['Nets!', 'We row out.', 'The first boats go out.'], []]);
  }
});

test('the same over a text that is filled from a field', async (t) => {
  const me = await slow(t, [page()[0], { ...page()[1], binding: { field: 'intro', mode: 'text' } }]);
  await me.open('h1');
  await me.type('!');
  await me.key('Enter');
  await me.type('We row out.');
  await me.answer();
  deepEqual(me.boxes(), ['We row out.']);
  await me.key('Escape');
  await me.all();
  deepEqual(me.texts(), ['Nets!', 'We row out.', 'The first boats go out.']);
});

test('letters after Enter at the end of the title stay with it on a no', async (t) => {
  const me = await slow(t, page());
  await me.open('h1');
  await me.type('!');
  await me.key('Enter');
  await me.type('We row');
  me.fail('no');
  await me.answer();
  deepEqual([me.texts(), me.boxes()], [['Nets', 'The first boats go out.'], ['Nets!\nWe row']]);
});

const FIRST = 'The first boats go out.';
/** `!` is written last in `id`, `new` and `two` on lines below it, and the app says no.
 * @param {any} t @param {any[]} [blocks] @param {string} [id] @param {boolean} [step] */
async function refused(t, blocks = page(), id = 'h1', step = false) {
  const me = await slow(t, blocks);
  // Without a step before it the page has no Undo to press.
  if (step) {
    await me.open('p1');
    await me.type('.');
    await me.key('Escape');
    await me.all();
  }
  const was = me.texts();
  await me.open(id);
  await me.type('!');
  await me.key('Enter');
  await me.type('new');
  await me.key('Enter');
  await me.type('two');
  me.fail('no');
  await me.answer();
  await later();
  me.fail('');
  deepEqual(me.texts(), was);
  return { ...me, was };
}

for (const how of ['Escape', 'leaving it', 'Undo']) {
  test(`the app said no to the title with lines below it, and ${how} sends it: each is its own text`, async (t) => {
    const me = await refused(t, page(), 'h1', true);
    deepEqual(me.boxes(), ['Nets!\nnew\ntwo']);
    if (how === 'leaving it') {
      const button = view.document.createElement('button');
      view.document.body.append(button);
      button.focus();
      await quiet();
    } else if (how === 'Escape') await me.key('Escape');
    else {
      // Undo doesn't send words again that were refused as they are.
      await me.type('s');
      me.undo();
      await quiet();
    }
    await me.answer();
    deepEqual(me.texts(), ['Nets!', 'new', how === 'Undo' ? 'twos' : 'two', `${FIRST}.`]);
    // It is one step, which the Undo takes back.
    if (how !== 'Undo') me.undo();
    await me.all();
    deepEqual(me.texts(), me.was);
  });
}

// In a line below the title Enter splits that line (enter-splits-line.test.mjs).
for (const at of [undefined, 2]) {
  test(`the same with Enter, ${at === undefined ? 'last' : `with the caret at ${at}`
  }: every line is sent whole, and writing goes on below the last`, async (t) => {
    for (const early of ['', 'We row']) {
      const me = await refused(t);
      if (at !== undefined) me.box().setSelectionRange(at, at);
      await me.key('Enter');
      if (early) await me.type(early);
      await me.all();
      deepEqual([me.texts(), me.boxes()], [['Nets!', 'new', 'two', FIRST], [early]]);
      await me.type(early ? ' out.' : 'We row out.');
      await me.key('Escape');
      await me.all();
      deepEqual([me.texts(), me.boxes()], [['Nets!', 'new', 'two', 'We row out.', FIRST], []]);
    }
  });
}

test('the app says no once more, and letters come after Escape: they stand where the caret was', async (t) => {
  for (const no of [true, false]) {
    const me = await refused(t), box = me.box();
    box.setSelectionRange(box.value.length - 1, box.value.length - 1);
    await me.key('Escape');
    await me.type('s');
    if (no) me.fail('no');
    await me.answer();
    await later();
    me.fail('');
    deepEqual(me.boxes(), [no ? 'Nets!\nnew\ntwso' : 'twso']);
    await me.type('t');
    await me.key('Escape');
    await me.all();
    deepEqual([me.texts(), me.boxes()], [['Nets!', 'new', 'twsto', FIRST], []]);
  }
});

test('over a text that waits for its first words the lines go in it, and below it', async (t) => {
  for (const level of [1, 2]) {
    const me = await refused(t, [{ ...page()[0], level }, { ...page()[1], text: '' },
      { ...page()[1], id: 'p2', text: 'Below' }]);
    await me.key('Escape');
    await me.all();
    deepEqual([me.texts(), me.boxes()], [['Nets!', 'new', 'two', 'Below'], []]);
    deepEqual(me.editor.section.blocks[1].id, 'p1');
  }
});

test('one line for the text that waits, and letters after Escape: they go on there, not in the title', async (t) => {
  const me = await slow(t, [page()[0], { ...page()[1], text: '' }]);
  await me.open('h1');
  await me.type('!');
  await me.key('Enter');
  await me.type('We');
  me.fail('no');
  await me.answer();
  await later();
  me.fail('');
  await me.key('Escape');
  await me.type(' row');
  await me.answer();
  await later();
  deepEqual(me.boxes(), ['We row']);
  await me.key('Escape');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Nets!', 'We row'], []]);
});

test('the lines were sent after a yes to the title, and the app says no to them: they are paragraphs still',
  async (t) => {
  for (const more of ['', 'd']) {
    const me = await slow(t, page());
    await me.open('h1');
    await me.type('!');
    await me.key('Escape');
    await me.key('Enter');
    await me.type('b');
    await me.key('Enter');
    await me.type('c');
    await me.answer();
    await later();
    if (more) await me.type(more);
    me.fail('no');
    await me.answer();
    await later();
    me.fail('');
    deepEqual([me.texts(), me.boxes()], [['Nets!', FIRST], [`Nets!\nb\nc${more}`]]);
    await me.key('Escape');
    await me.all();
    deepEqual([me.texts(), me.boxes()], [['Nets!', 'b', `c${more}`, FIRST], []]);
  }
});

test('the same below the caption of a picture', async (t) => {
  const me = await refused(t, [page()[0], { id: 'a1', type: 'figure', src: 'https://a.example/a.png', alt: 'A pier',
    caption: 'By the pier' }, page()[1]], 'a1');
  await me.key('Escape');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Nets', 'By the pier!', 'new', 'two', FIRST], []]);
});

test('a line break pasted in the title itself is a space, as ever, whatever stands below', async (t) => {
  for (const keys of [['Enter'], ['Escape', 'Enter'], ['Escape']]) {
    const me = await slow(t, page()), below = keys.includes('Enter');
    await me.open('h1');
    me.box().value = 'Ne\nts';
    me.event('input');
    for (const key of keys) await me.key(key);
    if (below) await me.type('new');
    me.fail('no');
    await me.answer();
    await later();
    me.fail('');
    deepEqual(me.boxes(), [below ? 'Ne ts\nnew' : 'Ne\nts']);
    await me.key('Escape');
    await me.all();
    deepEqual([me.texts(), me.boxes()], [['Ne ts', ...(below ? ['new'] : []), FIRST], []]);
  }
});

test('the lines below the title are taken away after the no: a line break pasted in it then is a space', async (t) => {
  const me = await refused(t);
  for (const value of ['Nets!', 'Ne\nts!']) {
    me.box().value = value;
    me.event('input');
  }
  await me.key('Escape');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Ne ts!', FIRST], []]);
});

// The article's title can be sent without words, another heading can't. Both take the first line that has some.
test('the title is emptied and the lines below it are not: the first of them is the title', async (t) => {
  const me = await refused(t), box = me.box();
  box.setRangeText('', 0, 5, 'start');
  me.event('input');
  await me.key('Escape');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['new', 'two', FIRST], []]);
});
