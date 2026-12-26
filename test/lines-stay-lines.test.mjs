// An app says no late to a title, a heading or a caption with lines written below it. As they are sent again, what the
// author wrote on lines of its own stays on lines of its own (row 47 in docs/FAULTS.md).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { own } from '../test-support/held-saves.mjs';
import { later, slow } from '../test-support/slow-app.mjs';

const FIRST = 'The first boats go out.';
const TITLE = { id: 'h1', type: 'heading', level: 1, heading: 'Nets' };
const BODY = { id: 'p1', type: 'paragraph', text: FIRST };
const PIER = { id: 'a1', type: 'figure', src: 'https://a.example/a.png', alt: 'A pier', caption: 'Nets' };
/** @type {[string, any[], string[]][]} the page, and the words over the text it is about */
const PAGES = [['the title', [TITLE, BODY], []], ['a heading', [{ ...TITLE, level: 2 }, BODY], []],
  ['a caption', [{ ...TITLE, id: 'h0', heading: 'Top' }, { ...PIER, id: 'h1' }, BODY], ['Top']]];

/** `Nets!` with `below` under it, each on a line of its own, and the app has said no.
 * @param {any} t @param {any[]} blocks @param {string[]} below */
async function refused(t, blocks, below) {
  const me = await slow(t, blocks);
  await me.open('h1');
  await me.type('!');
  for (const line of below) {
    await me.key('Enter');
    for (const [at, part] of line.split('\n').entries()) {
      if (at) await soft(me);
      await me.type(part);
    }
  }
  await no(me);
  deepEqual(me.boxes(), [['Nets!', ...below].join('\n')]);
  /** Everything is sent and answered. */
  const sent = async (key = 'Escape') => { await me.key(key); await me.all(); return me.texts(); };
  return { ...me, sent,
    /** The whole text is `value` now, with the caret at `at`, as after a cut, a paste or the browser's own Undo. */
    put(/** @type {string} */ value, at = value.length) {
      me.box().value = value;
      me.box().setSelectionRange(at, at);
      me.event('input');
    } };
}

/** @param {any} me */
async function no(me) {
  me.fail('no');
  await me.answer();
  await later();
  me.fail('');
}

/** Shift+Enter, where the editor leaves it to the browser. @param {any} me */
async function soft(me) {
  const ev = await me.press('Enter', { shiftKey: true });
  equal(ev.defaultPrevented, false);
  await me.type('\n');
}

for (const [name, blocks, over] of PAGES) {
  test(`${name}: letters after Escape on an empty last line are a text of their own`, async (t) => {
    for (const letters of ['xyz', 'e\u0301👩‍💻 å']) {
      const me = await refused(t, blocks, ['new', 'two']);
      me.put('Nets!\nnew\n');
      await me.key('Escape');
      await me.type(letters);
      await me.answer();
      await later();
      deepEqual([me.texts(), me.boxes()], [[...over, 'Nets!', 'new', FIRST], [letters]]);
      equal(me.box().selectionStart, letters.length);
      await me.type('!');
      deepEqual([await me.sent(), me.boxes()], [[...over, 'Nets!', 'new', `${letters}!`, FIRST], []]);
    }
  });

  test(`${name}: the first line is emptied, and the others stay apart`, async (t) => {
    for (const first of ['', '  ']) {
      const me = await refused(t, blocks, ['new', 'two', 'three']);
      me.put(`${first}\nnew\ntwo\nthree`, 0);
      deepEqual([await me.sent(), me.boxes()], [[...over, 'new', 'two', 'three', FIRST], []]);
    }
  });

  test(`${name}: lines that were taken away and come back are lines`, async (t) => {
    const all = 'Nets!\nnew\ntwo';
    // All of it, what is below, that without the line break before it, letter by letter, and pasted elsewhere.
    for (const steps of [['', all], ['Nets!', all], ['Nets!\n', 'Nets!', all], ['Nets!\nnew\nt', 'Nets!\nnew\n',
      'Nets!\nnew', 'Nets!\nne', 'Nets!\nn', 'Nets!\n', 'Nets!', all], ['', 'Boats', '', all]]) {
      const me = await refused(t, blocks, ['new', 'two']);
      for (const value of steps) me.put(value);
      deepEqual([await me.sent(), me.boxes()], [[...over, 'Nets!', 'new', 'two', FIRST], []]);
    }
    const me = await refused(t, blocks, ['new', 'two']);
    for (const value of ['Nets!\n', 'Nets!', 'Nets! new\ntwo']) me.put(value);
    deepEqual([await me.sent(), me.boxes()], [[...over, 'Nets! new', 'two', FIRST], []]);
  });

  test(`${name}: a line break from Shift+Enter below it stays in its paragraph`, async (t) => {
    for (const again of [false, true]) {
      const me = await refused(t, blocks, ['new\nsoft', 'two\nlast']);
      if (again) {
        await me.key('Escape');
        await no(me);
      }
      // Letters over it move it, and don't end it.
      me.box().setSelectionRange(5, 5);
      await me.type('?');
      equal(me.box().selectionStart, 6);
      deepEqual([await me.sent(), me.boxes()], [[...over, 'Nets!?', 'new\nsoft', 'two\nlast', FIRST], []]);
    }
  });
}

test('one empty line below the title: letters after Escape are no part of the title', async (t) => {
  const me = await refused(t, [TITLE, BODY], ['new']);
  me.put('Nets!\n');
  await me.key('Escape');
  await me.type('xyz');
  await me.answer();
  await later();
  deepEqual([me.texts(), me.boxes()], [['Nets!', FIRST], ['xyz']]);
  deepEqual([await me.sent(), me.boxes()], [['Nets!', 'xyz', FIRST], []]);
});

test('letters on the empty last line: Enter, Escape or another no after them', async (t) => {
  for (const how of ['Enter', 'Escape', 'no', 'nothing']) {
    const me = await refused(t, [TITLE, BODY], ['new', 'two']);
    me.put('Nets!\nnew\n');
    await me.key('Escape');
    if (how !== 'nothing') await me.type('xyz');
    if (how === 'Enter') { await me.key('Enter'); await me.type('more'); }
    if (how === 'Escape') await me.key('Escape');
    if (how === 'no') { await no(me); deepEqual(me.boxes(), ['Nets!\nnew\nxyz']); }
    else await me.all();
    if (how === 'Escape' || how === 'nothing') deepEqual(me.boxes(), []);
    if (me.boxes().length) await me.sent();
    const last = { Enter: ['xyz', 'more'], Escape: ['xyz'], no: ['xyz'], nothing: [] }[how];
    deepEqual([me.texts(), me.boxes()], [['Nets!', 'new', ...last ?? [], FIRST], []], how);
  }
});

test('a letter is composed on the empty last line as the yes comes', async (t) => {
  const me = await refused(t, [TITLE, BODY], ['new', 'two']);
  me.put('Nets!\nnew\n');
  await me.key('Escape');
  const box = me.box(), at = box.value.length;
  me.event('compositionstart');
  box.setRangeText('´', at, at, 'end');
  me.event('input');
  await me.answer();
  box.setRangeText('é', at, at + 1, 'end');
  me.event('input');
  me.event('compositionend');
  await later();
  await me.type('t');
  deepEqual([await me.sent(), me.boxes()], [['Nets!', 'new', 'ét', FIRST], []]);
});

test('Enter with the first line emptied: writing goes on below the last', async (t) => {
  const me = await refused(t, [TITLE, BODY], ['new', 'two']);
  me.put('\nnew\ntwo', 0);
  await me.key('Enter');
  await me.type('We row');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['new', 'two', FIRST], ['We row']]);
  deepEqual(await me.sent(), ['new', 'two', 'We row', FIRST]);
});

test('the first line is emptied and the app says no again: the lines stay lines', async (t) => {
  const me = await refused(t, [TITLE, BODY], ['new', 'two']);
  me.put('\nnew\ntwo', 0);
  await me.key('Escape');
  await no(me);
  deepEqual(me.boxes()[0].trim(), 'new\ntwo');
  deepEqual([await me.sent(), me.boxes()], [['new', 'two', FIRST], []]);
});

test('a line break from Shift+Enter never comes to stand in the title', async (t) => {
  for (const value of ['\nnew\nsoft\ntwo', 'new\nsoft\ntwo']) {
    const me = await refused(t, [TITLE, BODY], ['new\nsoft', 'two']);
    me.put(value, value.startsWith('\n') ? 0 : value.length - 12);
    deepEqual([await me.sent(), me.boxes()], [['new', 'soft', 'two', FIRST], []]);
  }
});

test('of two line breaks side by side the caret tells which one went', async () => {
  const { linesNow, linesOf, paragraphsIn } = await import('../src/canvas/clean-text.js');
  const after = (/** @type {number} */ selectionEnd) =>
    paragraphsIn('Nets\na\nb', linesNow(was, { value: 'Nets\na\nb', selectionEnd }), false);
  const was = linesOf('Nets\na\n\nb', ['Nets', 'a\n']); // the one after `a` is from Shift+Enter
  deepEqual([after(7), after(6)], [['Nets', 'a\nb'], ['Nets', 'a', 'b']]);
});

// As before.
test('nobody says no: line breaks pasted in the title are spaces, and Shift+Enter below stays', async (t) => {
  const me = await slow(t, [TITLE, BODY]);
  await me.open('h1');
  me.box().value = 'Ne\nts\n!';
  me.event('input');
  await me.key('Enter');
  await me.type('new');
  await soft(me);
  await me.type('soft');
  await me.all();
  await me.key('Escape');
  await me.all();
  deepEqual([me.texts(), me.boxes()], [['Ne ts !', 'new\nsoft', FIRST], []]);
});

test('a page without `accept`: the lines of a pasted title are one', async (t) => {
  const me = await own(t);
  me.editor.section = { ...me.editor.section, blocks: [TITLE, BODY] };
  await later();
  await me.open('h1');
  equal(me.box().localName, 'textarea');
  for (const value of ['\nnew\ntwo', '', '\nnew\ntwo']) {
    me.box().value = value;
    me.box().dispatchEvent(new (me.box().ownerDocument.defaultView.Event)('input', { bubbles: true }));
  }
  await me.key('Escape');
  await me.settle();
  const { heading } = me.editor.section.blocks.find((/** @type {any} */ { id }) => id === 'h1');
  equal(heading, 'new two');
  ok(!me.unsaved());
});
