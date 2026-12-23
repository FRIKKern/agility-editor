import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderLive } from '../../scripts/lib/dev-live-page.mjs';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { resolvePlaces } from '../canvas/frames.js';
import { insertionOps } from '../chrome/palette-insertion.js';
import { instantiateTemplate } from '../core/block-templates.js';
import { dispatchFrom, mount } from './embed-harness.mjs';
import { applyEditorOp } from './proof.js';

function article() {
  let section = startPage();
  for (const type of ['paragraph', 'quote']) {
    const plan = instantiateTemplate(type, { section, doc: {}, schema: { type: 'page', fields: [] } });
    for (const op of insertionOps(section, plan, 'p1')) section = applyEditorOp(section, op, true).section;
  }
  return section;
}

const quote = 'quote-block-1', second = 'paragraph-block-1';
const initial = ['h1', 'p1', quote, second, 'img', 'a1'];
const down = ['h1', 'p1', second, quote, 'img', 'a1'];
const up = ['h1', quote, 'p1', second, 'img', 'a1'];

function setup(frame = 'wide', id = quote) {
  const page = article();
  const { el, doc, details } = mount({ frame }, page);
  const before = el.section;
  const block = (id) => /** @type {HTMLElement} */ (el.querySelector(`[data-block-id="${id}"]`));
  const canvas = /** @type {HTMLElement} */ (el.querySelector('[data-slot="agility-canvas"]'));
  const key = (key, props) => dispatchFrom(block(id), 'keydown', { key, ...props });
  el.select([id]);
  block(id).focus();

  function check(order) {
    assert.deepEqual(details('error'), []);
    assert.deepEqual(el.selected, [id]);
    assert.deepEqual(el.section.blocks.map(b => b.id), order);
    assert.deepEqual([...canvas.querySelectorAll('[data-block-id]')].map(n => n.getAttribute('data-block-id')), order);
    assert.deepEqual(el.section.layout.frames.compact.pin, before.layout.frames.compact.pin);
    for (const name of ['wide', 'compact']) {
      const places = resolvePlaces(el.section, name), originals = resolvePlaces(before, name);
      const html = renderLive({ section: el.section }, name);
      assert.deepEqual([...html.matchAll(/data-block="([^"]+)"/g)].map(m => m[1]), order);
      const areas = [...html.matchAll(/\{grid-area:([\d/]+);/g)].map(m => m[1].split('/').map(Number));
      let row = 1;
      for (const [i, item] of order.entries()) {
        const area = places[item].area, old = originals[item];
        assert.deepEqual(areas[i], area, name + ' live ' + item);
        if (name === frame) assert.equal(block(item).getAttribute('data-area'), area.join(','));
        assert.equal(area[0], row, name + ' no gaps or overlaps at ' + item);
        row += old.area[2] - old.area[0];
        assert.deepEqual(places[item], { ...old, area: [area[0], old.area[1], row, old.area[3]] });
      }
    }
  }

  function undo(order) {
    assert.equal(details('ops').length, 1);
    assert.ok(key('z', { metaKey: true }).defaultPrevented);
    assert.deepEqual(el.section, before);
    check(initial);
    assert.ok(key('z', { metaKey: true, shiftKey: true }).defaultPrevented);
    check(order);
  }

  // A thin first track and a tall picture make 100px very different from a fixed row count.
  const tops = [0, 90, 166, 266, 320, 730, 780];
  doc.defaultView.getComputedStyle = () => ({
    gridTemplateColumns: '30px '.repeat(frame === 'wide' ? 24 : 8),
    gridTemplateRows: '6px 42px 42px 38px 38px 100px 54px 130px 140px 140px 50px',
    borderLeftWidth: '1px', borderTopWidth: '1px',
  });
  let capture;
  Object.assign(canvas, {
    getBoundingClientRect: () => ({ left: 20, top: 30 }),
    setPointerCapture: n => { capture = n; }, hasPointerCapture: n => capture === n,
    releasePointerCapture: () => { capture = null; },
  });
  initial.forEach((item, i) => Object.assign(block(item), {
    getBoundingClientRect: () => ({ left: 141, top: 31 + tops[i], width: 480, height: tops[i + 1] - tops[i] }),
  }));
  const pointer = (type, y, x = 180, shiftKey = false) => {
    const target = type === 'pointerdown' ? block(id) : canvas;
    return dispatchFrom(target, type, {
      isPrimary: true, button: 0, pointerId: 7, clientX: x, clientY: 31 + y, shiftKey,
    });
  };
  const ghost = () => /** @type {HTMLElement} */ (canvas.querySelector('[data-slot="agility-ghost"]'));
  return { key, check, undo, block, pointer, ghost, before, el, doc, details };
}

test('a 100px quote drag outlines paragraph two and takes that slot above the picture', () => {
  const { pointer, ghost, el, before, check, undo } = setup();
  pointer('pointerdown', 192);
  pointer('pointermove', 296);
  const { top, left, width, height } = ghost().style;
  assert.deepEqual([top, left, width, height], ['266px', '120px', '480px', '54px']);
  assert.deepEqual(el.section, before);
  pointer('pointerup', 296);
  assert.equal(ghost(), null);
  check(down);
  undo(down);
});

test('in an article a block that is carried less than 80 px sideways goes home', () => {
  const { pointer, ghost, check, details } = setup();
  pointer('pointerdown', 200);
  pointer('pointermove', 202, 259);
  assert.equal(ghost().style.visibility, 'hidden');
  pointer('pointerup', 202, 259);
  check(initial);
  assert.deepEqual(details('ops'), []);
});

test('dragging a tall picture past multiple paragraphs shifts siblings in both frames', () => {
  const { pointer, check, undo } = setup('wide', 'img');
  pointer('pointerdown', 530);
  pointer('pointermove', 300);
  pointer('pointerup', 300);
  const moved = ['h1', 'img', 'p1', quote, second, 'a1'];
  check(moved);
  undo(moved);
});

for (const frame of ['wide', 'compact']) {
  for (const [direction, order] of /** @type {const} */ ([['Up', up], ['Down', down]])) {
    test(frame + ' Alt+' + direction + ' swaps neighbours and keeps keyboard focus and a single undo', () => {
      const { key, check, undo, el, doc, block } = setup(frame);
      assert.ok(key('Arrow' + direction, { altKey: true }).defaultPrevented);
      check(order);
      assert.equal(doc.activeElement, block(quote));
      const status = el.querySelector('[data-slot="agility-key-note"]');
      assert.match(status?.textContent, new RegExp(`${order.indexOf(quote) + 1} of 6`));
      undo(order);
    });
  }
}

test('drag cancellation, a return to the source slot and Alt at either boundary write nothing', () => {
  for (const [id, direction] of [['h1', 'Up'], ['a1', 'Down']]) {
    const { pointer, ghost, check, key, details } = setup('wide', id);
    const y = id === 'h1' ? 30 : 744;
    pointer('pointerdown', y);
    pointer('pointermove', 250);
    pointer('pointercancel', 250);
    assert.equal(ghost(), null);
    pointer('pointerdown', y);
    pointer('pointermove', 250);
    pointer('pointermove', y + 15);
    assert.equal(ghost().style.top, id === 'h1' ? '0px' : '730px');
    pointer('pointerup', y + 15);
    assert.ok(key('Arrow' + direction, { altKey: true }).defaultPrevented);
    check(initial);
    assert.deepEqual(details('ops'), []);
  }
});

test('every source and destination in both frames keeps all row spans and the same live reading order', () => {
  const centres = [45, 128, 216, 293, 525, 755], tops = [0, 90, 166, 266, 320, 730, 780];
  for (const frame of ['wide', 'compact']) {
    for (const [from, id] of initial.entries()) {
      for (const [to, middle] of centres.entries()) {
        if (from === to) continue;
        // Until its edge in front is just past the middle of the last block it goes past.
        const y = centres[from] + (to > from ? middle - tops[from + 1] + 1 : middle - tops[from] - 1);
        const { pointer, check, el, before } = setup(frame, id);
        const order = [...initial];
        order.splice(from, 1);
        order.splice(to, 0, id);
        pointer('pointerdown', centres[from]);
        pointer('pointermove', y);
        pointer('pointerup', y);
        check(order);
        assert.ok(el.undo());
        assert.deepEqual(el.section, before);
      }
    }
  }
});

test('a remote 0.2 host can refuse one anchored move with places in both frames', async () => {
  const { el, details } = mount({ frame: 'wide', contract: '0.2' }, article());
  const before = el.section;
  const calls = [];
  el.accept = async ops => {
    calls.push(ops);
    throw new Error('Declined');
  };
  el.select([quote]);
  const node = el.querySelector(`[data-block-id="${quote}"]`);
  assert.ok(node instanceof HTMLElement);
  dispatchFrom(node, 'keydown', { key: 'ArrowDown', altKey: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  const [move, ...places] = calls[0];
  assert.deepEqual(move, { op: 'move-block', section: 's1', id: quote, after: second, ifRev: '0' });
  assert.deepEqual(places.map(op => op.frame), ['wide', 'wide', 'compact', 'compact']);
  assert.deepEqual(el.section, before);
  assert.equal(details('error').length, 1);
  assert.deepEqual(details('ops'), []);
  assert.equal(el.undo(), false);
});

test('an Alt+Down after a horizontal nudge still swaps rows while Alt stays held', () => {
  const { el, key, block, details } = setup();
  key('ArrowRight', { altKey: true });
  key('ArrowDown', { altKey: true });
  assert.deepEqual(details('error'), []);
  assert.deepEqual(el.section.blocks.map(b => b.id), down);
  assert.equal(block(quote).getAttribute('data-area'), '7,6,8,22');
  assert.equal(block(second).getAttribute('data-area'), '6,5,7,21');
  assert.ok(el.undo());
  assert.deepEqual(el.section.blocks.map(b => b.id), initial);
  assert.equal(block(quote).getAttribute('data-area'), '6,5,7,21');
  assert.equal(el.undo(), false, 'one held chord submits a single gesture');
});

test('an attached 0.1 acceptor keeps the grid protocol and never receives a local move verb', () => {
  const { key, el, details } = setup();
  const calls = [];
  el.accept = ops => { calls.push(ops); return 'r1'; };
  key('ArrowDown', { altKey: true });
  dispatchFrom(el, 'keyup', { key: 'Alt', altKey: false });
  assert.deepEqual(details('error'), []);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].length && calls[0].every(op => op.op === 'place'));
});

for (const held of [true, false]) {
  test('a Shift drag holds the rows through drop with Shift ' + (held ? 'down' : 'released'), () => {
    const { el, pointer, ghost, before } = setup();
    pointer('pointerdown', 260);
    pointer('pointermove', 272, 270, true);
    assert.deepEqual([ghost().style.top, ghost().style.left], ['166px', '210px']);
    pointer('pointerup', 272, 270, held);
    assert.deepEqual(el.section.blocks, before.blocks);
    assert.deepEqual(el.section.layout.frames.wide.places[quote].area, [6, 8, 7, 24]);
    assert.ok(el.undo());
    assert.deepEqual(el.section, before);
  });
}

test('an unlocked sideways preview can still become a vertical slot before drop', () => {
  const { pointer, ghost, el, check } = setup();
  pointer('pointerdown', 200);
  pointer('pointermove', 202, 270);
  assert.equal(ghost().style.left, '210px');
  pointer('pointermove', 296, 270);
  assert.deepEqual([ghost().style.top, ghost().style.left], ['266px', '120px']);
  pointer('pointerup', 296, 270);
  check(down);
  assert.deepEqual(el.section.layout.frames.wide.places[quote].area, [7, 5, 8, 21]);
});

test('KEY-1 and UNDO-1: every held Alt move takes one undo, like a drag to the same slot', () => {
  for (const frame of ['wide', 'compact']) {
    for (const [from, id] of initial.entries()) {
      for (const to of initial.keys()) {
        if (from === to) continue;
        const { el, key, before, block } = setup(frame, id);
        for (let i = 0; i < Math.abs(to - from); i++) {
          assert.ok(key(from < to ? 'ArrowDown' : 'ArrowUp', { altKey: true }).defaultPrevented);
        }
        dispatchFrom(block(id), 'keyup', { key: 'Alt', altKey: false });
        assert.equal(el.section.blocks[to].id, id);
        const moved = el.section;
        assert.ok(key('z', { metaKey: true }).defaultPrevented);
        assert.deepEqual(el.section, before, frame + ' ' + from + ' to ' + to);
        assert.equal(el.undo(), false);
        assert.ok(el.redo());
        assert.deepEqual(el.section, moved);
      }
    }
  }
});

test('lifting the pointer across a boundary drops on the last painted outline', () => {
  const { pointer, ghost, check, undo } = setup();
  pointer('pointerdown', 200);
  pointer('pointermove', 300);
  assert.equal(ghost().style.top, '266px');
  pointer('pointerup', 250);
  check(down);
  undo(down);
});
