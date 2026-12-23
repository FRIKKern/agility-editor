// In an article Shift+Up and Shift+Down choose blocks, and a drag takes every chosen block to one place.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { dispatchFrom, mount } from './embed-harness.mjs';

function open(frame = 'wide', page = startPage()) {
  const { el, doc, details } = mount({ frame }, page);
  const block = id => /** @type {HTMLElement} */ (el.querySelector(`[data-block-id="${id}"]`));
  const press = (key, props = {}) =>
    dispatchFrom(doc.activeElement, 'keydown', { key, shiftKey: true, ...props }).defaultPrevented;
  const words = slot => el.querySelector(`[data-slot="${slot}"]`)?.textContent;
  return { el, doc, details, block, press, page, note: () => words('agility-key-note'),
    count: () => words('agility-count') };
}

for (const frame of ['wide', 'compact']) {
  test(frame + ': Shift+Down chooses the next block, says how many, and changes no size', () => {
    const { el, doc, details, block, press, page, note, count } = open(frame);
    el.focusBlock('h1');
    assert.ok(press('ArrowDown'));
    assert.deepEqual(el.section, page, 'nothing is resized');
    assert.deepEqual(el.selected, ['h1', 'p1']);
    assert.equal(doc.activeElement, block('p1'), 'focus goes along, so the page follows');
    assert.equal(note(), '2 blocks selected. Alt+Up or Alt+Down moves them together.');
    assert.equal(count(), '', 'a screen reader hears the number once');
    press('ArrowDown');
    press('ArrowDown');
    assert.deepEqual(el.selected, ['h1', 'p1', 'img', 'a1']);
    press('ArrowDown');
    assert.equal(note(), 'The last block is already selected.');
    assert.deepEqual(el.selected.length, 4);
    press('ArrowUp');
    press('ArrowUp');
    assert.deepEqual(el.selected, ['h1', 'p1'], 'the opposite key takes the last one back');
    assert.equal(note(), '2 blocks selected. Alt+Up or Alt+Down moves them together.');
    press('ArrowUp');
    assert.deepEqual(el.selected, ['h1']);
    assert.equal(note(), '1 block selected.');
    press('ArrowUp');
    assert.equal(note(), 'The first block is already selected.');
    assert.deepEqual(details('ops'), []);
    assert.deepEqual(details('error'), []);
  });
}

test('choosing upwards starts from the same block, and crosses it', () => {
  const { el, press } = open();
  el.focusBlock('p1');
  press('ArrowUp');
  assert.deepEqual(el.selected, ['h1', 'p1']);
  press('ArrowDown');
  assert.deepEqual(el.selected, ['p1']);
  press('ArrowDown');
  assert.deepEqual(el.selected, ['p1', 'img']);
});

test('blocks chosen apart keep the gap when the key adds one more', () => {
  const { el, press, block } = open();
  el.select(['h1', 'img']);
  block('img').focus();
  press('ArrowDown');
  assert.deepEqual(el.selected, ['h1', 'img', 'a1']);
});

test('chosen with the keys, the part moves with Alt and can go on being chosen', () => {
  const { el, press, page, note } = open();
  el.focusBlock('h1');
  press('ArrowDown');
  assert.ok(press('ArrowDown', { shiftKey: false, altKey: true }));
  dispatchFrom(el, 'keyup', { key: 'Alt' });
  assert.deepEqual(el.section.blocks.map(b => b.id), ['img', 'h1', 'p1', 'a1']);
  assert.match(note(), /^Moved Heading .+ and 1 more block\. Blocks 2 and 3 of 4\. The phone page follows\.$/);
  assert.deepEqual(el.selected, ['h1', 'p1']);
  press('ArrowDown');
  assert.deepEqual(el.selected, ['h1', 'p1', 'a1']);
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});

test('a free grid keeps Shift+Down for the size, and so does Alt+Shift in an article', () => {
  const page = startPage();
  delete page.layout.article;
  const free = open('compact', page);
  free.el.focusBlock('h1');
  assert.ok(free.press('ArrowDown'));
  assert.deepEqual(free.el.section.layout.frames.compact.places.h1.area, [1, 1, 4, 9]);
  assert.deepEqual(free.el.selected, ['h1']);
  const article = open('compact');
  article.el.focusBlock('h1');
  assert.ok(article.press('ArrowDown', { altKey: true }));
  dispatchFrom(article.el, 'keyup', { key: 'Alt' });
  assert.deepEqual(article.el.section.layout.frames.compact.places.h1.area, [1, 1, 4, 9]);
  assert.deepEqual(article.el.selected, ['h1']);
});

test('in an article Alt+Shift never lays a block over other words', () => {
  const { el, press, page, note, details } = open();
  el.focusBlock('p1');
  assert.ok(press('ArrowDown', { altKey: true }));
  assert.match(note(), /^Paragraph .+ can't grow here\. It would cover another block\.$/);
  el.select(['h1', 'p1']);
  for (const key of ['ArrowDown', 'ArrowDown']) assert.ok(press(key, { altKey: true }));
  assert.equal(note(), 'Alt+Up or Alt+Down moves the selected blocks together.');
  dispatchFrom(el, 'keyup', { key: 'Alt' });
  assert.deepEqual(el.section, page);
  assert.deepEqual(details('ops'), []);
  // The last block has nothing below it to cover.
  el.focusBlock('a1');
  press('ArrowDown', { altKey: true });
  dispatchFrom(el, 'keyup', { key: 'Alt' });
  assert.deepEqual(el.section.layout.frames.wide.places.a1.area, [9, 5, 11, 21]);
});

test('at a limit Alt+Shift says why nothing changes', () => {
  for (const [frame, ids, key, words] of /** @type {const} */ ([
    ['wide', ['a1'], 'ArrowUp', /is already 1 row tall\.$/],
    ['compact', ['p1'], 'ArrowRight', /is already as wide as it can go\.$/],
    ['wide', ['h1', 'p1'], 'ArrowUp', /^The selected blocks are already in row 1\.$/],
    ['compact', ['h1', 'p1', 'img', 'a1'], 'ArrowLeft', /^The selected blocks are already at the left edge\.$/],
  ])) {
    const { el, block, press, page, note } = open(frame);
    el.select([...ids]);
    block(ids[0]).focus();
    assert.ok(press(key, { altKey: true }));
    dispatchFrom(el, 'keyup', { key: 'Alt' });
    assert.match(note(), words);
    assert.deepEqual(el.section, page);
  }
});

test('a phone layout arranged by hand keeps Shift+Down for the size, while the wide article chooses', () => {
  const page = startPage(), { img, a1 } = page.layout.frames.compact.places;
  page.layout.compactOrder = 'separate';
  [a1.area, img.area] = [[6, 1, 8, 9], [8, 1, 14, 9]];
  const phone = open('compact', page);
  phone.el.focusBlock('img');
  assert.ok(phone.press('ArrowDown'));
  assert.deepEqual(phone.el.selected, ['img']);
  assert.deepEqual(phone.el.section.layout.frames.compact.places.img.area, [8, 1, 15, 9]);
  const wide = open('wide', page);
  wide.el.focusBlock('img');
  wide.press('ArrowDown');
  assert.deepEqual(wide.el.selected, ['img', 'a1']);
});

test('Escape goes back to the block with focus, and says which', () => {
  const { el, doc, block, press, note, count, details } = open();
  const escape = () => press('Escape', { shiftKey: false });
  el.select(['h1', 'p1', 'img', 'a1']);
  block('p1').focus();
  assert.ok(escape());
  assert.deepEqual(el.selected, ['p1']);
  assert.equal(doc.activeElement, block('p1'));
  assert.match(note(), /^Only Paragraph .+ is selected now\.$/);
  assert.equal(count(), '');
  assert.equal(escape(), false, 'with one block Escape is left to the page');
  press('ArrowDown');
  assert.deepEqual(el.selected, ['p1', 'img'], 'choosing starts again from there');
  assert.deepEqual(details('ops'), []);
});

test('Escape first ends a sideways move that is still held, and only then the selection', () => {
  const { el, block, press } = open();
  el.select(['h1', 'p1']);
  block('h1').focus();
  press('ArrowRight', { shiftKey: false, altKey: true });
  press('Escape', { shiftKey: false });
  assert.deepEqual(el.selected, ['h1', 'p1']);
  press('Escape', { shiftKey: false });
  assert.deepEqual(el.selected, ['h1']);
});

test('with every block chosen, Shift+Up and Shift+Down both lead back to one', () => {
  for (const [key, left] of [['ArrowUp', 'h1'], ['ArrowDown', 'a1']]) {
    const { el, block, press } = open();
    el.select(['h1', 'p1', 'img', 'a1']);
    block('h1').focus();
    for (const n of [3, 2, 1]) {
      assert.ok(press(key));
      assert.equal(el.selected.length, n);
    }
    assert.deepEqual(el.selected, [left]);
  }
});

test('a click forgets where the keys began, and a block added past a gap can be taken back', () => {
  const { el, block, press } = open();
  el.focusBlock('p1');
  press('ArrowDown');
  el.focusBlock('h1');
  el.select(['h1', 'p1']);
  press('ArrowDown');
  assert.deepEqual(el.selected, ['h1', 'p1', 'img']);
  el.select(['h1', 'img']);
  block('img').focus();
  press('ArrowDown');
  press('ArrowUp');
  assert.deepEqual(el.selected, ['h1', 'img']);
});

function dragging(ids, accept) {
  const { el, doc, details, block, page } = open();
  if (accept) el.accept = accept;
  const canvas = /** @type {HTMLElement} */ (el.querySelector('[data-slot="agility-canvas"]'));
  const tops = [0, 90, 166, 366, 420];
  doc.defaultView.getComputedStyle = () => ({
    gridTemplateColumns: '30px '.repeat(24), gridTemplateRows: '30px 30px 30px 38px 38px 66px 66px 68px 54px',
    borderLeftWidth: '0px', borderTopWidth: '0px',
  });
  let held;
  Object.assign(canvas, {
    getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture: n => { held = n; },
    hasPointerCapture: n => held === n, releasePointerCapture: () => { held = null; },
  });
  page.blocks.forEach(({ id }, i) => Object.assign(block(id), {
    getBoundingClientRect: () => ({ left: 120, top: tops[i], width: 480, height: tops[i + 1] - tops[i] }),
  }));
  el.select(ids);
  const pointer = (type, id, y, x = 300) => dispatchFrom(type === 'pointerdown' ? block(id) : canvas, type,
    { isPrimary: true, button: 0, pointerId: 7, clientX: x, clientY: y, shiftKey: false });
  const drag = (id, from, to) => {
    pointer('pointerdown', id, from);
    pointer('pointermove', id, to);
    const ghosts = canvas.querySelectorAll('[data-slot="agility-ghost"]').length;
    pointer('pointerup', id, to);
    return ghosts;
  };
  return { el, details, drag, page };
}

test('dragging a chosen part puts all of it after the block it is dropped on, with one outline', () => {
  for (const [ids, id, from, to, order] of /** @type {const} */ ([
    [['h1', 'p1'], 'h1', 40, 280, 'img,h1,p1,a1'],
    [['h1', 'p1'], 'p1', 130, 400, 'img,a1,h1,p1'],
    [['img', 'a1'], 'a1', 400, 120, 'h1,img,a1,p1'],
    [['h1', 'img'], 'img', 260, 400, 'p1,a1,h1,img'],
    [['h1', 'img'], 'h1', 40, 130, 'p1,h1,img,a1'],
  ])) {
    const { el, details, drag, page } = dragging([...ids]);
    assert.equal(drag(id, from, to), 1);
    assert.equal(el.section.blocks.map(b => b.id).join(), order);
    for (const frame of ['wide', 'compact']) {
      const areas = el.section.blocks.map(b => el.section.layout.frames[frame].places[b.id].area);
      assert.ok(areas.every(([top], i) => top === (i ? areas[i - 1][2] : 1)), frame + ' ' + JSON.stringify(areas));
    }
    assert.deepEqual(details('error'), []);
    assert.equal(details('ops').length, 1);
    assert.deepEqual(el.selected.length, 2);
    assert.ok(el.undo());
    assert.deepEqual(el.section, page);
    assert.ok(el.redo());
    assert.equal(el.section.blocks.map(b => b.id).join(), order);
  }
});

// Before, a carried block always passed the one under the pointer. Barely over a tall picture it then landed far below
// the window. Now it goes in at the edge nearest the hand.
test('over the upper half of a block it goes in before it, over the lower half after it', () => {
  // The picture is drawn from 166 to 366, and the button from there to 420.
  for (const [to, order] of /** @type {const} */ ([[170, 'h1,p1,img,a1'], [264, 'h1,p1,img,a1'],
    [268, 'h1,img,p1,a1'], [390, 'h1,img,p1,a1'], [396, 'h1,img,a1,p1'], [46, 'h1,p1,img,a1'], [44, 'p1,h1,img,a1']])) {
    const { el, drag } = dragging(['p1']);
    drag('p1', 130, to);
    assert.equal(el.section.blocks.map(b => b.id).join(), order, `${to}`);
  }
});

test('dropped on itself the part stays, and a host without a new order only takes it sideways', () => {
  const own = dragging(['h1', 'p1']);
  own.drag('h1', 40, 130);
  assert.deepEqual(own.el.section, own.page);
  const calls = [];
  const held = dragging(['h1', 'p1'], ops => { calls.push(ops); return 'r1'; });
  held.drag('h1', 40, 260);
  assert.deepEqual(calls, []);
  assert.deepEqual(held.el.section, held.page);
});
