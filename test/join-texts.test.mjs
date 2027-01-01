// Backspace before the first letter of a text joins it to the one right above, and Delete after the last one does the
// same from there. What can't be joined stays as it is, and the author is told why.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { asks, own, quiet, view } from '../test-support/held-saves.mjs';
import { later, slow } from '../test-support/slow-app.mjs';

const UNDO = { metaKey: true }, REDO = { metaKey: true, shiftKey: true };
const A = 'First line here.', B = 'Second line here.', C = 'Third line here.';
/** @typedef {Record<string, any>} Any */
/** One column, each block in a row of its own. @param {Any[]} blocks @param {(section: Any) => void} [change] */
function column(blocks, change) {
  const places = Object.fromEntries(blocks.map(({ id }, i) => [id, { area: [i + 1, 5, i + 2, 21] }]));
  const section = /** @type {any} */ ({ type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
    compactOrder: 'article', relations: [], grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places } } } });
  change?.(section);
  return section;
}
const p = (/** @type {string} */ id, /** @type {string} */ text, more = {}) =>
  ({ id, type: 'paragraph', text, ...more });
const h = (/** @type {string} */ id, /** @type {string} */ heading, more = {}) =>
  ({ id, type: 'heading', level: 2, heading, ...more });
const abc = () => [p('a', A), p('b', B), p('c', C)];
const picture = { id: 'img', type: 'figure', src: 'https://example.org/a.png', alt: 'A pier', caption: 'The pier' };
const words = (/** @type {any} */ me) => me.editor.section.blocks.map((/** @type {any} */ at) =>
  [at.id, at.heading ?? at.text ?? at.caption ?? at.label]);
const areas = (/** @type {any} */ me, frame = 'wide') => Object.fromEntries(
  Object.entries(me.editor.section.layout.frames[frame].places).map(([id, at]) => [id, /** @type {any} */ (at).area]));
const note = (/** @type {any} */ me) => me.editor.querySelector('[data-slot=agility-key-note]').textContent;

/** @param {any} t @param {Any[]} blocks @param {(section: Any) => void} [change] */
async function page(t, blocks, change) {
  const me = await own(t, [], { section: column(blocks, change) });
  /** The caret at `at` in the open text, which has `text` if given. */
  const at = (/** @type {number} */ place, end = place) => me.box().setSelectionRange(place, end);
  const write = (/** @type {string} */ text) => {
    me.box().value = text;
    me.box().dispatchEvent(new view.Event('input', { bubbles: true }));
  };
  return { ...me, at, write };
}
/** Nothing is joined: every word, place and letter stays, and why is said. @param {any} me @param {RegExp} why
 * @param {'Backspace' | 'Delete'} [key] */
async function stays(me, why, key = 'Backspace') {
  const before = me.editor.section, caret = me.caret(), steps = [];
  me.editor.addEventListener('bp-agility:ops', (/** @type {any} */ ev) => steps.push(ev.detail));
  await me.key(key);
  deepEqual(me.editor.section, before);
  deepEqual(me.caret(), caret, 'the text is open as it was');
  match(note(me), why);
  deepEqual(steps, [], 'and there is no step to undo');
}

for (const [name, key, id, place] of /** @type {const} */ ([['Backspace first', 'Backspace', 'b', 0],
  ['Delete last', 'Delete', 'a', A.length]])) {
  test(`${name} in a paragraph joins two, and Undo and Redo take it whole, with the caret where it was`, async (t) => {
    const me = await page(t, abc()), before = me.editor.section;
    await me.open(id);
    me.at(place);
    const joined = [['a', A + B], ['c', C]], seam = ['a', A + B, A.length, A.length];
    for (let round = 0; round < 2; round++) {
      await me.key(...(round ? /** @type {const} */ (['z', REDO]) : /** @type {const} */ ([key])));
      deepEqual([words(me), me.caret()], [joined, seam]);
      deepEqual(areas(me), { a: [1, 5, 2, 21], c: [2, 5, 3, 21] }, 'no empty row is left');
      await me.key('z', UNDO);
      deepEqual(me.editor.section, before);
      deepEqual(me.caret(), [id, id === 'a' ? A : B, place, place]);
    }
    equal(me.undo(), false, 'it was one step');
  });
}

test('Backspace first in the tail of a split joins it to the words above again, and Undo gives it back', async (t) => {
  const me = await own(t, [], { section: startPage() }), before = me.editor.section, { text } = before.blocks[1];
  await me.open('p1');
  const at = text.indexOf(' See');
  me.box().setSelectionRange(at, at);
  await me.key('Enter');
  const split = me.editor.section, tail = split.blocks[2];
  await me.key('Backspace');
  deepEqual([words(me)[1], me.caret()], [['p1', text], ['p1', text, at + 1, at + 1]], 'the space too');
  deepEqual(me.editor.section.layout, before.layout, 'every block is back in its place, on both pages');
  await me.key('z', UNDO);
  deepEqual([me.editor.section, me.caret()], [split, [tail.id, tail.text, 0, 0]]);
});

/** Enter at `at` in 'a', which is `text`. @param {any} t @param {string} text @param {number} at */
async function splitAt(t, text, at) {
  const me = await page(t, [p('a', text), p('c', C)]);
  await me.open('a');
  me.at(at);
  await me.key('Enter');
  equal(words(me).length, 3);
  return me;
}
for (const [what, text, at] of /** @type {const} */ ([['after the space', 'First second line.', 6],
  ['before the space', 'First second line.', 5], ['between two spaces', 'First  second line.', 6],
  ['after a line break', 'First\nsecond line.', 6], ['inside a word', 'First second line.', 8]])) {
  test(`Enter ${what} and then Backspace gives the same words back, and so does Delete from above`, async (t) => {
    const me = await splitAt(t, text, at), [, [lower, low]] = words(me), from = text.length - low.length;
    for (const key of /** @type {const} */ (['Backspace', 'Delete'])) {
      if (key === 'Delete') {
        await me.key('z', UNDO);
        await me.open('a');
        me.at(text.slice(0, at).trimEnd().length);
      }
      await me.key(key);
      const place = key === 'Delete' ? text.slice(0, at).trimEnd().length : from;
      deepEqual([words(me), me.caret()], [[['a', text], ['c', C]], ['a', text, place, place]]);
    }
    await me.key('z', UNDO);
    deepEqual(words(me).map(([id]) => id), ['a', lower, 'c']);
    await me.key('z', REDO);
    equal(words(me)[0][1], text);
  });
}

test('the space goes with a word that still stands at the split, and never beside the author’s own', async (t) => {
  for (const [write, at, all] of /** @type {const} */ ([['second line, and more.', 0, 'First second line, and more.'],
    ['a second line.', 0, 'First a second line.'], [' second line.', 0, 'First second line.']])) {
    await t.test(write, async (t) => {
      const me = await splitAt(t, 'First second line.', 6);
      me.write(write);
      me.at(at);
      await me.key('Backspace');
      equal(words(me)[0][1], all);
    });
  }
});

test('a new paragraph that gets the name of one that Undo took away has no space of its', async (t) => {
  const me = await splitAt(t, 'First second line.', 6), [, [lower]] = words(me);
  await me.key('z', UNDO);
  equal(words(me)[0][1], 'First second line.');
  await me.open('a');
  me.at(18);
  await me.key('Enter');
  await me.type('New');
  await me.key('Escape');
  equal(words(me)[1][0], lower, 'the name is the same, or this tries nothing');
  await me.open(lower);
  me.at(0);
  await me.key('Backspace');
  equal(words(me)[0][1], 'First second line.New');
});

test('Delete in a text that was just emptied takes the one below up, whatever it held', async (t) => {
  const me = await page(t, abc());
  await me.open('a');
  me.write('');
  me.at(0);
  await me.key('Delete');
  deepEqual(words(me), [['a', B], ['c', C]]);
  await me.key('z', UNDO);
  deepEqual(words(me), [['a', A], ['b', B], ['c', C]]);
});

test('words written and not yet saved come along, and are a step of their own', async (t) => {
  for (const [key, id] of /** @type {const} */ ([['Backspace', 'b'], ['Delete', 'a']])) {
    await t.test(key, async (t) => {
      const me = await page(t, abc()), before = me.editor.section;
      await me.open(id);
      me.write(key === 'Delete' ? 'Mine ' : 'Mine');
      me.at(key === 'Delete' ? 5 : 0);
      await me.key(key);
      const [all, seam] = key === 'Delete' ? [`Mine ${B}`, 5] : [`${A}Mine`, A.length];
      deepEqual([words(me)[0], me.caret()], [['a', all], ['a', all, seam, seam]], 'also the space at the seam');
      await me.key('z', UNDO);
      deepEqual(words(me), before.blocks.map((/** @type {any} */ b) => [b.id, b.id === id ? 'Mine' : b.text]));
      equal(me.caret()[0], id);
      await me.key('z', UNDO);
      deepEqual(me.editor.section, before);
    });
  }
});

test('a new paragraph that is not in the page yet is joined with its words, and Undo gives it back', async (t) => {
  const me = await page(t, abc());
  await me.open('a');
  await me.key('Enter');
  await me.type('New');
  me.at(0);
  await me.key('Backspace');
  deepEqual([words(me), me.caret()],
    [[['a', `${A}New`], ['b', B], ['c', C]], ['a', `${A}New`, A.length, A.length]]);
  await me.key('z', UNDO);
  deepEqual(words(me).map(([, text]) => text), [A, 'New', B, C]);
  deepEqual(me.caret().slice(1), ['New', 0, 0]);
});

test('Delete in an empty new paragraph closes it, with the caret first in the text below', async (t) => {
  const me = await page(t, abc()), before = me.editor.section;
  await me.open('a');
  await me.key('Enter');
  await me.key('Delete');
  deepEqual([me.editor.section, me.caret()], [before, ['b', B, 0, 0]]);
  equal(me.undo(), false);
});

test('the upper text keeps its kind, whichever of the two is a heading', async (t) => {
  const me = await page(t, [h('h', 'A heading'), p('d', 'Under\nit.', { align: 'center' }), h('i', 'Next')]);
  await me.open('d');
  me.at(0);
  await me.key('Backspace');
  deepEqual(me.editor.section.blocks[0], h('h', 'A headingUnder it.'), 'in a heading a line break is a space');
  deepEqual(me.caret(), ['h', 'A headingUnder it.', 9, 9]);
  await me.key('z', UNDO);
  await me.key('Escape');
  await me.open('i');
  me.at(0);
  await me.key('Backspace');
  deepEqual(me.editor.section.blocks[1], p('d', 'Under\nit.Next', { align: 'center' }));
});

test('an empty line above goes, and the text below it stays what it is', async (t) => {
  for (const below of [p('b', B), h('b', B, { anchor: 'second' })]) await t.test(below.type, async (t) => {
    const me = await page(t, [p('a', A), p('e', ''), below]), before = me.editor.section;
    await me.open('b');
    me.at(0);
    await me.key('Backspace');
    deepEqual(words(me).map(([, text]) => text), [A, B]);
    equal(me.editor.section.blocks[1].type, below.type);
    equal(me.editor.section.blocks[1].anchor, /** @type {any} */ (below).anchor);
    deepEqual(me.caret().slice(1), [B, 0, 0]);
    await me.key('z', UNDO);
    deepEqual([me.editor.section, me.caret()], [before, ['b', B, 0, 0]]);
  });
});

test('Backspace in the title and in the first text, and Delete in the last, do nothing', async (t) => {
  const me = await page(t, [p('top', 'Over it'), h('t', 'Title', { level: 1 }), p('a', A)]);
  for (const [id, key] of /** @type {const} */ ([['top', 'Backspace'], ['t', 'Backspace'], ['a', 'Delete'],
    ['top', 'Delete']])) {
    const before = me.editor.section;
    await me.open(id);
    if (key === 'Backspace') me.at(0);
    const was = note(me);
    await me.key(key);
    deepEqual([me.editor.section, note(me), me.caret()[0]], [before, was, id]);
    await me.key('Escape');
  }
});

const RUNS = [{ type: 'text', value: 'A ' }, { type: 'text', value: 'bold', marks: ['strong'] }];
for (const [name, above, why] of /** @type {[string, Any, RegExp][]} */ ([
  ['a picture', picture, /^Not joined: the block above isn’t a text that can be written in here\.$/],
  ['a button', { id: 'go', type: 'action', label: 'Go', href: '#' }, /^Not joined: the block above isn’t a text/],
  ['a text from a field', p('f', 'Filled', { binding: { field: 'summary' } }), /^Not joined: .* filled from a field/],
  ['formatted words', { id: 'r', type: 'paragraph', content: RUNS }, /^Not joined: the text above has formatting/],
  ['words that hide others', p('o', 'Seen', { content: RUNS }), /^Not joined: the upper text has words or format/],
])) {
  test(`below ${name} nothing is joined, and it is said`, async (t) => {
    const me = await page(t, [p('a', A), above, p('b', B), p('c', C)]);
    await me.open('b');
    me.write('Mine');
    me.at(0);
    await stays(me, why);
    await me.key('Escape');
    equal(words(me)[2][1], 'Mine', 'the words can still be saved');
  });
}

test('a new paragraph with words in it, below a picture or a button, is not joined, and keeps its words', async (t) => {
  for (const above of [picture, { id: 'go', type: 'action', label: 'Go', href: '#' }]) {
    const me = await page(t, [p('a', A), above, p('c', C)]);
    await me.open(above.id);
    await me.key('Enter');
    await me.type('New');
    me.at(0);
    await stays(me, /^Not joined: the block above isn’t a text/);
    await me.key('Escape');
    deepEqual(words(me).map(([, text]) => text), [A, above === picture ? 'The pier' : 'Go', 'New', C]);
  }
});

test('Delete over a text that carries more than words changes nothing', async (t) => {
  for (const [below, why] of /** @type {[Any, RegExp][]} */ ([[h('b', B, { anchor: 'here' }), /more than its words/],
    [p('b', B, { binding: { field: 'summary' } }), /text below is filled from a field/],
    [{ id: 'b', type: 'paragraph', content: RUNS }, /text below has formatting/],
    [picture, /block below isn’t a text/]])) {
    const me = await page(t, [p('a', A), below, p('c', C)]);
    await me.open('a');
    await stays(me, why, 'Delete');
  }
});

test('a text that a layout rule uses is not joined away', async (t) => {
  const me = await page(t, abc(), ({ layout }) => { layout.relations = [{ rel: 'lead', block: 'b' }]; });
  await me.open('b');
  me.at(0);
  await stays(me, /^Not joined: the lower text is used by a layout rule\.$/);
});

test('texts in different columns are not joined, and a picture beside them stays where it is', async (t) => {
  const places = (/** @type {Any} */ areas) => (/** @type {Any} */ { layout }) => {
    layout.frames.wide.places = Object.fromEntries(Object.entries(areas).map(([id, area]) => [id, { area }]));
  };
  const two = await page(t, abc(), places({ a: [1, 1, 2, 25], b: [2, 1, 3, 12], c: [2, 13, 3, 25] }));
  for (const id of ['b', 'c']) {
    await two.open(id);
    two.at(0);
    await stays(two, /^Not joined: the two texts don’t stand in one column\.$/);
    await two.key('Escape');
  }
  const beside = { a: [1, 1, 2, 12], b: [2, 1, 3, 12], c: [3, 1, 4, 12], img: [1, 13, 4, 25] };
  const me = await page(t, [...abc(), picture], places(beside)), before = me.editor.section;
  await me.open('b');
  me.at(0);
  await me.key('Backspace');
  deepEqual(areas(me), { a: [1, 1, 3, 12], c: beside.c, img: beside.img }, 'the row below it is its own now');
  await me.key('z', UNDO);
  deepEqual(me.editor.section, before);
});

test('on the narrow page it asks the wide one too', async (t) => {
  const me = await page(t, abc(), ({ layout }) => {
    layout.frames.wide.places = { a: { area: [1, 1, 2, 12] }, b: { area: [1, 13, 2, 25] }, c: { area: [2, 1, 3, 25] } };
  });
  me.editor.frame = 'compact';
  await quiet();
  await me.open('b');
  me.at(0);
  await stays(me, /in one column/);
});

test('a key that is held joins nothing, nor does one with words chosen or the caret elsewhere', async (t) => {
  const me = await page(t, abc()), before = me.editor.section;
  await me.open('b');
  for (const [key, from, to, how] of /** @type {[string, number, number, object][]} */ ([
    ['Backspace', 0, 0, { repeat: true }], ['Backspace', 0, 3, {}], ['Backspace', 2, 2, {}], ['Backspace', 0, 0, UNDO],
    ['Delete', B.length, B.length, { repeat: true }], ['Delete', 2, B.length, {}], ['Delete', 0, 0, {}]])) {
    me.at(from, to);
    const ev = new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...how });
    me.box().dispatchEvent(ev);
    await quiet();
    deepEqual([ev.defaultPrevented, me.editor.section, me.caret()], [false, before, ['b', B, from, to]]);
  }
});

test('Delete over an empty line under a title, and in a page nobody has written on, leaves the line', async (t) => {
  const me = await page(t, [h('t', '', { level: 1 }), p('a', '')]), before = me.editor.section;
  await me.open('t');
  await me.key('Delete');
  deepEqual(me.editor.section, before);
});

test('the caret stands where the texts meet on the free page too', async (t) => {
  const me = await own(t, [], { section: createM1Page() });
  await me.open('p1');
  me.box().setSelectionRange(0, 0);
  const { heading } = me.editor.section.blocks[0], { text } = me.editor.section.blocks[1];
  await me.key('Backspace');
  deepEqual(me.caret(), ['h1', heading + text, heading.length, heading.length]);
  const before = me.editor.section;
  me.undo();
  me.redo();
  deepEqual(me.editor.section, before);
});

for (const [key, id] of /** @type {const} */ ([['Backspace', 'b'], ['Delete', 'a']])) {
  test(`${key}: letters typed before the app has answered stand where they were typed`, async (t) => {
    const me = await slow(t, abc()), from = key === 'Delete' ? A.length : 0;
    await me.open(id);
    me.box().setSelectionRange(from, from);
    await me.key(key);
    equal(me.waiting(), 1);
    await me.key(key);
    match(me.said(), /that key did nothing/);
    await me.type('XY');
    me.box().setSelectionRange(from + 4, from + 4);
    await me.type('Z');
    await me.answer();
    const lower = B, typed = key === 'Delete' ? `${A}XYZ${lower}` : `${A}XY${lower.slice(0, 2)}Z${lower.slice(2)}`;
    const at = A.length + (key === 'Delete' ? 3 : 5);
    deepEqual([me.texts(), me.caret()], [[A + B, C], ['a', typed, at, at]]);
    await me.key('Escape');
    await me.all();
    deepEqual(me.texts(), [typed, C]);
    me.undo();
    await me.all();
    me.undo();
    await me.all();
    deepEqual(me.texts(), [A, B, C]);
  });

  test(`${key}: when the app says no, both texts stay as they were, with what is written since`, async (t) => {
    for (const more of ['', 'XY']) {
      const me = await slow(t, abc()), from = key === 'Delete' ? A.length : 0, own = key === 'Delete' ? A : B;
      await me.open(id);
      me.box().setSelectionRange(from, from);
      me.fail('no');
      await me.key(key);
      await me.type(more);
      await me.answer();
      deepEqual([me.texts(), me.caret()], [[A, B, C], [id, own.slice(0, from) + more + own.slice(from),
        from + more.length, from + more.length]]);
      match(me.said(), /Not joined: the editor refused the edit\./);
      equal(/not saved/i.test(me.said()), false);
      me.fail('');
      await me.key('Escape');
      await me.all();
      equal(me.texts()[key === 'Delete' ? 0 : 1], own.slice(0, from) + more + own.slice(from));
    }
  });
}

test('letters typed before the app has answered a Backspace stand after the space it gives back', async (t) => {
  // The first block is placed, and an app that is asked can't take a placed one away.
  const me = await slow(t, [p('top', A), p('a', 'First second line.'), p('c', C)]);
  await me.open('a');
  me.box().setSelectionRange(6, 6);
  await me.key('Enter');
  await me.all();
  deepEqual([me.texts()[1], me.caret().slice(1)], ['First', ['second line.', 0, 0]]);
  await me.key('Backspace');
  equal(me.waiting(), 1);
  await me.type('XY');
  await me.answer();
  deepEqual([me.texts()[1], me.caret()],['First second line.', ['a', 'First XYsecond line.', 8, 8]]);
});

test('left before the app says no, the letters written since are sent', async (t) => {
  const me = await slow(t, abc());
  await me.open('b');
  me.box().setSelectionRange(0, 0);
  me.fail('no');
  await me.key('Backspace');
  await me.type('XY');
  me.box().blur();
  await later();
  const done = me.answer();
  me.fail('no');
  await done;
  me.fail('');
  await me.all();
  deepEqual(me.texts(), [A, `XY${B}`, C]);
});

test('on a page that is locked, or while an app has another step, nothing is joined, and it is said', async (t) => {
  const me = await slow(t, abc());
  await me.open('b');
  me.box().setSelectionRange(0, 0);
  me.editor.readOnly = true;
  await me.key('Backspace');
  deepEqual(me.texts(), [A, B, C]);
  me.editor.readOnly = false;
  me.editor.apply({ op: 'patch-block', id: 'c', set: { text: 'Else' } }, 'Else');
  await me.key('Backspace');
  match(me.said(), /Not joined: a save is still in progress\./);
  await me.all();
  deepEqual(me.texts(), [A, B, 'Else']);
});

test('over the text above, which is open with words that were refused, nothing is joined', async (t) => {
  const me = await slow(t, abc());
  await me.open('a');
  await me.type('!');
  me.fail('no');
  await me.key('Escape');
  await me.all();
  me.editor.focusBlock('b');
  await me.all();
  await me.key('Enter');
  equal(me.caret()[0], 'b');
  me.box().setSelectionRange(0, 0);
  await me.key('Backspace');
  deepEqual([me.texts(), me.boxes()], [[A, B, C], [`${A}!`, B]]);
  match(me.said(), /Not joined: the text above has words that aren’t saved yet\./);
});

test('an app that can’t take a placed block away says no, and no word is lost', async (t) => {
  const me = await asks(t);
  me.editor.section = column(abc());
  await quiet();
  await me.open('b');
  me.box().setSelectionRange(0, 0);
  await me.key('Backspace');
  await me.settle();
  deepEqual([words(me), me.caret()], [[['a', A], ['b', B], ['c', C]], ['b', B, 0, 0]]);
  match(note(me), /^Not joined: the editor refused the edit\.$/);
});

test('words somebody else has changed meanwhile are not joined with the author’s over them', async (t) => {
  const me = await page(t, abc());
  await me.open('b');
  me.write('Mine');
  me.at(0);
  me.editor.apply({ op: 'patch-block', id: 'b', set: { text: 'Theirs' } }, 'Theirs');
  await quiet();
  await me.key('Backspace');
  deepEqual([words(me)[1], me.caret()], [['b', 'Theirs'], ['b', 'Mine', 0, 0]]);
  match(note(me), /^Not joined: somebody else changed this text/);
});

test('what is stored is what the page shows', async (t) => {
  const me = await page(t, abc());
  await me.open('b');
  me.at(0);
  await me.key('Backspace');
  await me.settle();
  deepEqual(me.stored().blocks, [p('a', A + B), p('c', C)]);
  deepEqual(me.stored(), me.editor.section);
});
