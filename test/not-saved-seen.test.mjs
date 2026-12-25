// An app that is asked about each step (`accept`) says no to the words of an open text. The bar says that they aren't
// saved, for as long as that is true and wherever the author goes, and the app always gets an error.
import { deepEqual, doesNotMatch, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { later, quiet, slow, view } from '../test-support/slow-app.mjs';

const WORDS = 'The words stay in the box. ', RETRY = 'Press Esc in the text to retry.';
const said = (/** @type {string} */ name) => `“${name}” not saved. ${WORDS}${RETRY}`;
const SAID = said('Another paragraph');
const FOUR = [['h1', 'Draft'], ['p1', 'Another paragraph'], ['p2', 'Third'], ['p3', 'Last']]
  .map(([id, text]) => ({ id, type: 'paragraph', text }));

/** @param {any} t @param {any[]} [blocks] */
async function app(t, blocks) {
  const me = await slow(t, blocks), { editor, canvas } = me, errors = /** @type {any[]} */ ([]);
  editor.addEventListener('bp-agility:error', (/** @type {any} */ { detail }) => errors.push(detail));
  const outside = view.document.createElement('input');
  view.document.body.append(outside);
  const of = (/** @type {string} */ slot) => editor.querySelector(`[data-slot=${slot}]`);
  return { ...me, errors, outside,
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
    } };
}

/** @typedef {Awaited<ReturnType<typeof app>>} App */
for (const [what, leave] of /** @type {[string, (me: App) => unknown][]} */ ([
  ['Enter that goes on', (me) => me.key('Enter')],
  ['Enter that splits it', (me) => { me.box().setSelectionRange(7, 7); return me.key('Enter'); }],
  ['Esc', (me) => me.key('Escape')],
  ['going to a field outside the page', (me) => me.outside.focus()],
  ['choosing another block', (me) => me.editor.focusBlock('h1')],
  ['Undo', (me) => me.undo()],
])) test(`${what}: the app says no, the bar says so, and the app gets one error`, async (t) => {
  const me = await app(t);
  await me.open('p1');
  await me.type('!');
  await leave(me);
  await later();
  equal(me.waiting(), 1);
  await me.no();
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph'], ['Another paragraph!']]);
  deepEqual(me.bar(), [SAID], 'and not that a key saves the text');
  equal(me.errors.length, 1);
  match(me.alert(), /not saved: the editor refused the edit\./);
  await later(60);
  doesNotMatch(me.aloud(), /not saved/, 'the alert has read it out');
});

test('it stands while the author chooses, writes elsewhere and leaves, and goes when it is saved', async (t) => {
  const me = await app(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  await me.no();
  me.editor.focusBlock('h1');
  await later();
  ok(me.bar().includes(SAID), 'also while the app is asked again');
  await me.no();
  ok(me.bar().includes(SAID));
  await me.open('h1');
  await me.type('?');
  ok(me.bar().includes(SAID), 'beside how that text ends');
  me.outside.focus();
  await later();
  ok(me.bar().includes(SAID));
  await me.all(35);
  deepEqual([me.texts(), me.boxes()], [['Draft?', 'Another paragraph!'], []]);
  deepEqual([me.line(), me.bar()], ['', []]);
});

for (const [what, end] of /** @type {[string, (me: App) => unknown][]} */ ([
  ['has got its old words back', (me) => { me.box().value = 'Another paragraph'; return me.key('Escape'); }],
  ['was emptied', (me) => { me.box().value = ''; return me.key('Escape'); }],
])) test(`it goes when the text ${what} and closes`, async (t) => {
  const me = await app(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  await me.no();
  equal(me.line(), SAID);
  await end(me);
  await later();
  deepEqual([me.boxes(), me.line(), me.bar()], [[], '', []]);
});

for (const [what, go, why] of /** @type {[string, (me: App) => unknown, string][]} */ ([
  ['the app puts the page in again', (me) => { me.editor.section = me.editor.section; }, 'was no longer open'],
  ['the app deletes the block', async (me) => {
    ok(me.editor.apply({ op: 'remove-block', id: 'p1' }));
    await me.answer();
  }, 'it was in is gone'],
])) test(`${what}: the words that went with the box are named in the bar, and the line is gone`, async (t) => {
  const me = await app(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  await me.no();
  equal(me.line(), SAID);
  await go(me);
  await later(35);
  deepEqual([me.boxes(), me.line()], [[], '']);
  ok(me.bar().includes(`Not saved: “!”. The text ${why}.`), me.bar().join(' | '));
  match(me.alert(), /Dropped: Another paragraph!$/, 'the alert is left as it was');
});

test('asked again after another step and refused again, it leaves what is said of that step', async (t) => {
  const me = await app(t, FOUR);
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  await me.no();
  me.editor.focusBlock('p2');
  await later();
  await me.no();
  ok(me.editor.deleteBlock());
  await me.answer();
  await later();
  equal(me.waiting(), 1, 'the words are asked for again');
  await me.no();
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph', 'Last'], ['Another paragraph!']]);
  equal(me.bar().length, 2, me.bar().join(' | '));
  match(me.bar().join(' | '), /Deleted .+\. Undo takes it back\./);
  ok(me.bar().includes(SAID));
});

test('words that can never be stored there keep their reason through a lock, until the text closes', async (t) => {
  const me = await app(t, [FOUR[0], { id: 'p1', type: 'paragraph', title: 'Older' }]);
  me.editor.contract = '0.2';
  me.editor.section = me.editor.section;
  await quiet();
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  const never = `“Older” not saved: it can’t be changed here. ${WORDS}Copy your words.`;
  equal(me.line(), never);
  me.editor.readOnly = true;
  await me.key('Escape');
  match(me.alert(), /not saved: the editor is read-only\./);
  equal(me.line(), never);
  me.editor.readOnly = false;
  await quiet();
  me.box().value = 'Older';
  await me.key('Escape');
  deepEqual([me.boxes(), me.line(), me.bar()], [[], '', []]);
});

test('of two such texts the newest is named, and then the one that is left', async (t) => {
  const me = await app(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  await me.no();
  me.editor.focusBlock('h1');
  await later();
  await me.no();
  await me.open('h1');
  await me.type('?');
  await me.key('Escape');
  await me.no();
  equal(me.line(), said('Draft'), 'also when the first has been asked for once more');
  me.boxOf('h1').focus();
  me.boxOf('h1').value = 'Draft';
  await me.key('Escape');
  equal(me.line(), SAID);
});

test('a paragraph that was emptied: nothing is said of words in the box, and the app gets one error', async (t) => {
  const me = await app(t);
  await me.open('p1');
  me.box().value = '';
  me.event('input');
  await me.key('Backspace');
  equal(me.waiting(), 1);
  await me.no();
  deepEqual([me.texts(), me.boxes()], [['Draft', 'Another paragraph'], ['']]);
  equal(me.line(), '“Another paragraph” not saved. Press Backspace in the text to retry.');
  equal(me.errors.length, 1);
});

test('Esc in a new paragraph: the bar says so, and the app gets one error', async (t) => {
  const me = await app(t);
  await me.open('p1');
  await me.key('Enter');
  await me.type('New');
  await me.key('Escape');
  equal(me.waiting(), 1);
  await me.no();
  deepEqual([me.boxes(), me.line(), me.errors.length], [['New'], said('New paragraph'), 1]);
});

for (const [what, step] of /** @type {[string, (me: App) => unknown][]} */ ([
  ['Delete', (me) => { me.editor.focusBlock('p2'); return me.editor.deleteBlock(); }],
  ['a quote from the palette', (me) => me.editor.apply({ op: 'insert-after', afterId: 'p1',
    block: { id: 'q1', type: 'quote', text: 'Words' } }, 'Inserted Quote', 'q1')],
])) test(`${what} that the app says no to: it gets one error`, async (t) => {
  const me = await app(t, FOUR);
  await step(me);
  equal(me.waiting(), 1);
  await me.no();
  deepEqual([me.errors.length, me.line()], [1, '']);
});

test('an app that takes its `accept` away while a step waits still gets the error', async (t) => {
  const me = await app(t);
  await me.open('p1');
  await me.type('!');
  await me.key('Enter');
  me.editor.accept = null;
  await me.no();
  deepEqual([me.errors.length, me.line()], [1, SAID]);
});

test('under contract 0.2 the app gets one error, as before', async (t) => {
  const me = await app(t);
  me.editor.contract = '0.2';
  me.editor.section = me.editor.section;
  await quiet();
  await me.open('p1');
  await me.type('!');
  await me.key('Enter');
  equal(me.waiting(), 1);
  await me.no();
  deepEqual([me.errors.length, me.line()], [1, SAID]);
});

test('words refused during a lock get the line, and no advice to send them over somebody else’s', async (t) => {
  const me = await app(t);
  await me.open('p1');
  await me.type('!');
  me.editor.readOnly = true;
  await me.key('Escape');
  match(me.alert(), /not saved: the editor is read-only\./);
  const locked = '“Another paragraph” not saved: the page was locked. The words stay in the box.';
  equal(me.line(), `${locked} ${RETRY}`);
  me.editor.readOnly = false;
  ok(me.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Theirs' } }));
  await me.answer();
  await later();
  equal(me.line(), locked, 'Esc would put these words in place of theirs');
  await me.key('Escape');
  match(me.alert(), /not saved: somebody else changed this text/);
  equal(me.line(), locked);
});

for (const [letters, drawn] of /** @type {[number, string][]} */ ([
  [50, `“He…” not saved. ${RETRY}`], [30, `“He said ‘no’ and left…” not saved. ${RETRY}`],
])) test(`a name with quotes and a line break in it is cut, ${letters} letters to a line`, async (t) => {
  const { prototype } = view.HTMLElement, { getComputedStyle } = view;
  const high = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(prototype, 'offsetHeight'));
  const me = await app(t, [FOUR[0], { id: 'p1', type: 'paragraph',
    text: 'He said “no” and left\nthe boats where they were' }]);
  t.after(() => {
    Object.defineProperty(prototype, 'offsetHeight', high);
    view.getComputedStyle = getComputedStyle;
  });
  await me.open('p1');
  await me.type('!');
  await me.key('Escape');
  // No layout here: a line is 20 px high and has room for so many letters.
  Object.defineProperty(prototype, 'offsetHeight', { configurable: true, get() {
    return 20 * Math.ceil((this.dataset.said ?? this.textContent).length / letters);
  } });
  view.getComputedStyle = (/** @type {any} */ at) => at.dataset?.slot === 'agility-said'
    ? /** @type {any} */ ({ minHeight: '20px' }) : getComputedStyle(at);
  await me.no();
  equal(me.line(), said('He said ‘no’ and left the boats where they were'), 'all of it is there');
  equal(me.editor.querySelector('[data-slot=agility-not-saved]').dataset.said, drawn);
});
