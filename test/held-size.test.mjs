// While an edge of a block is pulled the block has the size of the hand, and nothing is stored. Without a browser: what
// is set on the page, that all of it is gone afterwards, and that an app's answer is waited for.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage } from '../test-support/columns-page.mjs';
import { open, quiet, sleep, view } from '../test-support/held-article.mjs';

/** @param {ReturnType<typeof open>} page @param {string} id */
function handle(page, id) {
  const { hand, canvas, node, band } = page, y = band(id).top + 40, x = 600, block = node(id);
  const look = () => [node(id).style.width, node(id).style.position, canvas.style.gridTemplateRows !== ''];
  page.editor.select([id]);
  return { look, x, y,
    down: () => hand.down(block.querySelector('[data-resize=e]'), { x, y }),
    move: (/** @type {number} */ dx) => page.move(x + dx, y), up: (/** @type {number} */ dx) => page.letGo(x + dx, y),
    area: () => page.editor.section.layout.frames.wide.places[id].area.join() };
}
const NONE = ['', '', false];

test('a text and a picture have the size of the hand, and it is stored when they are let go', async (t) => {
  for (const id of ['b1', 'b2']) {
    const page = open(t, 5), me = handle(page, id), was = page.places();
    await me.down();
    deepEqual(me.look(), NONE);
    for (const [dx, width] of [[-60, '420px'], [-145, '335px'], [40, '520px']]) {
      await me.move(dx);
      deepEqual(me.look(), [width, 'relative', true]);
      equal(page.places(), was, 'nothing is stored');
    }
    await me.move(-150);
    await me.up(-150);
    deepEqual([me.look(), me.area()], [NONE, `${Number(id[1]) + 1},5,${Number(id[1]) + 2},16`]);
    page.editor.undo();
    equal(page.places(), was, 'one step');
    page.editor.remove();
  }
});

test('a picture’s corner changes its width only, and the blocks can still pass each other', async (t) => {
  const page = open(t, 5), { band, hand, node, editor, order } = page, { top, high } = band('b2');
  const corner = { x: 600, y: top + high };
  editor.select(['b2']);
  await hand.down(node('b2').querySelector('[data-resize=se]'), corner);
  await page.move(corner.x - 90, corner.y + 250);
  await page.letGo(corner.x - 90, corner.y + 250);
  equal(editor.section.layout.frames.wide.places.b2.area.join(), '3,5,4,18', 'as many rows as before');
  editor.select(['b1']);
  const from = band('b1').top + 40;
  await page.take('b1', 300, from);
  await page.move(300, from + 45);
  await page.letGo(300, from + 45);
  equal(order(), 'b0,b2,b1,b3,b4');
});

test('the hand says no from the first frame a size may not be stored, and is itself again when it may', async (t) => {
  // With Alt a block grows the other way too: over the one beside it, or over the one above.
  for (const [what, page, frame, id, dir, no, yes] of /** @type {const} */ ([
    ['the edge', columnsPage(2), 'wide', 'c1p', 'e', [60, 0], [0, 0]],
    ['the corner', columnsPage(2), 'wide', 'c1p', 'se', [60, 0], [4, 0]],
    ['a text’s corner', undefined, 'wide', 'b3', 'se', [0, 130], [0, 5]],
    ['the lower edge on the phone page', undefined, 'compact', 'b3', 's', [0, 130], [0, 5]]])) {
    const me = open(t, 6, { ...page && { page }, frame }), { canvas, editor, node, band, hand } = me;
    const { top } = band(id), was = JSON.stringify(editor.section), x = 600, y = top + 40;
    const move = (/** @type {readonly number[]} */ [dx, dy]) => me.move(x + dx, y + dy, { altKey: true });
    editor.select([id]);
    await hand.down(node(id).querySelector(`[data-resize=${dir}]`), { x, y });
    const said = [];
    for (const by of [no, yes, no]) {
      await move(by);
      said.push(canvas.style.cursor);
    }
    deepEqual(said, ['not-allowed', '', 'not-allowed'], what);
    await me.letGo(x + no[0], y + no[1], { altKey: true });
    equal(JSON.stringify(editor.section), was, `${what}: nothing is stored`);
    equal(canvas.style.cursor, '', `${what}: and the hand is itself again`);
    editor.remove();
  }
});

test('Escape, another button and a page that is drawn anew give the old size back, and store nothing', async (t) => {
  /** @type {Record<string, (page: ReturnType<typeof open>, me: ReturnType<typeof handle>) => unknown>} */
  const ways = {
    Escape: ({ node }) => node('b2').dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true,
      cancelable: true })),
    button: (page, { x, y }) => page.move(x - 100, y, { buttons: 3 }),
    drawn: ({ editor }) => { editor.values = { a: 1 }; },
    locked: ({ editor }) => { editor.readOnly = true; },
  };
  for (const [how, end] of Object.entries(ways)) {
    const page = open(t, 5), me = handle(page, 'b2'), was = page.places();
    await me.down();
    await me.move(-100);
    equal(me.look()[0], '380px', how);
    await end(page, me);
    await sleep(60);
    deepEqual([me.look(), page.places()], [NONE, was], how);
    await me.up(-100);
    deepEqual([me.look(), page.places()], [NONE, was], `${how}, and let go`);
    page.editor.remove();
  }
});

test('a key that changes the size in the middle of a pull is drawn, and then stored', async (t) => {
  const page = open(t, 5), me = handle(page, 'b2');
  const key = (/** @type {string} */ type, /** @type {object} */ how) => page.node('b2').dispatchEvent(
    new view.KeyboardEvent(type, { bubbles: true, cancelable: true, ...how }));
  const drawn = () => { const { style, dataset } = page.node('b2'); return [dataset.area, style.gridColumn, me.look()]; };
  await me.down();
  await me.move(-100);
  key('keydown', { key: 'ArrowLeft', altKey: true, shiftKey: true });
  await sleep(60);
  deepEqual(drawn(), ['3,5,4,20', '5 / 20', NONE], 'shown while the keys are down');
  key('keyup', { key: 'Alt' });
  await sleep(60);
  deepEqual([me.area(), drawn()], ['3,5,4,20', ['3,5,4,20', '5 / 20', NONE]], 'and stored');
  page.editor.remove();
});

test('while an app decides the block keeps the size it was let go with, and a no gives the old one back', async (t) => {
  for (const yes of [true, false]) {
    /** @type {() => void} */ let answer = () => {};
    const page = open(t, 5, { accept: () => new Promise((done, no) => {
      answer = () => { if (yes) done({ rev: '2', field_revs: {} }); else no(new Error('No room')); };
    }) }), me = handle(page, 'b2'), was = me.area();
    await me.down();
    await me.move(-150);
    await me.up(-150);
    deepEqual([me.look(), me.area()], [['330px', 'relative', true], was], 'it waits');
    answer();
    await quiet();
    await sleep(60);
    deepEqual([me.look(), me.area()], [NONE, yes ? '3,5,4,16' : was], `${yes}`);
    page.editor.remove();
  }
});

test('the room under a page that got shorter closes from where its end was seen, less what it has scrolled', async (t) => {
  // Of the 60 px the page gets shorter by: at the foot of the page it scrolls up by all or some of them, by itself.
  for (const [scrolled, room] of /** @type {const} */ ([[0, ['60px']], [40, ['20px']], [60, []]])) {
    /** @type {() => void} */ let answer = () => {};
    const high = [80, 80, 80, 80, 80], page = open(t, 5, { high, accept: () => new Promise((done) => {
      answer = () => done({ rev: '2', field_revs: {} });
    }) }), me = handle(page, 'b2');
    /** @type {string[]} */ const rooms = [];
    page.canvas.animate = (/** @type {any[]} */ [from]) => { rooms.push(from.marginBottom); };
    await me.down();
    await me.move(-150);
    await me.up(-150);
    high[2] = 20;
    await page.scroll(-scrolled);
    answer();
    await quiet();
    await sleep(60);
    deepEqual([me.area(), rooms], ['3,5,4,16', room], `scrolled ${scrolled} px`);
    page.editor.remove();
  }
});
