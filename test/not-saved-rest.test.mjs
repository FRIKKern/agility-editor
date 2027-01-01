// What not-saved-seen.test.mjs leaves: an app (`accept`) says no to a step that isn't words, words are refused by a
// lock or because the text can't be written in any more, and refused words come into the page another way. An author
// who looks at the page sees it each time, and the line that says so is true.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { putSaid } from '../src/chrome/said-place.js';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const WORDS = 'The words stay in the box.', RETRY = 'Press Esc in the text to retry.';
const SAID = `“Another paragraph” not saved. ${WORDS} ${RETRY}`;
const LOCKED = (/** @type {string} */ name) => `“${name}” not saved: the page was locked. ${WORDS} ${RETRY}`;
const blocks = (/** @type {Record<string, string>} */ texts) =>
  Object.entries(texts).map(([id, text]) => ({ id, type: 'paragraph', text }));
const FOUR = blocks({ h1: 'Draft', p1: 'Another paragraph', p2: 'Third', p3: 'Last' });

/** @param {any} t @param {any[]} [page] */
async function app(t, page = FOUR) {
  const me = await slow(t, page), { editor, canvas } = me;
  const outside = view.document.createElement('input');
  view.document.body.append(outside);
  const of = (/** @type {string} */ slot) => editor.querySelector(`[data-slot=${slot}]`);
  return { ...me, outside,
    line: () => of('agility-not-saved')?.textContent ?? '',
    alert: () => of('agility-status')?.textContent ?? '',
    aloud: () => of('agility-said-aloud')?.textContent ?? '',
    /** What can be seen in the bar, each message by itself. */
    bar: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')].filter((at) => !at.hidden)
      .map((at) => at.firstElementChild.textContent),
    boxOf: (/** @type {string} */ id) => canvas.querySelector(`[data-block-id=${id}] textarea`),
    /** The app says no to what it has been asked, also when that is asked again. */
    async no() {
      me.fail('no');
      for (let i = 0; i < 5 && me.waiting(); i++) { await me.answer(); await later(); }
      me.fail('');
      equal(me.waiting(), 0, 'nothing is asked any more');
    },
    /** p1 gets these letters, and the app says no to them. */
    async refuse(letters = '!') {
      await me.open('p1');
      await me.type(letters);
      await me.key('Escape');
      await this.no();
    } };
}
/** @typedef {Awaited<ReturnType<typeof app>>} App */

/** An article that Compact shows in another order. */
function turned() {
  const { sections: [section] } = initialPage(), { wide, compact } = /** @type {any} */ (section.layout.frames);
  Object.assign(section.layout, { article: true });
  Object.assign(wide, { ref: true, places: { h1: { area: [1, 5, 2, 21] }, p1: { area: [2, 5, 3, 21] } } });
  Object.assign(compact, { places: { h1: { area: [2, 1, 3, 9] }, p1: { area: [1, 1, 2, 9] } } });
  return section;
}
const order = (/** @type {App} */ me) =>
  me.editor.querySelector('[aria-label="Follow article order"] [data-slot=button]');

for (const [what, step, no] of /** @type {[string, (me: App) => unknown, string][]} */ ([
  ['Delete', (me) => { me.editor.focusBlock('p2'); return me.editor.deleteBlock(); }, 'Could not delete this block.'],
  ['a quote from the palette', (me) => {
    me.editor.focusBlock('p2');
    return me.editor.apply({ op: 'insert-after', afterId: 'p2', block: { id: 'q1', type: 'quote', text: 'Words' } },
      'Inserted Quote', 'q1');
  }, 'Could not add Quote.'],
  ['Follow article order', async (me) => {
    me.editor.section = turned();
    await quiet();
    me.editor.focusBlock('p1');
    order(me).click();
  }, 'Could not follow article order.'],
])) test(`${what}: the app says no, the bar shows it, and it is read out once`, async (t) => {
  const me = await app(t);
  await step(me);
  equal(me.waiting(), 1);
  await me.no();
  ok(me.bar().includes(`${no} No room`), me.bar().join(' | '));
  equal(me.alert(), `${no} No room`);
  await later(70);
  doesNotMatch(me.aloud(), /Could not/, 'the alert has read it out');
  me.editor.focusBlock('h1');
  await later();
  deepEqual(me.bar(), [], 'the next choice ends it');
});

test('what is said in the same place after a no is read out as ever', async (t) => {
  const me = await app(t);
  me.editor.focusBlock('p2');
  me.editor.deleteBlock();
  await me.no();
  me.editor.deleteBlock();
  await me.answer();
  await later(70);
  match(me.bar().join(' | '), /^Deleted .+\. Undo takes it back\.$/);
  match(me.aloud(), /Deleted/);
});

test('Follow article order goes through the second time: what was said of the no goes', async (t) => {
  const me = await app(t);
  me.editor.section = turned();
  await quiet();
  me.editor.focusBlock('h1');
  order(me).click();
  await me.no();
  ok(me.bar().includes('Could not follow article order. No room'), me.bar().join(' | '));
  order(me).click();
  await me.answer();
  await later();
  equal(order(me), null, 'the order is followed');
  deepEqual([me.editor.selected, me.bar()], [['h1'], []]);
});

test('a no to a step stands beside words that aren’t saved and a fault in a field, and a failed save covers it',
  async (t) => {
    const me = await app(t), no = 'Could not delete this block. No room';
    await me.refuse();
    me.editor.focusBlock('p2');
    await later();
    await me.no();
    ok(me.editor.deleteBlock());
    await me.no();
    deepEqual(me.bar().sort(), [no, SAID].sort());
    /** @type {HTMLElement[]} */ const parts = [];
    for (const kind of /** @type {const} */ (['fault', 'error'])) {
      const part = view.document.createElement('p');
      ok(putSaid(me.editor, [part], kind));
      part.textContent = kind;
      parts.push(part);
      await later();
      equal(me.bar().includes(no), kind === 'fault', me.bar().join(' | '));
      ok(me.bar().includes(SAID) && me.bar().includes(kind));
    }
  });

test('the app says no and the page can’t be drawn then: both are said, and each goes when it is over', async (t) => {
  const me = await app(t), doc = /** @type {any} */ (view.document), make = doc.createElement;
  const no = 'Could not delete this block. No room', stale = /^Something went wrong\./;
  let fails = 0;
  // As in draw-fails.test.mjs: only the blocks of a page being drawn, not what the bar makes.
  doc.createElement = /** @this {any} */ function (/** @type {string} */ name, /** @type {any[]} */ ...rest) {
    if (fails && name === 'div' && /renderCanvas/.test(new Error().stack ?? '')) {
      fails--;
      throw new Error('not drawn');
    }
    return make.call(this, name, ...rest);
  };
  const had = Object.getOwnPropertyDescriptor(globalThis, 'reportError');
  Object.defineProperty(globalThis, 'reportError', { configurable: true, value() {} });
  t.after(() => {
    Reflect.deleteProperty(doc, 'createElement');
    if (had) Object.defineProperty(globalThis, 'reportError', had);
    else Reflect.deleteProperty(globalThis, 'reportError');
  });
  me.editor.focusBlock('p2');
  ok(me.editor.deleteBlock());
  fails = 1;
  await me.no();
  equal(fails, 0, 'one drawing failed');
  deepEqual(me.texts(), FOUR.map(({ text }) => text));
  ok(me.bar().includes(no) && me.bar().some((line) => stale.test(line)), me.bar().join(' | '));
  me.editor.refreshValues();
  await later();
  deepEqual(me.bar(), [no], 'the page is as it should be, and the block is still there');
});

test('a lock: the bar says so, it is true when the lock is over too, and goes when the words are saved', async (t) => {
  const me = await app(t);
  await me.open('p1');
  await me.type('!');
  me.editor.readOnly = true;
  await me.key('Escape');
  equal(me.line(), LOCKED('Another paragraph'));
  ok(me.bar().includes(me.line()));
  me.editor.readOnly = false;
  await later();
  deepEqual([me.waiting(), me.line()], [0, LOCKED('Another paragraph')], 'the author is still in the text');
  me.outside.focus();
  await later();
  await me.all();
  deepEqual([me.texts()[1], me.boxes(), me.line()], ['Another paragraph!', [], '']);
});

test('a lock on one text doesn’t cover what an app said no to in another', async (t) => {
  const me = await app(t);
  await me.refuse();
  me.editor.focusBlock('h1');
  await later();
  await me.no();
  await me.open('h1');
  await me.type('?');
  me.editor.readOnly = true;
  await me.key('Escape');
  equal(me.line(), SAID);
  me.editor.readOnly = false;
  await later();
  me.boxOf('p1').focus();
  me.boxOf('p1').value = 'Another paragraph';
  await me.key('Escape');
  equal(me.line(), LOCKED('Draft'), 'then the one that is left');
});

test('a save that didn’t complete before the words: they get the line', async (t) => {
  const me = await app(t), { editor } = me;
  editor.accept = null;
  await me.open('p3');
  editor.addEventListener('bp-agility:ops', () => { editor.readOnly = true; }, { once: true });
  await me.type('!');
  await me.key('Enter');
  await me.type('New');
  await me.key('Escape');
  editor.setAttribute('draft-unsaved', '');
  editor.readOnly = false;
  await later();
  match(me.alert(), /not saved: the previous save did not complete\./);
  equal(me.line(), `“New paragraph” not saved. ${WORDS} ${RETRY}`);
});

for (const first of [true, false]) {
  test(`the text can’t be written in any more${first ? ', after a no' : ''}: the author is told to copy`, async (t) => {
    const me = await app(t);
    if (first) await me.refuse();
    else {
      await me.open('p1');
      await me.type('!');
    }
    equal(me.line(), first ? SAID : '');
    // Code: italic can be written here since decision 0018.
    const content = { blocks: [{ type: 'paragraph',
      content: [{ type: 'text', text: 'Theirs', marks: [{ type: 'code' }] }] }] };
    // An app that is asked can't take `paragraph-content` (field-step.js).
    ok(me.editor.apply([{ op: 'remove-block', id: 'p1' },
      { op: 'insert-after', afterId: 'h1', block: { id: 'p1', type: 'paragraph', content } }], 'Changed'));
    await me.answer();
    await later();
    equal(me.boxOf('p1').value, 'Another paragraph!');
    equal(me.line(), `“Another paragraph” not saved: it couldn’t be written in here. ${WORDS} Copy your words.`);
    match(me.alert(), /in here any more\. The words stay in the box\. Copy your words\.$/);
  });
}

test('the app puts the very same words in: nothing says any more that they aren’t saved', async (t) => {
  const me = await app(t);
  await me.refuse();
  equal(me.line(), SAID);
  ok(me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Another paragraph!' } }, 'Changed'));
  await me.answer();
  await later();
  equal(me.texts()[1], 'Another paragraph!');
  deepEqual([me.line(), me.alert(), me.boxOf('p1')?.title ?? ''], ['', '', '']);
});

test('the app puts other words in: the line stays, without advice to send the author’s over them', async (t) => {
  const me = await app(t);
  await me.refuse();
  ok(me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Theirs' } }, 'Changed'));
  await me.answer();
  await later();
  equal(me.line(), `“Another paragraph” not saved. ${WORDS}`);
});

/** The app puts the page in with this text in p1. @param {App} me @param {string} text */
async function load(me, text) {
  const { section } = me.editor;
  section.blocks[1].text = text;
  me.editor.section = section;
  await later(35);
}
const LOST = 'Not saved: “more”. The text was no longer open.';

test('a page comes with the same words in the same block: they aren’t called lost', async (t) => {
  const me = await app(t, blocks({ h1: 'Draft', p1: 'Read', p2: 'Third' }));
  await me.refuse(' more');
  await load(me, 'Read more');
  deepEqual([me.boxes(), me.line()], [[], '']);
  doesNotMatch(me.bar().join(' | '), /Not saved/);
});

test('lost words are named also when another block already says the same, until they come back', async (t) => {
  const me = await app(t, blocks({ h1: 'Read more', p1: 'Read', p2: 'Third' }));
  await me.refuse(' more');
  await load(me, 'Read');
  ok(me.bar().includes(LOST), me.bar().join(' | '));
  ok(me.editor.apply({ op: 'patch-block', id: 'p2', set: { text: 'Read more' } }, 'Changed'));
  await me.answer();
  await later();
  ok(!me.bar().includes(LOST), me.bar().join(' | '));
});
