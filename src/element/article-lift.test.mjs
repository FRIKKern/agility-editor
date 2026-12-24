// Space lifts several blocks of an article as it lifts one: sideways as far as the page allows, in one Undo. The step
// that would lay them over other words is not taken, and the note says what to do instead.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { dispatchFrom, mount } from './embed-harness.mjs';

const SHORT = 'The selected blocks would cover other words there.';
const HELP = SHORT + ' Drop them with Space. Then Alt+Up or Alt+Down moves them past a block.';

function open(ids, page = startPage(), attrs = {}) {
  const { el, doc, details } = mount({ frame: 'wide', ...attrs }, page);
  const block = id => /** @type {HTMLElement} */ (el.querySelector(`[data-block-id="${id}"]`));
  el.select(ids);
  block(ids[0]).focus();
  return {
    el, doc, details, block, page, note: () => el.querySelector('[data-slot="agility-key-note"]')?.textContent,
    press: (key, props = {}) => dispatchFrom(doc.activeElement, 'keydown', { key, ...props }).defaultPrevented,
    lifted: () => [...el.querySelectorAll('[aria-grabbed="true"]')].map(b => b.getAttribute('data-block-id')),
  };
}

/** `page` with `ids` moved `cols` columns, and nothing else changed. */
function sideways(page, ids, cols) {
  const next = structuredClone(page);
  for (const id of ids) {
    const { area } = next.layout.frames.wide.places[id];
    area[1] += cols;
    area[3] += cols;
  }
  return next;
}

for (const ids of [['h1', 'p1'], ['h1', 'p1', 'img']]) {
  test(`${ids.length} blocks: Space, two columns right, Enter, and one Undo`, () => {
    const { el, press, lifted, page, details } = open(ids);
    assert.ok(press(' '));
    assert.deepEqual(lifted(), ids);
    press('ArrowRight');
    press('ArrowRight');
    assert.deepEqual(el.section, sideways(page, ids, 2), 'shown before it is dropped');
    assert.deepEqual(details('ops'), []);
    assert.ok(press('Enter'));
    assert.deepEqual(lifted(), []);
    assert.deepEqual(el.section, sideways(page, ids, 2));
    assert.deepEqual(el.selected, ids);
    assert.equal(details('ops').length, 1);
    assert.ok(el.undo());
    assert.deepEqual(el.section, page);
    assert.equal(el.undo(), false);
  });

  test(`${ids.length} blocks: a drag three columns right, and one Undo`, () => {
    const { el, doc, block, page, details } = open(ids);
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
    const pointer = (type, target, x) => dispatchFrom(target, type,
      { isPrimary: true, button: 0, pointerId: 7, clientX: x, clientY: 40, shiftKey: false });
    pointer('pointerdown', block('h1'), 300);
    pointer('pointermove', canvas, 390);
    assert.equal(canvas.querySelectorAll('[data-slot="agility-ghost"]').length, ids.length);
    pointer('pointerup', canvas, 390);
    assert.deepEqual(el.section, sideways(page, ids, 3));
    assert.equal(details('ops').length, 1);
    assert.ok(el.undo());
    assert.deepEqual(el.section, page);
  });
}

test('up and down stop before other words, and the note names the keys that go past them', () => {
  const { el, press, lifted, page, note } = open(['p1', 'img']);
  press(' ');
  for (const [key, altKey] of /** @type {const} */ ([['ArrowDown', false], ['ArrowUp', false], ['ArrowUp', true]])) {
    assert.ok(press(key, { altKey }));
    assert.equal(note(), HELP);
    assert.deepEqual(el.section, page);
    assert.deepEqual(lifted(), ['p1', 'img'], 'still lifted');
  }
  press(' ');
  assert.deepEqual(lifted(), []);
  press('ArrowUp', { altKey: true });
  dispatchFrom(el, 'keyup', { key: 'Alt' });
  assert.deepEqual(el.section.blocks.map(b => b.id), ['p1', 'img', 'h1', 'a1'], 'as the note said');
});

test('empty rows can be entered, as far as the next block', () => {
  const page = startPage(), { places } = page.layout.frames.wide;
  // The action stands two rows below the picture.
  places.a1.area = [11, 5, 12, 21];
  const { el, press, note } = open(['p1', 'img'], page);
  const rows = () => ['p1', 'img'].map(id => el.section.layout.frames.wide.places[id].area[0]);
  press(' ');
  press('ArrowDown');
  press('ArrowDown');
  assert.deepEqual(rows(), [6, 8]);
  press('ArrowDown');
  assert.deepEqual(rows(), [6, 8]);
  assert.equal(note(), HELP);
});

test('a host that cannot take a new order is not told to use Alt', () => {
  const { el, press, note, lifted } = open(['h1', 'p1']);
  el.accept = () => 'r1';
  assert.ok(press(' '));
  assert.deepEqual(lifted(), ['h1', 'p1']);
  press('ArrowDown');
  assert.equal(note(), SHORT);
});

for (const [frame, areas, keys] of /** @type {const} */ ([
  ['wide', { h1: [1, 5, 4, 13], p1: [4, 5, 6, 13] }, ['ArrowLeft', 'ArrowDown']],
  ['compact', { h1: [1, 1, 3, 5], p1: [3, 1, 6, 5], img: [6, 5, 12, 9] }, ['ArrowDown', 'ArrowRight']],
])) {
  test(frame + ': out of the text column the note no longer names Alt, which would lay words on words there', () => {
    const page = startPage();
    /** @type {any} */ const { places } = page.layout.frames[frame];
    for (const [id, area] of Object.entries(areas)) places[id].area = [...area];
    const { el, press, note, lifted } = open(['h1', 'p1'], page, { frame });
    press(' ');
    press(keys[0]);
    const before = el.section;
    assert.notDeepEqual(before, page);
    press(keys[1]);
    assert.deepEqual(el.section, before);
    assert.deepEqual(lifted(), ['h1', 'p1']);
    assert.equal(note(), SHORT);
  });
}

test('choosing names Alt when the heading that stands aside is left out, and Alt moves the others past it', () => {
  const page = startPage();
  // The heading stands one column out of the text.
  page.layout.frames.wide.places.h1.area = [1, 6, 4, 22];
  const { el, press, note } = open(['h1', 'p1', 'img', 'a1'], page);
  press('ArrowDown', { shiftKey: true });
  assert.deepEqual(el.selected, ['p1', 'img', 'a1']);
  assert.equal(note(), '3 blocks selected. Alt+Up or Alt+Down moves them together.');
  press('ArrowUp', { altKey: true });
  assert.deepEqual(el.section.blocks.map(({ id }) => id), ['p1', 'img', 'a1', 'h1']);
  assert.deepEqual(el.section.layout.frames.wide.places.h1.area, [7, 6, 10, 22]);
});

test('a sideways move takes away the note that named Alt', () => {
  const { el, press, note } = open(['h1']);
  press('ArrowDown', { shiftKey: true });
  assert.equal(note(), '2 blocks selected. Alt+Up or Alt+Down moves them together.');
  press('ArrowRight', { altKey: true });
  dispatchFrom(el, 'keyup', { key: 'Alt' });
  assert.equal(note(), '');
});

test('a free grid still lifts several blocks over others', () => {
  const page = startPage();
  delete page.layout.article;
  const { el, press } = open(['h1', 'p1'], page);
  press(' ');
  press('ArrowDown');
  assert.deepEqual(el.section.layout.frames.wide.places.p1.area, [5, 5, 7, 21]);
});
