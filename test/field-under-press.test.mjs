// An author writes in a field of the panel, and presses a text. An agent's step waits already (it came while they were
// still in the field), or comes while the button is down. No words are dropped in silence: the step goes in, then the
// words, and the pressed text opens. Is the step for the very words the author wrote, the author is told, as when the
// field is left in any other way.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { draw, mouse, placeOf } from '../test-support/drawn-page.mjs';
import { own, quiet, view } from '../test-support/held-saves.mjs';

const doc = view.document, PANELS = [{ id: 'block-inspector', mount: mountBlockInspector }];
const TITLE = 'Lamp notes', MINE = `${TITLE} two`, ONE = 'The lamp stands here.', TWO = 'A drawer holds string.';
const later = (ms = 20) => new Promise((done) => { setTimeout(done, ms); });
const section = () => ({ type: 'section', id: 's1', blocks: [
  { id: 'h1', type: 'heading', level: 1, heading: TITLE }, { id: 'p1', type: 'paragraph', text: ONE },
  { id: 'p2', type: 'paragraph', text: TWO },
  { id: 'l1', type: 'list', ordered: true, start: 1, items: ['Oil', 'Wick'] }],
layout: { mode: 'place', article: true, compactOrder: 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  relations: [], frames: { wide: { cols: 24, ref: true, places: { h1: { area: [1, 5, 3, 21] },
    p1: { area: [3, 5, 5, 21] }, p2: { area: [5, 5, 7, 21] }, l1: { area: [7, 5, 9, 21] } } } } } });

/** The page with its panel, a mouse, and an agent that the page hears of as from the server: also again, when it asks.
 * @param {import('node:test').TestContext} t */
async function page(t) {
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
  const me = await own(t, PANELS, /** @type {any} */ ({ section: section(), watch: true })), { editor } = me;
  const canvas = editor.querySelector('[data-slot=agility-canvas]'), hand = mouse(view, quiet);
  draw(view, canvas);
  const block = (/** @type {string} */ id) => editor.section.blocks.find((/** @type {any} */ each) => each.id === id);
  const node = (/** @type {string} */ id) => canvas.querySelector(`[data-block-id=${id}]`).firstElementChild;
  const field = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ (
    [...doc.querySelectorAll(`[data-slot=agility-block-inspector] [name=${name}]`)]
      .find((input) => !input.closest('[hidden]')));
  /** What is under the button. @type {any} */ let under;
  return { ...me, canvas, hand, block, field,
    async write(/** @type {string} */ id, /** @type {string} */ name, /** @type {string} */ value) {
      editor.focusBlock(id);
      await quiet();
      field(name).focus();
      field(name).value = value;
      field(name).dispatchEvent(new view.Event('input', { bubbles: true }));
      await quiet();
    },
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

/** The step comes before the press, or under it. @type {[string, (me: Me, id: string, step: () => Promise<void>)
 *   => Promise<void>][]} */
const WHEN = [['waits already', async (me, id, step) => { await step(); await me.down(id); }],
  ['comes under the press', async (me, id, step) => { await me.down(id); await step(); }]];

for (const [when, press] of WHEN) {
  test(`a step for another block ${when}: both go in, and the pressed text takes letters`, async (t) => {
    const me = await page(t);
    await me.write('h1', 'heading', MINE);
    await press(me, 'p2', () => me.agent('p1', { text: 'Theirs' }));
    assert.deepEqual([me.block('h1').heading, me.block('p1').text], [TITLE, ONE], 'nothing goes in under the press');
    assert.ok(me.still(), 'the pressed block stays under it');
    await me.up('p2');
    assert.deepEqual([me.block('h1').heading, me.block('p1').text], [MINE, 'Theirs']);
    await me.letters('xy');
    assert.deepEqual(me.caret().slice(0, 2), ['p2', 'A xydrawer holds string.']);
    await me.stands();
    assert.equal(me.block('p2').text, 'A xydrawer holds string.');
  });

  test(`a step for another field of the same block ${when}: both stand`, async (t) => {
    const me = await page(t);
    await me.write('h1', 'heading', MINE);
    await press(me, 'p2', () => me.agent('h1', { anchor: 'lamps' }));
    await me.up('p2');
    assert.deepEqual([me.block('h1').heading, me.block('h1').anchor], [MINE, 'lamps']);
    await me.stands();
  });

  test(`a step for a list ${when}, and the list itself is pressed: its new words stand too`, async (t) => {
    const me = await page(t);
    await me.write('l1', 'list-item', 'Whale oil');
    await press(me, 'l1', () => me.agent('l1', { start: 4 }));
    await me.up('l1');
    assert.deepEqual([me.block('l1').items, me.block('l1').start], [['Whale oil', 'Wick'], 4]);
    assert.deepEqual([me.field('list-item').value, me.field('list-start').value], ['Whale oil', '4']);
    await me.stands();
  });

  test(`a step for the very same words ${when}: the author’s stay, and they are told`, async (t) => {
    const me = await page(t);
    await me.write('h1', 'heading', MINE);
    await press(me, 'p2', () => me.agent('h1', { heading: 'Theirs' }));
    await me.up('p2');
    assert.equal(me.block('h1').heading, MINE);
    await me.settle();
    await later();
    assert.equal(me.block('h1').heading, MINE);
    assert.equal(me.stored().blocks[0].heading, 'Theirs', 'the agent’s are not written over');
    assert.ok(!doc.querySelector('[data-slot=agility-conflict]').hidden, 'Load and Copy are offered');
    assert.ok(me.warns(), 'leaving asks');
  });

  test(`a step for another block ${when}, and the author drags: both go in`, async (t) => {
    const me = await page(t), place = placeOf(me.canvas, 'p2', 2);
    const ghosts = () => me.canvas.querySelectorAll('[data-slot=agility-ghost]').length;
    const move = async (/** @type {number} */ y) => {
      me.hand.send(me.canvas, 'pointermove', { x: place.x, y }, { buttons: 1 });
      await later(40);
    };
    await me.write('h1', 'heading', MINE);
    await new Promise(done => view.requestAnimationFrame(done));
    if (when === 'waits already') await me.agent('p1', { text: 'Theirs' });
    await me.down('p2');
    await move(place.y - 60);
    await move(place.y - 190);
    assert.ok(ghosts() > 0, 'it is a drag');
    if (when !== 'waits already') await me.agent('p1', { text: 'Theirs' });
    assert.equal(me.block('h1').heading, TITLE);
    assert.equal(me.canvas.querySelector('[data-block-id=h1] h1').textContent, MINE, 'still drawn during the drag');
    me.hand.send(me.canvas, 'pointerup', { x: place.x, y: place.y - 190 });
    await later(40);
    assert.equal(ghosts(), 0);
    assert.deepEqual([me.block('h1').heading, me.block('p1').text], [MINE, 'Theirs']);
    await me.stands();
  });

  for (const to of ['p2', 'h1']) test(`a step ${when}, and the page is replaced under a press on ${to === 'h1'
    ? 'the same' : 'another'} block: nothing of the old one touches it`, async (t) => {
    const me = await page(t), other = section();
    other.blocks[0] = { id: 'h1', type: 'heading', level: 1, heading: 'Harbour notes' };
    await me.write('h1', 'heading', MINE);
    await press(me, to, () => me.agent('p1', { text: 'Theirs' }));
    me.editor.section = other;
    await quiet();
    await me.up(to);
    assert.deepEqual([me.block('h1').heading, me.block('p1').text], ['Harbour notes', ONE]);
    if (me.box().localName === 'textarea') await me.key('Escape');
    await me.settle();
    assert.equal(me.block('h1').heading, 'Harbour notes');
    me.editor.focusBlock('h1');
    await quiet();
    assert.equal(me.field('heading').value, 'Harbour notes');
  });
}

const RIGHT = { button: 2, buttons: 2 };
for (const [how, end, more] of /** @type {[string, (me: Me) => unknown, any?][]} */ ([
  ['the browser cancels it', (me) => me.hand.send(me.canvas, 'pointercancel', { x: 0, y: 0 })],
  ['a menu took the release, and the mouse moves on', (me) =>
    me.hand.send(me.canvas, 'pointermove', { x: 300, y: 300 })],
  ['a menu took the release, and a key is pressed', (me) => me.key('Shift'), RIGHT]])) {
  test(`a press that ends otherwise: ${how}. The step and the words go in all the same`, async (t) => {
    const me = await page(t);
    await me.write('h1', 'heading', MINE);
    await me.down('p2', more);
    await me.agent('p1', { text: 'Theirs' });
    assert.equal(me.block('h1').heading, TITLE);
    end(me);
    await later();
    assert.deepEqual([me.block('h1').heading, me.block('p1').text], [MINE, 'Theirs']);
    await me.stands();
  });
}

test('Shift before the button is up: the words wait on, and the capital is in the pressed text', async (t) => {
  const me = await page(t);
  await me.write('h1', 'heading', MINE);
  await me.down('p2');
  await me.key('Shift');
  await later();
  assert.equal(me.block('h1').heading, TITLE);
  assert.ok(me.still());
  await me.up('p2');
  await me.letters('Xy');
  assert.deepEqual(me.caret().slice(0, 2), ['p2', 'A Xydrawer holds string.']);
  await me.stands();
  assert.equal(me.block('h1').heading, MINE);
});

test('a press whose end never comes: the words are in the fields till then, and leaving asks', async (t) => {
  const me = await page(t);
  await me.write('h1', 'heading', MINE);
  await me.down('p2');
  assert.deepEqual([me.editor.selected.join(), me.field('heading').value, me.block('h1').heading], ['p2', MINE, TITLE]);
  assert.ok(me.warns());
  // They write on in another text: what they press then ends the first press.
  await me.down('p1');
  await me.up('p1');
  assert.equal(me.block('h1').heading, MINE);
  await me.letters('xy');
  await me.stands();
  assert.ok(me.block('p1').text.includes('xy'));
});
