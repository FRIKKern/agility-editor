// An author clicks from one text to the next with the mouse. An agent's step waits already, or comes while the button
// is down. It goes in when the press is over: the pressed text opens, and the next letters are in it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document;
const TITLE = 'Lamp notes', ONE = 'The lamp stands here.', TWO = 'A drawer holds string.';
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const section = () => ({ type: 'section', id: 's1', blocks: [
  { id: 'h1', type: 'heading', level: 1, heading: TITLE }, { id: 'p1', type: 'paragraph', text: ONE },
  { id: 'p2', type: 'paragraph', text: TWO }],
layout: { mode: 'place', article: true, compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  relations: [], frames: { wide: { cols: 24, ref: true, places: { h1: { area: [1, 5, 3, 21] },
    p1: { area: [3, 5, 5, 21] }, p2: { area: [5, 5, 7, 21] } } } } } });

/** The page, a mouse, and an agent that the page hears of as from the server: also again, when it asks.
 * @param {import('node:test').TestContext} t @param {any[]} [panels] */
async function page(t, panels = []) {
  /** @type {any[]} */ const changes = [];
  /** @type {any} */ let live;
  Object.assign(view, { EventSource: class {
    /** @param {string} url */
    constructor(url) {
      live = this;
      this.open = true;
      const after = Number(new URL(url, 'https://example.org').searchParams.get('after'));
      setTimeout(() => { for (const each of changes) if (Number(each.rev) > after) this.tell(each); });
    }
    tell(/** @type {any} */ change) { if (this.open) this.onmessage?.({ data: JSON.stringify(change) }); }
    close() { this.open = false; }
  } });
  const { getComputedStyle } = view;
  t.after(() => {
    Reflect.deleteProperty(view, 'EventSource');
    view.getComputedStyle = getComputedStyle;
  });
  const me = await own(t, panels, /** @type {any} */ ({ section: section(), watch: true })), { editor } = me;
  const canvas = editor.querySelector('[data-slot=agility-canvas]'), hand = mouse(view, quiet);
  draw(view, canvas);
  const block = (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ each) => each.id === id);
  const node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id=${id}]`).firstElementChild;
  /** What is under the button. @type {any} */ let under;
  return { ...me, canvas, hand, block,
    async agent(/** @type {string} */ id, /** @type {any} */ set) {
      const prevRev = me.version();
      me.elsewhere((/** @type {any} */ stored) => {
        Object.assign(stored.section.blocks.find((/** @type {any} */ each) => each.id === id), set);
      });
      const change = { prevRev, rev: me.version(), actor: 'agent', start: false,
        patch: { op: 'patch-block', id, set } };
      changes.push(change);
      live.tell(change);
      await later();
    },
    async down(/** @type {string} */ id, more = { buttons: 1 }) {
      under = node(id);
      await hand.down(under, placeOf(canvas, id, 2), more);
      await later();
    },
    still: () => under.isConnected,
    async up(/** @type {string} */ id) {
      await hand.up(under.isConnected ? under : canvas, placeOf(canvas, id, 2));
      await later();
    },
    async letters(/** @type {string} */ all) { for (const each of all) { await me.key(each); await me.type(each); } },
    async stands() {
      if (me.box().localName === 'textarea') await me.key('Escape');
      await later();
      await me.settle();
      await later();
      await me.settle();
      assert.deepEqual(me.stored(), editor.section, 'all of it is stored');
      assert.ok(!me.unsaved(), 'and nobody is told of a fault');
    } };
}
/** @typedef {Awaited<ReturnType<typeof page>>} Me */

const OPENED = 'A xydrawer holds string.';

test('a step under a click goes in when it is over, and the letters are in the text', async (t) => {
  const me = await page(t);
  await me.down('p2');
  await me.agent('p1', { text: 'Theirs' });
  assert.equal(me.block('p1').text, ONE, 'nothing goes in under the press');
  assert.ok(me.still(), 'the pressed block stays under it');
  await me.up('p2');
  assert.equal(me.block('p1').text, 'Theirs');
  await me.letters('xy');
  assert.deepEqual(me.caret().slice(0, 2), ['p2', OPENED]);
  await me.stands();
  assert.equal(me.block('p2').text, OPENED);
});

test('a step for the pressed text itself: its new words open', async (t) => {
  const me = await page(t);
  await me.down('p2');
  await me.agent('p2', { text: 'A drawer is empty.' });
  await me.up('p2');
  await me.letters('xy');
  // Where the caret goes among other words isn't certain. The letters are in the text.
  const [id, words] = me.caret();
  assert.deepEqual([id, String(words).replace('xy', '')], ['p2', 'A drawer is empty.']);
  assert.match(String(words), /xy/);
  await me.stands();
});

for (const key of ['Shift', 'q']) {
  test(`a key before the button is up, ${key}: the pressed text opens, and takes the letters`, async (t) => {
    const me = await page(t);
    await me.open('p1');
    await me.type(' Mine.');
    await me.down('p2');
    await me.key(key);
    await later();
    assert.equal(me.block('p1').text, ONE, 'the press goes on');
    assert.ok(me.still());
    await me.up('p2');
    await me.letters('Xy');
    assert.deepEqual(me.caret().slice(0, 2), ['p2', 'A Xydrawer holds string.']);
    await me.stands();
    assert.deepEqual([me.block('p1').text, me.block('p2').text], [`${ONE} Mine.`, 'A Xydrawer holds string.']);
  });
}

test('a step that waits for an open text without new words goes in with the click that leaves it', async (t) => {
  const me = await page(t);
  await me.open('p1');
  await me.agent('h1', { heading: 'Theirs' });
  assert.equal(me.block('h1').heading, TITLE, 'it waits for the text');
  await me.down('p2');
  assert.equal(me.block('h1').heading, TITLE, 'and then for the press');
  assert.ok(me.still());
  await me.up('p2');
  assert.equal(me.block('h1').heading, 'Theirs');
  await me.letters('xy');
  assert.deepEqual(me.caret().slice(0, 2), ['p2', OPENED]);
  await me.stands();
});

test('with new words in the open text these go first, the author is told, and the letters are in the pressed text',
  async (t) => {
    const me = await page(t);
    await me.open('p1');
    await me.type(' Mine.');
    await me.agent('h1', { heading: 'Theirs' });
    await me.down('p2');
    await me.up('p2');
    assert.equal(me.block('p1').text, `${ONE} Mine.`);
    await me.letters('xy');
    assert.deepEqual(me.caret().slice(0, 2), ['p2', OPENED]);
    await me.settle();
    await later();
    assert.equal(me.block('p1').text, `${ONE} Mine.`);
    assert.equal(me.stored().blocks[0].heading, 'Theirs', 'the agent’s step is not written over');
    assert.ok(!doc.querySelector('[data-slot=agility-conflict]').hidden, 'Load and Copy are offered');
    assert.ok(me.warns(), 'leaving asks');
    assert.equal(me.caret()[1], OPENED, 'the text is still open');
  });

for (const early of [true, false]) {
  test(`a step ${early ? 'before' : 'in'} a drag goes in as the block is let go, and ends the drag`, async (t) => {
    const me = await page(t), place = placeOf(me.canvas, 'p2', 2);
    const carried = () => me.canvas.querySelectorAll('[data-held], [data-slot=agility-ghost]').length;
    const move = async (/** @type {number} */ y) => {
      me.hand.send(me.canvas, 'pointermove', { x: place.x, y }, { buttons: 1 });
      await later(40);
    };
    const step = () => me.agent('p1', { text: 'Theirs' });
    await me.down('p2');
    if (early) await step();
    await move(place.y - 60);
    await move(place.y - 190);
    assert.ok(carried() > 0, 'it is a drag');
    if (!early) await step();
    me.hand.send(me.canvas, 'pointerup', { x: place.x, y: place.y - 190 });
    await later(40);
    assert.equal(me.block('p1').text, 'Theirs');
    await me.stands();
  });
}

const RIGHT = { button: 2, buttons: 2 };
for (const [how, end, more] of /** @type {[string, (me: Me) => unknown, any?][]} */ ([
  ['the browser cancels it', (me) => me.hand.send(me.canvas, 'pointercancel', { x: 0, y: 0 })],
  ['a menu took the release, and the mouse moves on', (me) =>
    me.hand.send(me.canvas, 'pointermove', { x: 300, y: 300 })],
  ['a menu took the release, and a key is pressed', (me) => me.key('Shift'), RIGHT],
  ['the window is left', () => view.dispatchEvent(new view.Event('blur'))]])) {
  test(`a press that ends otherwise: ${how}. The step goes in all the same`, async (t) => {
    const me = await page(t);
    await me.down('p2', more);
    await me.agent('p1', { text: 'Theirs' });
    assert.equal(me.block('p1').text, ONE);
    end(me);
    await later();
    assert.equal(me.block('p1').text, 'Theirs');
    await me.stands();
  });
}

test('a page that takes the old one’s place under the press gets no step of the old one', async (t) => {
  const me = await page(t), other = section();
  Object.assign(other.blocks[0], { heading: 'Harbour notes' });
  await me.down('p2');
  await me.agent('p1', { text: 'Theirs' });
  me.editor.section = other;
  await quiet();
  await me.up('p2');
  assert.deepEqual([me.block('h1').heading, me.block('p1').text], ['Harbour notes', ONE]);
});

const FORM = '[aria-label="Edit paragraph"][role=group]';
const FIELDS = [{ id: 'binding', mount({ editor, details, setFields }) {
  return mountBindingPanel(editor, details, { onFields: setFields }).load;
} }];
/** The form is open on the first paragraph. @param {import('node:test').TestContext} t */
async function formOpen(t) {
  const me = await page(t, FIELDS);
  me.editor.focusBlock('p1');
  await quiet();
  doc.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
  await quiet();
  const box = me.canvas.querySelector(`${FORM} textarea`);
  assert.ok(doc.activeElement === box, 'the author is in the form');
  return { ...me, form: () => Boolean(me.canvas.querySelector(FORM)),
    said: () => JSON.stringify(me.block('p1')),
    async write(/** @type {string} */ words) {
      box.value = words;
      box.dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    } };
}

for (const when of ['before', 'under']) {
  test(`words in “Edit paragraph”, a step ${when} the click on another text: the words, the text and the letters`,
    async (t) => {
      const me = await formOpen(t), step = () => me.agent('h1', { heading: 'Theirs' });
      await me.write('Mine.');
      if (when === 'before') await step();
      await me.down('p2');
      if (when === 'under') await step();
      assert.deepEqual([me.form(), me.still(), me.block('h1').heading], [true, true, TITLE], 'all of it waits');
      await me.up('p2');
      assert.equal(me.form(), false);
      assert.match(me.said(), /"Mine\."/);
      await me.letters('xy');
      assert.deepEqual(me.caret().slice(0, 2), ['p2', OPENED]);
      await me.settle();
      await later();
      assert.match(me.said(), /"Mine\."/, 'the words stay when the answer comes');
      assert.equal(me.stored().blocks[0].heading, 'Theirs', 'the step is not written over');
      assert.ok(!doc.querySelector('[data-slot=agility-conflict]').hidden, 'Load and Copy are offered');
      assert.deepEqual([me.warns(), me.caret()[1]], [true, OPENED]);
    });
}

test('a form nothing is written in closes with the click, and the step that waited goes in', async (t) => {
  const me = await formOpen(t);
  await me.agent('h1', { heading: 'Theirs' });
  assert.equal(me.block('h1').heading, TITLE);
  await me.down('p2');
  await me.up('p2');
  assert.deepEqual([me.form(), me.block('h1').heading, me.block('p1').text], [false, 'Theirs', ONE]);
  await me.letters('xy');
  assert.deepEqual(me.caret().slice(0, 2), ['p2', OPENED]);
  await me.stands();
});

for (const own of [false, true]) {
  for (const early of [true, false]) {
    test(`${own ? 'the form’s own block' : 'another block'} is dragged, and a step for the form’s paragraph ${
      early ? 'waits' : 'comes'}: the words stay, and the author is told`, async (t) => {
      const me = await formOpen(t), id = own ? 'p1' : 'p2', place = placeOf(me.canvas, id, 2);
      const step = () => me.agent('p1', { text: 'Theirs' }), order = () => me.editor.section.blocks.map(
        (/** @type {any} */ block) => block.id).join();
      await me.write('Mine.');
      if (early) await step();
      await me.down(id);
      for (const by of [60, 190]) {
        me.hand.send(me.canvas, 'pointermove', { x: place.x, y: place.y - by }, { buttons: 1 });
        await later(40);
      }
      assert.ok(me.canvas.querySelector('[data-slot=agility-ghost]') || me.editor.querySelector('[data-held]'));
      if (!early) await step();
      assert.equal(me.block('p1').text, ONE, 'nothing goes in under the drag');
      me.hand.send(me.canvas, 'pointerup', { x: place.x, y: place.y - 190 });
      await later(40);
      assert.equal(order(), 'h1,p1,p2', 'the step ends the drag');
      assert.ok(!me.editor.querySelector('[data-held]'));
      if (own) {
        // The form is still the author's, and says so beside the words.
        assert.equal(me.block('p1').text, 'Theirs');
        const form = me.canvas.querySelector(FORM);
        assert.deepEqual([form.querySelector('textarea').value, form.style.visibility], ['Mine.', '']);
        assert.match(form.lastChild.textContent, /^The paragraph has changed/);
        doc.querySelector('ui-button[aria-label="Apply paragraph"] [data-slot=button]').click();
        await quiet();
        assert.match(me.said(), /"Mine\."/);
        await me.stands();
        return;
      }
      assert.equal(me.form(), false);
      assert.match(me.said(), /"Mine\."/);
      await me.settle();
      await later();
      assert.match(me.said(), /"Mine\."/);
      assert.equal(me.stored().blocks[1].text, 'Theirs', 'the step is not written over');
      assert.ok(!doc.querySelector('[data-slot=agility-conflict]').hidden, 'Load and Copy are offered');
      assert.ok(me.warns(), 'leaving asks');
    });
  }
}
