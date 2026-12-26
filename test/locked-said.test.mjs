// The host locks the page (`readOnly`) while the author writes on it, on Agility's own page and in an app: the bar says
// so at once, and that the words are still there, for as long as that is so. The text itself is left alone. Without a
// browser.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { own, quiet, view, WAYS } from '../test-support/held-saves.mjs';
import { KEPT, LOCKED, TOLD } from '../test-support/text-owner-words.mjs';

const SAID = 'This page can’t be edited now. The words are still here.', ONLY = 'This page can’t be edited now.';
const doc = view.document, FORM = '[aria-label="Edit paragraph"][role=group]';
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector },
  { id: 'binding', mount({ editor, details, setFields, onBusy }) {
    const binding = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy((busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
    return binding.load;
  } }];
const BLOCKS = [{ id: 'h1', type: 'heading', level: 1, heading: 'Lamp notes' },
  { id: 'p1', type: 'paragraph', text: 'The lamp stands here.' },
  { id: 'photo', type: 'figure', src: '/a.png', alt: 'A shape', caption: 'Dusk' },
  { id: 'q1', type: 'quote', text: 'Trim the wick.' },
  { id: 'li', type: 'list', ordered: false, items: ['Oil', 'Wick'] }];
const section = () => ({ type: 'section', id: 's1', blocks: structuredClone(BLOCKS), layout: { mode: 'place',
  article: true, compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
  frames: { wide: { cols: 24, ref: true,
    places: Object.fromEntries(BLOCKS.map(({ id }, i) => [id, { area: [i * 2 + 1, 5, i * 2 + 3, 21] }])) } } } });
/** Long enough for the bar to say it, and to read it out. */
const heard = () => new Promise((done) => { setTimeout(done, 190); });

/** What the check in Chrome finds that the page tells, by its own code. jsdom has no layout: here a part that is
 * hidden has no words, and one that its style gives no width has none. @returns {string[]} */
function told() {
  const { prototype } = view.HTMLElement;
  Object.defineProperties(prototype, {
    innerText: { configurable: true, /** @this {any} */ get() {
      return this.closest('[hidden]') ? '' : this.textContent;
    } },
    getBoundingClientRect: { configurable: true, /** @this {any} */ value() {
      return { width: parseFloat(this.style.width || '100') };
    } },
  });
  try { return new Function('document', `return ${TOLD}`)(doc); } finally {
    delete prototype.innerText;
    delete (/** @type {any} */ (prototype)).getBoundingClientRect;
  }
}

/** What the bar shows and reads out, and the lock. @param {any} t @param {any} me */
function watched(t, me) {
  const { editor } = me, before = structuredClone(editor.section), read = /** @type {any[]} */ ([]);
  const aloud = doc.querySelector('[data-slot=agility-said-aloud]');
  const watch = new view.MutationObserver((/** @type {any[]} */ list) => {
    for (const { addedNodes } of list) for (const node of addedNodes) read.push(node.textContent);
  });
  watch.observe(aloud, { childList: true });
  t.after(() => watch.disconnect());
  return { ...me,
    bar: () => [...doc.querySelectorAll('[data-slot=agility-said-line] > div')].filter((box) => !box.hidden)
      .map((box) => box.firstElementChild?.textContent),
    /** How often it was read out. */
    times: () => read.filter((words) => words === SAID || words === ONLY).length,
    async lock(on = true) { editor.readOnly = on; await heard(); },
    /** Nothing of what the author wrote has gone in the page or to the server. */
    untouched() { deepEqual([editor.section, me.stored(), me.waiting()], [before, before, 0]); },
  };
}
const PLACES = { 'Agility’s own page': (/** @type {any} */ t) => own(t, PANELS), 'an app': WAYS['an app'] };
const cases = (/** @type {string} */ name, /** @type {(me: any) => Promise<void>} */ run) => {
  for (const [way, mount] of Object.entries(PLACES)) {
    test(`${way}: ${name}`, async (t) => run(watched(t, await mount(t))));
  }
};

for (const [what, id, was] of [['a paragraph', 'p1', 'The lamp stands here.'], ['a heading', 'h1', 'Lamp notes'],
  ['a caption', 'photo', 'Dusk'], ['a quote', 'q1', 'Trim the wick.']]) {
  test(`${what}: the author is told at once, and the text is as it was`, async (t) => {
    const me = watched(t, await own(t, PANELS, /** @type {any} */ ({ section: section() })));
    await me.open(id);
    await me.type(' And more');
    const box = me.box(), words = `${was} And more`;
    equal(box.value, words);
    box.setSelectionRange(2, 7);
    await me.lock();
    deepEqual([me.bar(), me.times()], [[SAID], 1]);
    ok(me.box() === box && box.isConnected, 'the same box, with the author in it');
    deepEqual([me.caret(), box.readOnly, box.disabled], [[id, words, 2, 7], false, false],
      'the words can be marked and copied');
    ok(me.warns(), 'leaving asks');
    me.untouched();
    await me.lock(false);
    deepEqual([me.caret(), me.bar().includes(SAID)], [[id, words, 2, 7], false]);
    me.untouched();
  });
}

test('a list is written in the panel, which says it, and the bar doesn’t say it too', async (t) => {
  const me = watched(t, await own(t, PANELS, /** @type {any} */ ({ section: section() })));
  me.editor.focusBlock('li');
  await quiet();
  const panel = doc.querySelector('[data-slot=agility-block-inspector]');
  const field = [...panel.querySelectorAll('input, textarea')].find((each) => each.value === 'Oil');
  field.focus();
  field.value = 'Whale oil';
  field.dispatchEvent(new view.Event('input', { bubbles: true }));
  await quiet();
  await me.lock();
  ok(panel.textContent.includes(SAID));
  ok(!me.bar().includes(SAID));
  equal(field.value, 'Whale oil');
  me.untouched();
});

test('a new paragraph that isn’t in the page yet', async (t) => {
  const me = watched(t, await own(t, PANELS));
  await me.open('p1');
  await me.key('Enter');
  await me.type('New');
  await me.lock();
  deepEqual([me.bar(), me.box().value], [[SAID], 'New']);
  me.untouched();
});

test('“Edit paragraph”: told at once, also of words that are written after the lock', async (t) => {
  const me = watched(t, await own(t, PANELS));
  me.editor.focusBlock('p1');
  await quiet();
  doc.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
  await quiet();
  const box = doc.querySelector(`${FORM} textarea`);
  await me.lock();
  deepEqual([me.bar().includes(SAID), me.times()], [false, 0], 'nothing is written in it');
  await me.type('!');
  await heard();
  deepEqual([me.bar(), me.times()], [[SAID], 1]);
  ok(me.box() === box);
  me.untouched();
  await me.lock(false);
  ok(!me.bar().includes(SAID));
});

cases('it stands in the bar as a status, where the check in Chrome looks, and is read out once', async (me) => {
  await me.open('p1');
  await me.type(' And more');
  const before = told();
  await me.lock();
  deepEqual([me.bar(), me.times()], [[SAID], 1], 'the bar shows it');
  const said = told().filter((line) => !before.includes(line));
  deepEqual(said, [SAID], 'a status in sight has it');
  ok(LOCKED.test(said[0]) && KEPT.test(said[0]));
  await me.lock(false);
  ok(!told().includes(SAID));
});

cases('nothing written: nothing is said until the first letter', async (me) => {
  await me.open('p1');
  const hint = me.bar();
  await me.lock();
  deepEqual([me.bar(), me.times()], [hint, 0]);
  await me.type('!');
  deepEqual(me.bar(), [SAID], 'at once');
  await me.type('?');
  await heard();
  equal(me.times(), 1, 'one lock is read out once');
  await me.lock(false);
  deepEqual(me.bar(), hint, 'how the text ends is said again');
  me.untouched();
});

cases('typed back to what it was, it is over, and written again it isn’t read out again', async (me) => {
  await me.open('p1');
  const box = me.box(), was = box.value;
  const put = async (/** @type {string} */ value) => {
    box.value = value;
    box.dispatchEvent(new view.Event('input', { bubbles: true }));
    await heard();
  };
  await put('Other words');
  await me.lock();
  await put(was);
  ok(!me.bar().includes(SAID));
  await put('');
  ok(me.bar().includes(ONLY), 'no words are there, and that isn’t said');
  await put('Third');
  deepEqual([me.bar(), me.times()], [[SAID], 1]);
  me.untouched();
});

cases('locked twice, it is told twice', async (me) => {
  await me.open('p1');
  await me.type('!');
  for (const times of [1, 2]) {
    await me.lock();
    deepEqual([me.bar(), me.times()], [[SAID], times]);
    // Something else of the editor's is set meanwhile.
    me.editor.setAttribute('skin', times === 1 ? 'ember' : 'neutral');
    me.editor.readOnly = true;
    await heard();
    equal(me.times(), times);
    await me.lock(false);
    ok(!me.bar().includes(SAID));
  }
  me.untouched();
});

cases('a lock that is over again in a moment says nothing, and leaves nothing', async (me) => {
  await me.open('p1');
  await me.type('!');
  const was = me.bar();
  for (const ms of [0, 1, 30]) {
    me.editor.readOnly = true;
    if (ms) await new Promise((done) => { setTimeout(done, ms); });
    me.editor.readOnly = false;
    await quiet();
    deepEqual(me.bar(), was);
  }
  await heard();
  deepEqual([me.bar(), me.times()], [was, 0]);
  me.untouched();
});

cases('finished while it is locked, the text says it itself, and the bar doesn’t say it twice', async (me) => {
  await me.open('p1');
  await me.type('!');
  await me.lock();
  await me.key('Escape');
  await heard();
  const NOT_SAVED = '“Another paragraph” not saved: the page was locked. The words stay in the box. '
    + 'Press Esc in the text to retry.';
  deepEqual([me.bar(), me.times()], [[NOT_SAVED], 1]);
  me.untouched();
  // The lock lifts, the author writes on, and it comes back.
  await me.lock(false);
  await me.type('?');
  await me.lock();
  ok(me.bar().includes(SAID));
  equal(me.times(), 2);
  await me.lock(false);
  await me.key('Escape');
  await me.settle();
  deepEqual([me.words(), me.bar().includes(SAID)], [['Draft', 'Another paragraph!?'], false]);
});

cases('a text that closes takes it along, and a page that is locked with no text open says nothing', async (me) => {
  await me.lock();
  deepEqual([me.bar().includes(SAID), me.times()], [false, 0]);
  await me.lock(false);
  await me.open('p1');
  await me.type('!');
  await me.lock();
  deepEqual(me.bar(), [SAID]);
  me.box().value = 'Another paragraph';
  await me.key('Escape');
  await heard();
  equal(me.box().localName, 'div', 'it is closed');
  ok(!me.bar().includes(SAID));
  me.untouched();
});

test('beside an error, which it doesn’t cover', async (t) => {
  const me = watched(t, await own(t, PANELS));
  await me.open('h1');
  await me.type('!');
  await me.key('Escape');
  me.fail('500');
  await me.settle();
  const error = me.bar();
  ok(error.some((/** @type {string} */ words) => /not saved/i.test(words)), String(error));
  await me.open('p1');
  await me.type('!');
  await me.lock();
  ok(me.bar().includes(SAID) && error.every((/** @type {string} */ words) => me.bar().includes(words)), `${me.bar()}`);
});

test('while the page itself is fetched it isn’t locked by anybody', async (t) => {
  const me = watched(t, await own(t, PANELS));
  await me.open('p1');
  await me.type('!');
  me.editor.setAttribute('draft-saving', 'load');
  await heard();
  ok(!me.bar().includes(SAID));
  me.editor.removeAttribute('draft-saving');
});
