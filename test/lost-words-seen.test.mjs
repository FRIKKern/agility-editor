// The bar says which of the author's words are lost (src/chrome/fields-said.js). It is read here as an eye does: only
// what isn't hidden. Until the author has had time to read it, no click, choice, hint or save takes it away or stands
// over it, and two such sentences stand together. What the author must know at once stands beside it. After that it is an
// answer like the others, and what waited comes forward. The sentence is true also after Undo and Redo, and never cut.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { sayIn } from '../src/chrome/said-place.js';
import { afterPress } from '../src/canvas/open-form.js';
import { sayKey, sayLost } from '../src/element/key-note.js';
import { TOLD } from '../src/element/others-words.js';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { initialPage } from '../test-support/field-flow-service.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const BINDING = { id: 'binding', mount(/** @type {any} */ { editor, details, setFields, onBusy }) {
  const binding = mountBindingPanel(editor, details, { onFields: setFields });
  onBusy((/** @type {boolean} */ busy) => busy ? binding.sync() : binding.setFields(editor.fields ?? []));
  return binding.load;
} };
const PANELS = [{ id: 'block-inspector', mount: mountBlockInspector }, BINDING];
const HINT = /^Esc or Ctrl\+Enter saves/, CONFLICT = /This page changed somewhere else/;
const FORMATTED = portableParagraph([{ text: 'Other, ' }, { text: 'formatted', italic: true }]);
const LOST = '“Third” changed, so words you hadn’t applied there are gone: In the panel';

/** The page with a real press on it. @param {import('node:test').TestContext} t
 * @param {Parameters<typeof own>[2]} [start] */
async function page(t, start) {
  const me = await own(t, PANELS, start), { editor } = me, { getComputedStyle } = view;
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  t.after(() => { view.getComputedStyle = getComputedStyle; });
  for (const [afterId, id, text] of [['p1', 'p2', 'Third'], ['p2', 'p3', 'Fourth']]) {
    assert.ok(editor.apply({ op: 'insert-after', afterId, block: { type: 'paragraph', id, text } }, 'Added'));
    await quiet();
  }
  await me.settle();
  draw(view, canvas);
  const hand = mouse(view, quiet);
  /** The third block is formatted as the next press ends, by a step of this page. */ let formats = false;
  const it = { ...me, canvas,
    /** The parts of the bar that can be seen, in the order they stand. @returns {string[]} */
    seen: () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
      .filter((each) => !each.closest('[hidden]')).map((each) => each.textContent.trim()).filter(Boolean),
    field: () => doc.querySelector('[data-slot=agility-block-inspector] textarea[name=text]'),
    block: (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ at) => at.id === id),
    async write(/** @type {any} */ box, /** @type {string} */ value) {
      box.focus();
      box.value = value;
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    },
    async choose(/** @type {string} */ id) { editor.focusBlock(id); await quiet(); },
    async button(/** @type {string} */ label) {
      doc.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
      await quiet();
    },
    /** One click, on the text of a block or beside them all. @param {string} [id] */
    async click(id) {
      const node = id ? canvas.querySelector(`[data-block-id=${id}]`).firstElementChild : canvas;
      const at = id ? placeOf(canvas, id, 2) : { x: 1, y: 1 };
      await hand.down(node, at, { buttons: 1 });
      if (formats) afterPress(canvas, () => editor.apply({ op: 'paragraph-content', id: 'p2',
        set: { content: FORMATTED } }, 'Formatted'), 'text');
      formats = false;
      await later();
      await hand.up(node.isConnected ? node : canvas, at);
      await later(60);
    },
    /** Words in the panel's field, for a paragraph that is formatted before they are in the page: the field can't take
     * it then. */
    async loses() {
      editor.select(['p2']);
      await quiet();
      await it.write(it.field(), 'In the panel');
      formats = true;
    },
    open: () => doc.activeElement?.closest('[data-slot=agility-text]') && doc.activeElement.closest('[data-block-id]')
      .dataset.blockId };
  return it;
}
/** The author has had time to read. @param {import('node:test').TestContext} t */
const reads = (t, ms = 9000) => t.mock.timers.enable({ apis: ['Date'], now: Date.now() + ms });

for (const conflict of [false, true]) {
  const beside = conflict ? ', beside “This page changed somewhere else”' : '';
  const both = async (/** @type {Awaited<ReturnType<typeof page>>} */ me) => {
    await me.loses();
    if (conflict) me.elsewhere((/** @type {any} */ { section }) => { section.blocks[0].heading = 'By another'; });
  };
  const all = (/** @type {string[]} */ seen) => {
    assert.ok(seen.includes(LOST), seen.join(' | '));
    assert.equal(seen.some((each) => CONFLICT.test(each)), conflict, seen.join(' | '));
    assert.ok(!seen.some((each) => HINT.test(each)), 'the hint waits');
  };

  test(`a click opens another text, then a third: the lost words are seen${beside}`, async (t) => {
    const me = await page(t);
    await both(me);
    await me.click('p3');
    assert.equal(me.open(), 'p3');
    if (!conflict) all(me.seen());
    await me.settle();
    await later();
    all(me.seen());
    /** @type {string[]} */ const heard = [], aloud = me.editor.querySelector('[data-slot=agility-said-aloud]');
    const ear = new view.MutationObserver(() => heard.push(aloud.textContent));
    ear.observe(aloud, { childList: true });
    await me.click('h1');
    assert.equal(me.open(), 'h1');
    all(me.seen());
    await later(80);
    ear.disconnect();
    assert.ok(!heard.some((each) => each.includes(LOST)), 'and it isn’t read out again');
    await me.settle();
    all(me.seen());
    await me.type('x');
    await me.key('Escape');
    await me.settle();
    await later();
    all(me.seen());
  });

  test(`a press beside the text: the lost words are seen${beside}`, async (t) => {
    const me = await page(t);
    await both(me);
    await me.click();
    await me.settle();
    await later();
    assert.ok(!me.open());
    all(me.seen());
    await me.click('p3');
    all(me.seen());
  });
}

test('a click opens another text, then Undo: the words are in the field again, and the bar doesn’t say they are gone',
  async (t) => {
    for (const how of ['the button', 'the key']) {
      const me = await page(t);
      await me.loses();
      await me.click('p3');
      assert.equal(me.open(), 'p3');
      assert.match(JSON.stringify(me.block('p2')), /formatted/);
      if (how === 'the key') await me.key('z', { metaKey: true }); else me.undo();
      await quiet();
      await later();
      assert.equal(me.block('p2').text, 'Third', how);
      assert.ok(!me.seen().some((each) => /gone/.test(each)), me.seen().join(' | '));
      await me.choose('p2');
      assert.equal(me.field().value, 'In the panel', how);
      await me.settle();
    }
  });

test('once it is read, the next choice ends it, and a newer answer covers it', async (t) => {
  const me = await page(t);
  await me.loses();
  await me.click('p3');
  await me.settle();
  assert.deepEqual(me.seen(), [LOST]);
  reads(t);
  sayKey(me.canvas, 'Moved.');
  assert.deepEqual(me.seen(), ['Moved.']);
  sayKey(me.canvas, '');
  assert.deepEqual(me.seen(), [LOST], 'it comes back');
  await me.click('h1');
  await later();
  assert.equal(me.seen().length, 1);
  assert.match(me.seen()[0], /^Enter saves|^Esc/);
  await me.key('Escape');
  await later(60);
  assert.ok(!me.seen().includes(LOST), 'it is over');
});

test('while the author looks at another window it isn’t read', async (t) => {
  const me = await page(t);
  let state = 'hidden';
  Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => state });
  t.after(() => { Reflect.deleteProperty(doc, 'visibilityState'); });
  const turn = (/** @type {string} */ to) => { state = to; doc.dispatchEvent(new view.Event('visibilitychange')); };
  await me.loses();
  await me.click();
  reads(t);
  await me.click('p3');
  assert.deepEqual(me.seen(), [LOST]);
  turn('visible');
  await me.click('h1');
  assert.deepEqual(me.seen(), [LOST], 'back again, they have just come to it');
  t.mock.timers.tick(9000);
  await me.click('p3');
  assert.ok(!me.seen().includes(LOST));
});

test('two in a row stand together: words of a deleted paragraph’s form, and numbers under Layout', async (t) => {
  const me = await page(t);
  me.editor.select(['p2']);
  await quiet();
  await me.button('Edit paragraph');
  await me.write(doc.querySelector('[aria-label="Edit paragraph"][role=group] textarea'), 'In the form');
  me.editor.apply({ op: 'remove-block', id: 'p2' }, 'Deleted');
  await quiet();
  const first = 'The paragraph was deleted, so words you hadn’t applied there are gone: In the form.';
  assert.deepEqual(me.seen(), [first]);
  await me.choose('p3');
  await me.button('Layout');
  await me.write([...doc.querySelectorAll('[data-slot=agility-block-inspector] [name=row]')][0], '0');
  await me.click('h1');
  assert.equal(me.open(), 'h1');
  assert.equal(me.seen().length, 1);
  assert.ok(me.seen()[0].startsWith(`${first} Not applied on “Fourth”: Row 0.`), me.seen()[0]);
  await me.choose('p1');
  assert.ok(me.seen()[0].startsWith(`${first} Not applied on “Fourth”: Row 0.`), me.seen()[0]);
  await me.settle();
});

test('letters that were typed for a text that never opened are named, and the next hint waits', async (t) => {
  const me = await page(t);
  sayLost(me.canvas, 'Not written: “xy”. The text it was for is gone.', { short: 'Not written: “xy”.' });
  await quiet();
  await me.click('p3');
  assert.equal(me.open(), 'p3');
  assert.deepEqual(me.seen(), ['Not written: “xy”. The text it was for is gone.']);
});

/** Words in "Edit paragraph" of the third block.
 * @param {Awaited<ReturnType<typeof page>>} me @param {string} words */
async function inForm(me, words) {
  me.editor.select(['p2']);
  await quiet();
  await me.button('Edit paragraph');
  await me.write(doc.querySelector('[aria-label="Edit paragraph"][role=group] textarea'), words);
}
/** Numbers under Layout that can't go in, and another block chosen. @param {Awaited<ReturnType<typeof page>>} me */
async function badRow(me) {
  await me.choose('p2');
  await me.button('Layout');
  await me.write(doc.querySelector('[data-slot=agility-block-inspector] [name=row]'), '0');
}
const ROW = 'Not applied on “Third”: Row 0. Enter a whole row number of 1 or more.';

test('a deleted paragraph’s form: the sentence stands until Undo opens the form again with its words', async (t) => {
  const me = await page(t);
  await inForm(me, 'In the form');
  me.editor.apply({ op: 'remove-block', id: 'p2' }, 'Deleted');
  await quiet();
  const said = 'The paragraph was deleted, so words you hadn’t applied there are gone: In the form.';
  assert.deepEqual([!!me.block('p2'), me.seen()], [false, [said]]);
  me.undo();
  await later();
  assert.ok(me.block('p2'));
  assert.ok(!me.seen().join().includes('gone'), me.seen().join());
  assert.equal(doc.querySelector('[aria-label="Edit paragraph"][role=group] textarea')?.value, 'In the form');
  await me.settle();
});

test('the form’s paragraph is made a heading: the sentence says that it was changed, and is true after Undo', async (t) => {
  const me = await page(t);
  await inForm(me, 'In the form');
  assert.ok(me.editor.apply([{ op: 'remove-block', id: 'p2' }, { op: 'insert-after', afterId: 'p1',
    block: { type: 'heading', id: 'p2', level: 2, heading: 'Third' } }], 'Changed'));
  await quiet();
  const said = 'The paragraph was changed, so words you hadn’t applied there are gone: In the form.';
  assert.deepEqual([me.block('p2').type, me.seen()], ['heading', [said]]);
  me.undo();
  await later();
  assert.deepEqual([me.block('p2').type, me.seen()], ['paragraph', [said]]);
  await me.settle();
});

test('numbers under Layout, their block deleted, then Undo: the sentence is true with the block there', async (t) => {
  const me = await page(t);
  await badRow(me);
  await me.button('Delete block');
  await later();
  const said = '“Third” was deleted, so numbers you hadn’t applied are gone: Row 0.';
  assert.deepEqual([!!me.block('p2'), me.seen()], [false, [said]]);
  me.undo();
  await later();
  assert.deepEqual([!!me.block('p2'), me.seen()], [true, [said]]);
  await me.settle();
});

test('with no room at all, every one of the form’s words is still drawn', async (t) => {
  const proto = view.HTMLElement.prototype, was = Object.getOwnPropertyDescriptor(proto, 'offsetHeight');
  t.after(() => { Object.defineProperty(proto, 'offsetHeight', /** @type {PropertyDescriptor} */ (was)); });
  const words = 'It was bought in Bergen by my grandmother, and “it has stood in this window ever since”, she said';
  const me = await page(t);
  await inForm(me, words);
  Object.defineProperty(proto, 'offsetHeight', { configurable: true, get: () => 20 });
  me.editor.apply({ op: 'remove-block', id: 'p2' }, 'Deleted');
  await quiet();
  const [line] = [...me.editor.querySelectorAll('[data-words]')].filter((each) => each.textContent);
  const drawn = line.dataset.said ?? line.textContent;
  assert.ok(drawn.includes(words.replace(/[“”]/g, '"')), drawn);
  assert.match(drawn, /^The paragraph was deleted\. Gone: /);
  Object.defineProperty(proto, 'offsetHeight', /** @type {PropertyDescriptor} */ (was));
  await me.settle();
});

test('what the author must know at once stands beside lost words: letters not written, a Reset that failed, others’ words',
  async (t) => {
    // Enter in a heading closes it, and opens no text below it in a page that isn't an article.
    const [section] = initialPage().sections;
    section.blocks[1] = { id: 'p1', type: 'heading', level: 2, heading: 'A heading' };
    const me = await page(t, /** @type {any} */ ({ section })), status = doc.querySelector('#reset-status');
    await badRow(me);
    await me.choose('p1');
    assert.deepEqual(me.seen(), [ROW]);
    await me.key('Enter');
    await me.type('!');
    await me.key('Enter');
    await me.key('o');
    const letter = '“o” was not written: no text is open. Choose a text and press Enter to write.';
    assert.deepEqual(me.seen().sort(), [ROW, letter].sort());
    const failed = 'Could not reset the page. The page is unchanged. The disk is full.';
    sayIn(status, failed, { short: 'Could not reset the page.' });
    assert.deepEqual(me.seen().map((each) => each.replace(/\s*Undo reset$/, '')).sort(), [ROW, letter, failed].sort());
    sayIn(status, '');
    sayKey(me.canvas, ...TOLD.taken);
    assert.deepEqual(me.seen().sort(), [ROW, TOLD.taken[0]].sort());
    await me.settle();
  });

test('what waited comes forward when the lost words have had their time, also if the author does nothing', async (t) => {
  const me = await page(t), wait = setTimeout;
  const real = (/** @type {number} */ ms) => new Promise((done) => { wait(done, ms); });
  await me.settle();
  await badRow(me);
  // Later than the clock another test gave the window the author came back to.
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() + 60000 });
  await me.choose('p1');
  sayKey(me.canvas, 'Moved.');
  await real(20);
  assert.deepEqual(me.seen(), [ROW]);
  t.mock.timers.tick(7900);
  await real(20);
  assert.deepEqual(me.seen(), [ROW]);
  t.mock.timers.tick(200);
  await real(20);
  assert.deepEqual(me.seen(), ['Moved.']);
  sayKey(me.canvas, '');
  assert.deepEqual(me.seen(), [ROW], 'and the lost words come back after it');
  t.mock.timers.reset();
  await me.settle();
});
