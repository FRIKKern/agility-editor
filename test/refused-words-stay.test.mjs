// An app that is asked about each step (`accept`) has said no to the words of a text, which stays open with them. A yes
// to a step in another text draws the page, and the app is asked for the refused words again. Until it answers they are
// on the page and in no document: the author sees them, they count as unsaved, and leaving the page asks first.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { quiet, view } from '../test-support/held-saves.mjs';

const doc = /** @type {any} */ (view.document), later = () => new Promise((done) => { setTimeout(done, 8); });
const TEXTS = { h1: 'Draft', p1: 'Another', p2: 'Third', p3: 'Last' };

/** @param {import('node:test').TestContext} t @param {object} [p1] what p1 is, when it is no paragraph */
async function app(t, p1) {
  const main = doc.createElement('main'), blocks = Object.entries(TEXTS)
    .map(([id, text]) => id === 'p1' && p1 ? { id, ...p1 } : { id, type: 'paragraph', text });
  doc.body.replaceChildren(main);
  const mounted = /** @type {any} */ (await mountAgilityEditor(main, { section: { type: 'section', id: 's1', blocks,
    layout: { mode: 'place', article: true, compactOrder: 'article', relations: [],
      grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 24, ref: true, places: { h1: { area: [1, 5, 2, 21] } } } } } } })), { editor } = mounted;
  /** What the app is asked, and owes an answer. @type {{ id: string, text: string, say: (yes: boolean) => void }[]} */
  const owed = [];
  let rev = 1;
  editor.accept = (/** @type {any[]} */ [op]) => new Promise((done, fail) => {
    const { text = op.block?.text, caption = text, label = caption } = op.set ?? {};
    owed.push({ id: op.id, text: label ?? op.op,
      say: (yes) => yes ? done({ rev: String(++rev) }) : fail(new Error('No room')) });
  });
  // As docs/SDK.md tells an app to ask.
  const warn = (/** @type {Event} */ event) => { if (mounted.unsaved) event.preventDefault(); };
  view.addEventListener('beforeunload', warn);
  t.after(async () => {
    view.removeEventListener('beforeunload', warn);
    while (owed.length) await answer(true);
    mounted.destroy();
    doc.body.replaceChildren();
  });
  const settled = async () => { await quiet(); await later(); };
  const answer = async (/** @type {boolean} */ yes) => { owed.shift()?.say(yes); await settled(); };
  const key = async (/** @type {string} */ name) => {
    doc.activeElement.dispatchEvent(new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    await settled();
  };
  const boxOf = (/** @type {string} */ id) => editor.querySelector(`[data-block-id=${id}] [data-slot=agility-text]`);
  return { app: mounted, editor, owed, answer, key, boxOf, settled,
    asked: () => owed.map(({ id, text }) => [id, text]),
    texts: () => editor.section.blocks.map((/** @type {any} */ at) => at.text ?? at.caption ?? at.label),
    boxes: () => [...editor.querySelectorAll('[data-slot=agility-text]')].map(({ value }) => value),
    async write(/** @type {string} */ letters) {
      const box = doc.activeElement;
      ok(box.matches('[data-slot=agility-text]'), 'the author is in a text');
      box.setRangeText(letters, box.selectionStart, box.selectionEnd, 'end');
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      await settled();
    },
    /** Opens a text. The app says no to what it is asked again on the way. @param {string} id */
    async open(id) {
      editor.focusBlock(id);
      await settled();
      for (let i = 0; i < 5 && owed.length; i++) await answer(false);
      equal(owed.length, 0, 'nothing is asked any more');
      await key('Enter');
      equal(doc.activeElement, boxOf(id));
    },
    /** The app says no to these letters in text `id`. @param {string} id @param {string} letters */
    async refuse(id, letters) {
      await this.open(id);
      await this.write(letters);
      await key('Escape');
      for (let i = 0; i < 5 && owed.length; i++) await answer(false);
      equal(boxOf(id)?.value, TEXTS[/** @type {keyof typeof TEXTS} */ (id)] + letters);
    },
    /** The app says yes to a letter in h1, and is asked again for what it said no to. */
    async another() {
      await this.open('h1');
      await this.write('!');
      await key('Escape');
      await answer(true);
    },
    leaveAsks() {
      const event = new view.Event('beforeunload', { cancelable: true });
      view.dispatchEvent(event);
      return event.defaultPrevented;
    },
    line: () => editor.querySelector('[data-slot=agility-not-saved]')?.textContent ?? '',
    /** The words of `id` are on the page, in a box, and nobody can leave them without being asked: now, and once the
     * app has saved the page, which it does without them. @param {string} id @param {string} words */
    async held(id, words) {
      const now = () => ({ box: boxOf(id)?.value, typing: mounted.typing, unsaved: mounted.unsaved,
        asks: this.leaveAsks() }), before = now();
      await mounted.save();
      const well = { box: words, typing: true, unsaved: true, asks: true };
      deepEqual({ before, saved: now() }, { before: well, saved: well });
    } };
}

for (const yes of [false, true]) {
  test(`refused words are asked for again: they are in the box until the app answers, then ${yes ? 'yes' : 'no'}`,
    async (t) => {
      const me = await app(t);
      await me.refuse('p1', ' mine');
      await me.open('h1');
      await me.write('!');
      await me.key('Escape');
      deepEqual(me.asked(), [['h1', 'Draft!']]);
      await me.answer(true);
      deepEqual(me.asked(), [['p1', 'Another mine']], 'asked for again, and not answered');
      ok(me.line().includes('The words stay in the box.'));
      await me.held('p1', 'Another mine');
      await me.answer(yes);
      deepEqual([me.texts()[1], me.boxOf('p1')?.value, me.asked(), me.line() === ''],
        [yes ? 'Another mine' : 'Another', yes ? undefined : 'Another mine', [], yes]);
      if (!yes) await me.held('p1', 'Another mine');
    });
}

test('two refused texts: both are in their boxes while the app is asked for one after the other', async (t) => {
  const me = await app(t);
  await me.refuse('p1', ' mine');
  await me.refuse('p2', ' too');
  await me.open('h1');
  await me.write('!');
  await me.key('Escape');
  await me.answer(true);
  for (let left = 2; left; left--) {
    equal(me.owed.length, 1);
    const open = { p1: 'Another mine', p2: 'Third too' }, stored = me.texts();
    if (stored[1] === 'Another') await me.held('p1', open.p1);
    if (stored[2] === 'Third') await me.held('p2', open.p2);
    await me.answer(true);
  }
  deepEqual([me.texts(), me.asked()], [['Draft!', 'Another mine', 'Third too', 'Last'], []]);
});

test('the page is drawn while refused words are asked for, and the author writes in another text', async (t) => {
  const me = await app(t);
  await me.refuse('p1', ' mine');
  await me.open('h1');
  await me.write('!');
  me.editor.refreshValues();
  await me.settled();
  deepEqual(me.asked(), [['p1', 'Another mine']]);
  await me.held('p1', 'Another mine');
  me.editor.refreshValues();
  await me.settled();
  await me.held('p1', 'Another mine');
  equal(doc.activeElement, me.boxOf('h1'), 'the author is where they were');
  equal(me.boxOf('h1').value, 'Draft!');
  await me.answer(false);
  await me.held('p1', 'Another mine');
});

for (const [what, p1] of /** @type {[string, object][]} */ ([
  ['a caption', { type: 'figure', src: 'https://a.example/a.png', alt: 'A pier', caption: 'Another' }],
  ['a button', { type: 'action', label: 'Another', href: 'https://a.example/' }]])) {
  test(`${what} the app refused is in its box while it is asked for again`, async (t) => {
    const me = await app(t, p1);
    await me.refuse('p1', ' mine');
    await me.another();
    deepEqual(me.asked(), [['p1', 'Another mine']]);
    await me.held('p1', 'Another mine');
    await me.answer(true);
    deepEqual([me.texts()[1], me.boxes()], ['Another mine', []]);
  });
}

/** A new paragraph below `id`, which the app says no to. @param {Awaited<ReturnType<typeof app>>} me
 * @param {string} id */
async function newBelow(me, id) {
  await me.open(id);
  await me.key('Enter');
  await me.write('New');
  await me.key('Escape');
  while (me.owed.length) await me.answer(false);
}

test('a new paragraph the app refused is in its box while it is asked for again', async (t) => {
  const me = await app(t);
  await newBelow(me, 'p1');
  await me.another();
  equal(me.owed[0].text, 'New');
  await me.held('p1', 'New');
  await me.answer(true);
  deepEqual([me.texts(), me.boxes()], [['Draft!', 'Another', 'New', 'Third', 'Last'], []]);
});

test('two refused texts in one block are both in their boxes while one of them is asked for', async (t) => {
  const me = await app(t);
  await me.refuse('p1', ' mine');
  await newBelow(me, 'p2');
  me.editor.apply({ op: 'remove-block', id: 'p2' }, 'Deleted');
  await me.settled();
  await me.answer(true);
  while (me.owed.length) await me.answer(false);
  await me.another();
  for (const yes of [false, true]) {
    deepEqual([me.owed.length, me.boxes()], [1, ['Another mine', 'New']]);
    await me.answer(yes);
  }
  deepEqual([me.texts(), me.boxes()], [['Draft!', 'Another', 'New', 'Last'], ['Another mine']]);
});

test('the block beside a refused text is deleted: the caret goes in to the text, at its end', async (t) => {
  const me = await app(t);
  await me.refuse('p2', ' too');
  me.editor.focusBlock('p3');
  await me.settled();
  while (me.owed.length) await me.answer(false);
  await me.key('Delete');
  deepEqual(me.asked(), [['p3', 'remove-block']]);
  await me.answer(true);
  deepEqual(me.asked(), [['p2', 'Third too']]);
  const box = me.boxOf('p2');
  deepEqual([doc.activeElement === box, box?.selectionStart, box?.selectionEnd], [true, 9, 9]);
  await me.held('p2', 'Third too');
});

test('letters for another text go in there while refused words are asked for', async (t) => {
  const me = await app(t);
  await me.refuse('p1', ' mine');
  await me.another();
  me.editor.focusBlock('p2');
  await me.settled();
  await me.key('Enter');
  // The text can't open yet, so they wait for it.
  for (const letter of 'bc') await me.key(letter);
  await me.held('p1', 'Another mine');
  await me.answer(true);
  for (let i = 0; i < 50 && !me.boxOf('p2'); i++) await later();
  deepEqual([me.boxes(), doc.activeElement === me.boxOf('p2')], [['Thirdbc'], true]);
  await me.key('Escape');
  await me.answer(true);
  deepEqual([me.texts(), me.boxes()], [['Draft!', 'Another mine', 'Thirdbc', 'Last'], []]);
});

test('Escape in the text while it is asked for: letters written since are kept, and asked for next', async (t) => {
  const me = await app(t);
  await me.refuse('p1', ' mine');
  await me.another();
  me.boxOf('p1')?.focus();
  await me.write('.');
  await me.key('Escape');
  await me.held('p1', 'Another mine.');
  await me.answer(true);
  deepEqual([me.texts()[1], me.asked()], ['Another mine', [['p1', 'Another mine.']]]);
  await me.answer(false);
  await me.held('p1', 'Another mine.');
});

test('a paragraph that was emptied, and refused, is not deleted because the page is drawn', async (t) => {
  const me = await app(t);
  await me.open('p1');
  doc.activeElement.select();
  await me.write('');
  await me.key('Enter');
  deepEqual(me.asked(), [['p1', 'remove-block']]);
  await me.answer(false);
  await me.another();
  deepEqual([me.asked(), me.texts()], [[], ['Draft!', 'Another', 'Third', 'Last']]);
});
