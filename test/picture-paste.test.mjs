// A picture pasted on Agility's own page, without a browser: it lands where a drop on the same block would put it, and
// a text that is open is put in the page first, with the picture below its words. scripts/dev-picture-paste.test.mjs
// does it with the clipboard of a real browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../scripts/lib/start-page.mjs';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { shortOf } from '../src/chrome/said-fit.js';
import { belowWords } from '../src/element/below-words.js';
import { mountPictureDrop, WORDS } from '../src/element/picture-drop.js';
import { asks, own, quiet, view } from '../test-support/held-saves.mjs';
import { PIXEL } from '../test-support/picture-panel.mjs';

const doc = view.document, PANELS = [{ id: 'block-inspector', mount: mountBlockInspector }];
const TEXT = '[data-slot=agility-text]', FILE = '[data-slot=agility-block-inspector] input[type=file]';
const file = (name = 'shot.png') => new view.File([PIXEL], name, { type: 'image/png' });
const later = (/** @type {number} */ ms) => new Promise((done) => { setTimeout(done, ms); });

/** No picture is made ready here: a file that is put in the panel's file field is on the road every chosen file goes.
 * `given` has the block each was for. @param {import('node:test').TestContext} t @param {any} me the page */
function paster(t, me) {
  const { editor } = me, input = view.HTMLInputElement.prototype;
  const files = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(input, 'files'));
  /** @type {string[]} */ const given = [];
  Object.assign(view, { focus() {}, DataTransfer: class {
    /** @type {File[]} */ files = [];
    items = { add: (/** @type {File} */ one) => { this.files.push(one); } };
  } });
  Object.defineProperty(input, 'files',
    { configurable: true, get: () => [], set() { given.push(editor.selected[0]); } });
  const stop = (/** @type {Event} */ event) => {
    if (/** @type {Element} */ (event.target).matches(FILE)) event.stopImmediatePropagation();
  };
  view.addEventListener('change', stop, true);
  // Every page here has the same document, which the one before must no longer listen to.
  /** @type {any[][]} */ const heard = [];
  const add = doc.addEventListener;
  doc.addEventListener = (/** @type {any[]} */ ...how) => { heard.push(how); add.apply(doc, how); };
  mountPictureDrop(doc, editor);
  doc.addEventListener = add;
  t.after(() => {
    for (const how of heard) doc.removeEventListener(...how);
    Reflect.deleteProperty(view, 'DataTransfer');
    Object.defineProperty(input, 'files', files);
    view.removeEventListener('change', stop, true);
  });
  return { ...me, given,
    ids: () => editor.section.blocks.map((/** @type {any} */ { id }) => id),
    block: (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ each) => each.id === id),
    said: (/** @type {string} */ words) => {
      const note = doc.querySelector('[data-slot=agility-key-note]')?.textContent ?? '';
      ok([words, shortOf(words)].includes(note), `“${note}” is not “${words}”`);
    },
    /** Whether it was taken. @param {File[]} [some] @param {string} [words] copied with it */
    async paste(some = [file()], words = '') {
      const event = Object.assign(new view.Event('paste', { bubbles: true, cancelable: true }),
        { clipboardData: { files: some, types: words ? ['text/plain', 'Files'] : ['Files'], getData: () => words } });
      (doc.activeElement ?? doc.body).dispatchEvent(event);
      await later(event.defaultPrevented ? 700 : 20);
      await quiet();
      return event.defaultPrevented;
    } };
}
const page = async (/** @type {import('node:test').TestContext} */ t) =>
  paster(t, await own(t, PANELS, /** @type {any} */ ({ section: startPage() })));

test('with a paragraph chosen it comes below it, and a chosen picture is replaced', async (t) => {
  const me = await page(t), start = me.ids();
  me.editor.focusBlock('p1');
  await quiet();
  equal(await me.paste(), true);
  const [, , added] = me.ids();
  deepEqual([me.ids(), me.block(added).type, me.given], [start.toSpliced(2, 0, added), 'figure', [added]]);
  me.editor.focusBlock('img');
  await quiet();
  await me.paste();
  deepEqual([me.ids().length, me.given], [start.length + 1, [added, 'img']]);
  await me.settle();
});

test('in the middle of a sentence the words are put in the page first, as a step of their own', async (t) => {
  const me = await page(t), start = me.ids(), { text } = me.block('p1');
  await me.open('p1');
  await me.type(' and');
  await me.paste();
  const added = me.ids()[2];
  deepEqual([me.block('p1').text, me.ids(), me.given], [`${text} and`, start.toSpliced(2, 0, added), [added]]);
  me.undo();
  await quiet();
  deepEqual([me.block('p1').text, me.ids()], [`${text} and`, start], 'one Undo takes the picture’s block');
  me.undo();
  await quiet();
  equal(me.block('p1').text, text, 'and the next one the words');
  await me.settle();
});

test('an open caption is a text: its picture stays, and the new one comes below', async (t) => {
  const me = await page(t), start = me.ids(), { src, caption = '' } = me.block('img');
  await me.open('img');
  equal(me.box().getAttribute('aria-label'), 'Image caption');
  await me.type(' at dusk');
  await me.paste();
  const at = start.indexOf('img') + 1, added = me.ids()[at];
  deepEqual([me.block('img').src, me.block('img').caption], [src, `${caption} at dusk`.trim()]);
  deepEqual([me.ids(), me.given], [start.toSpliced(at, 0, added), [added]]);
  await me.settle();
});

for (const words of ['New words', '']) {
  const where = words ? 'it comes below that one' : 'with no words it comes below the text before';
  test(`in a new paragraph ${where}`, async (t) => {
    const me = await page(t), start = me.ids();
    await me.open('p1');
    await me.key('Enter');
    equal(me.box().dataset.draft, '', 'it has no block yet');
    await me.type(words);
    await me.paste();
    const [, , next, after] = me.ids(), added = words ? after : next;
    deepEqual([me.block(added).type, me.given], ['figure', [added]]);
    if (words) equal(me.block(next).text, words);
    equal(me.ids().length, start.length + (words ? 2 : 1));
    await me.settle();
  });
}

test('words an app says no to stay in their box, and no picture is put in', async (t) => {
  const me = paster(t, await asks(t)), start = me.ids();
  await me.open('p1');
  await me.type(' kept');
  me.fail('refused');
  const pasted = me.paste();
  await later(20);
  await me.answer();
  await pasted;
  deepEqual([me.ids(), me.given, me.waiting()], [start, [], 0]);
  equal(doc.querySelector(TEXT)?.value, 'Another paragraph kept');
  me.said(WORDS.busy);
  me.fail('');
});

test('what can’t be pasted is answered, and changes nothing', async (t) => {
  const me = await page(t), start = structuredClone(me.editor.section);
  const same = () => deepEqual([me.editor.section, me.given], [start, []]);
  me.editor.focusBlock('p1');
  await quiet();
  await me.paste([file(), file('two.png')]);
  me.said(WORDS.oneOnly);
  same();
  me.editor.setAttribute('readonly', '');
  await me.paste();
  me.said(WORDS.locked);
  same();
  me.editor.removeAttribute('readonly');
  const box = doc.body.appendChild(doc.createElement('input'));
  box.focus();
  await quiet();
  equal(await me.paste(), true);
  me.said(WORDS.choose);
  same();
  await me.open('p1');
  equal(await me.paste([file()], 'words'), false, 'words with a picture are the browser’s to paste');
  ok(doc.querySelector(TEXT), 'and the text stays open');
  same();
  await me.settle();
});

test('the block a picture follows, once its text is closed', () => {
  equal(belowWords('b', ['a', 'b', 'c'], ['a', 'b', 'c']), 'b');
  equal(belowWords('b', ['a', 'b', 'c'], ['a', 'b', 'new', 'more', 'c']), 'more');
  equal(belowWords('c', ['a', 'b', 'c'], ['a', 'b', 'c', 'new']), 'new');
  equal(belowWords('b', ['a', 'b', 'c'], ['a', 'c']), 'a', 'an emptied paragraph went');
  equal(belowWords('a', ['a', 'b'], ['b']), 'b', 'and the first one');
});
