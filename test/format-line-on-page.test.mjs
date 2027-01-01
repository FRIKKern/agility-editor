// The small line on a real paragraph: the real box, the real steps and the real page round it (formats.js and
// format-line.js together). And the ways in to the same words that no other test takes: marks changed after a no,
// marks pasted where no text is open yet, and the "Edit paragraph" form. Where the line stands in a browser is tried
// in Chrome.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { createNewPage } from '../src/model/new-page.js';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { bold, HREF, italic, link, MIXED, pageWith, run, writing } from '../test-support/formatted-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const { document } = view, LINE = '[data-slot=agility-format-line]';
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
// Three lines of 40 letters, 20 px high. The line stands 17 px over the middle of one of them.
const STARTER = 'Write a paragraph.';
const LONG = 'The water comes from the harbour and is warmed by the old engine, and the doors close at nine tonight.';

/** @param {any} t @param {any} words @param {object} [how] */
async function beside(t, words, how = {}) {
  const proto = view.Range.prototype, was = proto.getBoundingClientRect;
  t.after(() => { proto.getBoundingClientRect = was; });
  const me = await writing(t, words, { draws: true, ...how });
  proto.getBoundingClientRect = function first() { return this.getClientRects()[0] ?? null; };
  const line = () => /** @type {any} */ (document.querySelector(LINE));
  const field = () => line()?.querySelector('input');
  return { ...me, line, field, seen: () => !!line() && !line().hidden,
    button: (/** @type {string} */ name) => line().querySelector(`[aria-label="${name}"]`),
    async press(/** @type {string} */ name) {
      line().querySelector(`[aria-label="${name}"]`).click();
      await quiet();
    },
    async address(/** @type {string} */ words_) {
      field().value = words_;
      field().dispatchEvent(new view.Event('input', { bubbles: true }));
      await me.key('Enter');
    } };
}

test('on a real paragraph the line puts on a mark and a link, and the same words stay selected', async (t) => {
  const me = await beside(t, LONG);
  await me.open(45, 53);
  ok(me.seen());
  equal(me.line().style.left, '590px');
  equal(me.line().style.top, '213px');
  await me.press('Bold');
  equal(me.box().localName, 'div');
  equal(document.activeElement, me.box());
  deepEqual(me.place().slice(1), [45, 53]);
  deepEqual([me.button('Bold').getAttribute('aria-pressed'), me.line().style.top], ['true', '213px']);
  await me.press('Link');
  equal(document.activeElement, me.field());
  ok(me.box(), 'the text is open while the address is written');
  const marks = () => document.querySelector('[data-slot=agility-chosen-words]');
  equal(marks()?.children.length, 1, 'the words are still marked');
  ok(!me.canvas.contains(marks()));
  await me.address('example.org/book');
  equal(marks(), null);
  equal(document.activeElement, me.box());
  deepEqual(me.place().slice(1), [45, 53]);
  const words = LONG.slice(45, 53);
  deepEqual(me.drawn().sort(), [`a:${words}`, `strong:${words}`]);
  await me.mod('z');
  deepEqual(me.drawn(), [`strong:${words}`]);
  ok(me.seen(), 'the words are still selected after Undo');
  await me.mod('z', { shiftKey: true });
  await me.key('Escape');
  equal(me.box(), null, 'one Escape ends the text, as where there is no line');
  equal(me.line(), null);
  const mine = me.stored().find((/** @type {any} */ each) => each.text === words);
  deepEqual(mine.marks.map((/** @type {any} */ mark) => mark.type).sort(), ['bold', 'link']);
  equal(mine.marks.find((/** @type {any} */ mark) => mark.type === 'link').href, HREF);
});

test('the line stands by the row the mouse was let go on, and stays there with a mark on', async (t) => {
  const me = await beside(t, LONG);
  await me.open(0);
  me.hand.send(me.box(), 'pointerdown', placeOf(me.canvas, 'p1', 10, 2));
  await me.select(45, 95);
  ok(!me.seen(), 'not while the button is down');
  me.hand.send(me.box(), 'pointerup', placeOf(me.canvas, 'p1', 5, 1));
  await later();
  equal(me.line().style.top, '213px');
  await me.press('Italic');
  equal(me.line().style.top, '213px');
  await me.select(50, 95);
  equal(me.line().style.top, '233px', 'by keys it follows where the words end');
});

test('a template’s words, all selected as they open, have no line until the author selects some', async (t) => {
  const me = await beside(t, STARTER);
  me.editor.focusBlock('p1');
  await quiet();
  await me.key('Enter');
  deepEqual(me.place().slice(1), [0, STARTER.length]);
  document.dispatchEvent(new view.Event('selectionchange'));
  await quiet();
  ok(!me.seen());
  await me.key('Escape');
  equal(me.box(), null, 'one Escape is enough');
});

test('Escape leaves the address, then the buttons, and then the text', async (t) => {
  const me = await beside(t, LONG);
  await me.open(45, 53);
  await me.mod('k');
  equal(document.activeElement, me.field());
  await me.key('Escape');
  ok(me.seen());
  equal(document.activeElement, me.box());
  deepEqual(me.place().slice(1), [45, 53]);
  await me.key('Escape');
  ok(me.box() && !me.seen());
  await me.key('Escape');
  equal(me.box(), null);
});

test('Cmd+K with nothing selected says what is missing, and no field comes', async (t) => {
  const me = await beside(t, LONG);
  await me.open(3);
  await me.mod('k');
  ok(!me.seen());
  equal(document.activeElement, me.box());
  match(me.said(), /Select the words to link first/);
});

test('the page is drawn again while an address is written under the text: it stays, with the focus', async (t) => {
  const { innerWidth } = view;
  t.after(() => { Object.assign(view, { innerWidth }); });
  const me = await beside(t, LONG);
  Object.assign(view, { innerWidth: 600 });
  await me.open(45, 53);
  ok(!me.seen(), 'no room beside the text');
  await me.mod('k');
  const field = me.field();
  ok(me.node().contains(field));
  equal(document.activeElement, field);
  field.value = 'example.org/b';
  ok(me.editor.apply({ op: 'patch-block', id: 'h1', set: { text: 'Theirs' } }, 'Theirs'));
  await later();
  equal(document.activeElement, field);
  ok(me.box() && me.seen());
  await me.address('example.org/book');
  deepEqual(me.drawn(), [`a:${LONG.slice(45, 53)}`]);
});

for (const name of ['Bold', 'Italic', 'Link']) {
  test(`plain words that get their first mark, ${name}, keep what the page knows of their frame`, async (t) => {
    const me = await beside(t, LONG);
    await me.open(45, 53);
    // Opened by a press: no frame (writing-page.js). The page can't tell that of a box a key in the line brought.
    me.box().dataset.by = 'press';
    await me.press(name);
    if (name === 'Link') await me.address('example.org/book');
    equal(me.box().localName, 'div');
    equal(me.box().dataset.by, 'press');
    deepEqual(me.place().slice(1), [45, 53]);
  });
}

test('others’ steps while an address is written: the line and the marked words go along', async (t) => {
  const me = await beside(t, LONG);
  await me.open(45, 53);
  await me.mod('k');
  const marks = () => /** @type {any} */ (document.querySelector('[data-slot=agility-chosen-words]'));
  const places = () => [me.line().style.top, marks().style.top, marks().firstChild.style.top];
  const before = places();
  equal(before[0], '213px');
  me.field().value = 'example.org/b';
  ok(me.editor.apply({ op: 'insert-after', afterId: 'h1', block: { id: 'x1', type: 'paragraph', text: 'Theirs.' } },
    'Theirs'));
  await later();
  deepEqual(places(), ['413px', '400px', before[2]], 'another block came above');
  // A whole line of 40 letters before the author's own.
  const words = `The boat goes out at nine each morning. ${LONG}`;
  ok(me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: words } }, 'Theirs'));
  await later();
  deepEqual(places(), ['433px', '400px', `${parseFloat(before[2]) + 20}px`], 'other words came before them');
  deepEqual([document.activeElement, me.field().value], [me.field(), 'example.org/b']);
  await me.address('example.org/book');
  deepEqual(me.drawn(), [`a:${LONG.slice(45, 53)}`]);
});

test('after a no the same words with another mark are sent, and not taken for what was refused', async (t) => {
  const me = await writing(t, MIXED(), { app: true });
  await me.open(0, 3);
  await me.mod('b');
  me.fail('refused');
  await me.key('Escape');
  await me.settle();
  match(me.said(), /not saved/);
  me.fail('');
  await me.select(0, 3);
  await me.mod('b');
  await me.mod('i');
  me.box().blur();
  await later();
  await me.settle();
  equal(me.box(), null);
  deepEqual(me.stored()[0], run('One', italic));
});

/** @param {any} at @param {string} plain @param {string} html */
function paste(at, plain, html) {
  const held = /** @type {Record<string, string>} */ ({ 'text/plain': plain, 'text/html': html });
  const ev = Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
    { clipboardData: { files: [], types: Object.keys(held),
      getData: (/** @type {string} */ type) => held[type] ?? '' } });
  at.dispatchEvent(ev);
  return ev;
}

test('words pasted on “Start writing” keep their marks', async (t) => {
  const me = await own(t, [], /** @type {any} */ ({ section: createNewPage() })), { editor } = me;
  editor.focusBlock('p1');
  await quiet();
  const node = editor.querySelector('[data-block-id=p1]');
  ok(node.dataset.sample);
  node.focus();
  ok(paste(node, 'Big book', `<b>Big</b> <a href="${HREF}">book</a>`).defaultPrevented);
  await quiet();
  equal(editor.querySelector('[data-slot=agility-text]').value, 'Big book');
  await me.key('Escape');
  const { text, content } = editor.section.blocks[1];
  deepEqual((text?.blocks ?? content.blocks)[0].content, [run('Big', bold), run(' '), run('book', link)]);
});

test('words pasted while a click waits for the app keep their marks', async (t) => {
  const me = await writing(t, MIXED(), { app: true, draws: true });
  await me.open(0, 0, 'h1');
  await me.type('!');
  await me.hand.click(me.node().firstElementChild, placeOf(me.canvas, 'p1', 1));
  equal(me.node().querySelector('[data-slot=agility-text]'), null, 'the click waits');
  ok(paste(document.activeElement, 'Big', '<b>Big</b>').defaultPrevented);
  await me.settle();
  await later(60);
  deepEqual(me.place(), ['OBigne two three four five', 4, 4]);
  deepEqual(me.drawn(), ['strong:Big', 'em:two', 'a:four', 'strong:five']);
});

const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount(/** @type {any} */ { editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];

test('“Edit paragraph” opens for a paragraph with marks, by mouse and by keys, and keeps its bold', async (t) => {
  const me = await own(t, PANELS, /** @type {any} */ ({ section: pageWith(MIXED()) })), { editor } = me;
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  const { getComputedStyle } = view;
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  draw(view, canvas);
  const button = () => /** @type {any} */ (document.querySelector(
    'ui-button[aria-label="Edit paragraph"] [data-slot=button]'));
  const form = () => /** @type {any} */ (document.querySelector('[role=group][aria-label="Edit paragraph"]'));
  const text = () => canvas.querySelector('[data-slot=agility-text]'), hand = mouse(view, quiet);
  // BarkUI lets the button take the focus. It isn't here, and without that a press on it leaves no text.
  button().tabIndex = 0;
  // By mouse, straight from the open text.
  await hand.click(canvas.querySelector('[data-block-id=p1] p'), placeOf(canvas, 'p1', 5));
  ok(text(), 'the click opens the text');
  await hand.down(button(), { x: 0, y: 0 });
  await later();
  button().click();
  await quiet();
  equal(text(), null);
  equal(form().querySelector('textarea').value, 'One two three four five');
  form().querySelector('textarea').focus();
  await me.key('Escape');
  equal(form(), null);
  // By keys: Escape leaves the text, and the button is the next thing in Details.
  await me.open('p1');
  ok(text());
  await me.key('Escape');
  equal(text(), null);
  button().focus();
  button().click();
  await quiet();
  const box = form().querySelector('textarea');
  box.focus();
  box.setRangeText('!', 23, 23, 'end');
  box.dispatchEvent(new view.InputEvent('input', { bubbles: true, inputType: 'insertText', data: '!' }));
  await me.key('Escape');
  equal(form(), null);
  const { content } = editor.section.blocks[1];
  deepEqual(content.blocks[0].content.at(-1), run('five!', bold));
});
