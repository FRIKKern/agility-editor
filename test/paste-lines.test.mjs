// Several lines pasted in a paragraph become a paragraph each, in one step, or nothing is changed.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '@agility/editor/render';
import { startPage } from '../scripts/lib/start-page.mjs';
import { project } from '../src/chrome/tui-project.js';
import { createNewPage } from '../src/model/new-page.js';
import { renderMailHtml } from '../src/ops/mail-render.js';
import { renderTuiFrame } from '../src/ops/tui-render.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';
import { slow } from '../test-support/slow-app.mjs';

const UNDO = { metaKey: true }, REDO = { metaKey: true, shiftKey: true };
const A = 'First line here.', B = 'Second line here.', C = 'Third line here.';
const p = (/** @type {string} */ id, /** @type {string} */ text, more = {}) =>
  ({ id, type: 'paragraph', text, ...more });
const abc = () => [p('a', A), p('b', B), p('c', C)];
/** One column, each block in a row of its own. @param {any[]} blocks @returns {any} */
const column = (blocks) => ({ type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
  compactOrder: 'article', relations: [], grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 24, ref: true,
    places: Object.fromEntries(blocks.map(({ id }, i) => [id, { area: [i + 1, 5, i + 2, 21] }])) } } } });
const texts = (/** @type {any} */ me) => me.editor.section.blocks.map((/** @type {any} */ at) =>
  at.heading ?? at.text ?? at.caption ?? at.label);
const note = (/** @type {any} */ me) => me.editor.querySelector('[data-slot=agility-key-note]').textContent;

/** As a browser does: what nobody takes goes in the text that has the focus. @param {any} me @param {string} words
 * @returns {Promise<boolean>} whether the editor took it itself */
async function paste(me, words) {
  const ev = new view.Event('paste', { bubbles: true, cancelable: true }), box = me.box();
  Object.defineProperty(ev, 'clipboardData', { value: { getData: () => words, files: [] } });
  box.dispatchEvent(ev);
  if (!ev.defaultPrevented && box.localName === 'textarea') {
    box.setRangeText(words, box.selectionStart, box.selectionEnd, 'end');
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
  }
  await quiet();
  return ev.defaultPrevented;
}
/** @param {any} t @param {any[]} [blocks] */
async function page(t, blocks = abc()) {
  const me = await own(t, [], { section: column(blocks) });
  return { ...me, at: (/** @type {number} */ from, to = from) => me.box().setSelectionRange(from, to) };
}

for (const [name, from, to, words, now, at] of /** @type {[string, number, number, string, string[], number][]} */ ([
  ['in the middle, three lines', 7, 7, 'one\ntwo\nthree', ['Second one', 'two', 'threeline here.'], 5],
  ['last, two lines', B.length, B.length, 'one\ntwo', [`${B}one`, 'two'], 3],
  ['first, two lines', 0, 0, 'one\ntwo', ['one', `two${B}`], 3],
  ['over chosen words', 7, 11, 'one\ntwo', ['Second one', 'two here.'], 3],
  ['over all of it', 0, B.length, 'one\ntwo', ['one', 'two'], 3],
  ['with blank lines, CRLF and a break last', 7, 7, '\r\none\r\n\r\n  \r\ntwo\r\n', ['Second one', 'twoline here.'], 3],
  ['list marks are only words', B.length, B.length, '- one\n- two', [`${B}- one`, '- two'], 5],
])) {
  test(`${name}: a paragraph each, and one Undo and one Redo`, async (t) => {
    const me = await page(t), before = me.editor.section;
    await me.open('b');
    me.at(from, to);
    equal(await paste(me, words), true);
    const done = [A, ...now, C], caret = [now.at(-1), at, at];
    for (let round = 0; round < 2; round++) {
      deepEqual([texts(me), me.caret().slice(1)], [done, caret]);
      deepEqual(Object.values(me.editor.section.layout.frames.wide.places).map(({ area }) => area[0]).sort(),
        done.map((_, i) => i + 1), 'each has a row of its own');
      await me.key('z', UNDO);
      deepEqual(me.editor.section, before);
      deepEqual(me.caret(), ['b', B, from, to], 'with the same words chosen');
      await me.key('z', REDO);
    }
    await me.settle();
    deepEqual(me.stored(), me.editor.section);
  });
}

test('words written and not yet saved come along, and stay when the paste is taken back', async (t) => {
  const me = await page(t), before = me.editor.section;
  await me.open('b');
  me.at(0, B.length);
  await me.type('My words');
  me.at(3);
  await paste(me, 'one\ntwo');
  deepEqual(texts(me), [A, 'My one', 'twowords', C]);
  await me.key('z', UNDO);
  deepEqual([texts(me), me.caret()], [[A, 'My words', C], ['b', 'My words', 3, 3]]);
  await me.key('z', UNDO);
  deepEqual(me.editor.section, before);
});

test('in a new paragraph, empty or with words, and on a page nobody has written on', async (t) => {
  const me = await page(t, [p('a', A)]);
  await me.open('a');
  await me.key('Enter');
  await paste(me, 'one\ntwo');
  deepEqual([texts(me), me.caret().slice(1)], [[A, 'one', 'two'], ['two', 3, 3]]);
  await me.key('z', UNDO);
  deepEqual([texts(me), me.caret()], [[A], ['a', '', 0, 0]], 'in the new paragraph again');
  await me.type('New');
  await paste(me, 'one\ntwo');
  deepEqual(texts(me), [A, 'Newone', 'two']);
  await me.key('z', UNDO);
  deepEqual([texts(me), me.caret().slice(1)], [[A, 'New'], ['New', 3, 3]]);

  const fresh = await own(t, [], { section: createNewPage() });
  fresh.editor.focusBlock('p1');
  await quiet();
  await paste(fresh, 'one\ntwo');
  deepEqual([texts(fresh), fresh.caret().slice(1)], [['', 'one', 'two'], ['two', 3, 3]]);
});

test('in a new paragraph with words in it, below any kind of text, no line goes in the field of that text', async (t) => {
  for (const above of [{ id: 'b', type: 'figure', src: 'https://example.org/a.png', alt: 'A pier', caption: B },
    { id: 'b', type: 'action', label: B, href: '#' }, { id: 'b', type: 'heading', level: 2, heading: B }]) {
    await t.test(above.type, async (t) => {
      const me = await page(t, [p('a', A), above, p('c', C)]);
      await me.open('b');
      await me.key('Enter');
      await me.type('New');
      await paste(me, 'one\ntwo\nthree');
      deepEqual(texts(me), [A, B, 'Newone', 'two', 'three', C]);
      deepEqual(me.editor.section.blocks.slice(2, 5).map((/** @type {any} */ { id, ...rest }) => rest),
        ['Newone', 'two', 'three'].map((text) => ({ type: 'paragraph', text })), 'and nothing else is in them');
      await me.key('z', UNDO);
      deepEqual(texts(me), [A, B, 'New', C]);
    });
  }
});

test('one line, and any other text than a paragraph, take a paste as before', async (t) => {
  for (const block of [p('b', B), { id: 'b', type: 'heading', level: 2, heading: B },
    { id: 'b', type: 'quote', text: B }, { id: 'b', type: 'action', label: B, href: '#' },
    { id: 'b', type: 'figure', src: 'https://example.org/a.png', alt: 'A pier', caption: B }]) {
    const me = await page(t, [p('a', A), block, p('c', C)]), before = me.editor.section;
    await me.open('b');
    me.at(3);
    const words = block.type === 'paragraph' ? 'one\n' : 'one\ntwo';
    equal(await paste(me, words), false, block.type);
    deepEqual([me.editor.section, me.box().value], [before, `${B.slice(0, 3)}${words}${B.slice(3)}`]);
  }
});

test('when the page can’t take them, nothing is changed, and it is said', async (t) => {
  const runs = [{ type: 'text', value: 'bold', marks: ['strong'] }];
  const me = await page(t, [p('a', A), p('b', B, { content: runs })]), before = me.editor.section;
  await me.open('b');
  me.at(3, 5);
  await paste(me, 'one\ntwo');
  deepEqual([me.editor.section, me.caret()], [before, ['b', B, 3, 5]]);
  equal(note(me), 'Not pasted: “one two”. This text has words or formatting that the page doesn’t show.');
});

test('an app that says no leaves the text as it was, and letters written meanwhile are kept', async (t) => {
  for (const more of ['', 'XY']) {
    const me = await slow(t, abc());
    await me.open('b');
    me.box().setSelectionRange(7, 11);
    me.fail('no');
    await paste(me, 'one\ntwo');
    await me.type(more);
    await me.answer();
    deepEqual(me.texts(), [A, B, C]);
    if (more) {
      deepEqual(me.caret().slice(0, 2), ['b', 'Second one\ntwoXY here.']);
      match(me.said(), /not saved: the editor refused the edit\. The words stay in the box/);
    } else {
      deepEqual(me.caret(), ['b', B, 7, 11]);
      match(me.said(), /Not pasted: “one two”\. The editor refused the edit\./);
      equal(/not saved/i.test(me.said()), false);
    }
    me.fail('');
  }
});

test('letters typed before the app has answered go on after the last pasted word', async (t) => {
  const me = await slow(t, abc());
  await me.open('b');
  me.box().setSelectionRange(7, 7);
  await paste(me, 'one\ntwo');
  await me.type('XY');
  equal(me.box().value, 'Second one\ntwoXYline here.');
  await me.answer();
  deepEqual([me.texts(), me.caret().slice(1)], [[A, 'Second one', 'twoline here.', C], ['twoXYline here.', 5, 5]]);
  await me.key('Escape');
  await me.all();
  deepEqual(me.texts(), [A, 'Second one', 'twoXYline here.', C]);
});

test('the published page, Email and Terminal have the words of both changes, in the same order', async (t) => {
  const me = await own(t, [], { section: startPage() }), { text } = me.editor.section.blocks[1];
  await me.open('p1');
  me.box().setSelectionRange(0, 0);
  await paste(me, 'one\ntwo');
  const { section } = me.editor, pasted = ['Welcome', 'one', `two${text}`];
  me.box().setSelectionRange(0, 0);
  await me.key('Backspace');
  for (const [page, all] of /** @type {[any, string[]][]} */ ([[section, pasted],
    [me.editor.section, ['Welcome', `onetwo${text}`]]])) {
    const readingOrder = page.blocks.map((/** @type {any} */ { id }) => id);
    const web = /** @type {any} */ (renderPageShape({ ...initialPage(), draft: false, sections: [page], readingOrder }));
    equal(web.status, 200, JSON.stringify(web.findings));
    const mail = renderMailHtml(page.blocks.map((/** @type {any} */ block) =>
      ({ id: block.id, type: block.type, content: block })));
    const { panes } = project(page, { cols: 200, readOnly: true });
    const read = (/** @type {string} */ html) => new view.DOMParser().parseFromString(html, 'text/html').body.textContent;
    for (const shown of [read(web.html), read(mail), renderTuiFrame(panes, { cols: 200 })]) {
      const places = all.map((words) => shown.indexOf(words));
      ok(places.every((place, i) => place > (places[i - 1] ?? -1)), `${places} in ${shown}`);
    }
  }
});

test('on a locked page nothing is pasted', async (t) => {
  const me = await slow(t, abc());
  await me.open('b');
  me.box().setSelectionRange(0, 0);
  me.editor.readOnly = true;
  await paste(me, 'one\ntwo');
  deepEqual([me.texts(), me.box().value], [[A, B, C], B]);
  match(me.said(), /Not pasted: “one two”\. The editor is read-only\./);
});
