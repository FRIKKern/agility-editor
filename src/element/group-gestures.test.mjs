import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dispatchFrom, mount } from './embed-harness.mjs';

const ids = ['h1', 'p1'];
const block = (el, id) => el.querySelector(`[data-block-id="${id}"]`);
const press = (target, shiftKey = false) =>
  dispatchFrom(target, 'pointerdown', { isPrimary: true, button: 0, shiftKey });
const key = (doc, key, props = {}) => dispatchFrom(doc.activeElement, 'keydown', { key, ...props });

test('Shift-click toggles membership in reading order and plain click selects one block', () => {
  const { el, doc, details } = mount();
  const first = block(el, 'h1'), second = block(el, 'p1');
  press(second);
  assert.equal(press(first, true).defaultPrevented, true);
  assert.equal(doc.activeElement, first);
  assert.deepEqual(el.selected, ids);
  assert.ok([first, second].every((node) => node.getAttribute('aria-selected') === 'true'));
  second.focus();
  assert.deepEqual(el.selected, ids);
  press(first, true);
  assert.equal(doc.activeElement, second);
  assert.deepEqual(el.selected, ['p1']);
  assert.equal(first.hasAttribute('data-selected'), false);
  press(second, true);
  assert.deepEqual(el.selected, []);
  press(second);
  press(first, true);
  press(second);
  assert.deepEqual(el.selected, ['p1']);
  el.select(['p1', 'h1', 'p1', 'missing']);
  el.select([]);
  assert.deepEqual(el.selected, []);
  assert.ok([first, second].every((node) => !node.hasAttribute('data-selected')));
  assert.deepEqual(details('select'), [['p1'], ids, ['p1'], [], ['p1'], ids, ['p1'], ids, []].map((ids) => ({ ids })));
  assert.deepEqual(details('ops'), []);
});

function mountPointerGroup(/** @type {boolean} */ unplaced = false) {
  const { el, doc, details } = mount();
  const before = el.section;
  if (unplaced) {
    delete before.layout.frames.wide.places.p1;
    el.section = before;
  }
  const canvas = /** @type {HTMLElement} */ (el.querySelector('[data-slot="agility-canvas"]'));
  doc.defaultView.getComputedStyle = () => ({
    gridTemplateColumns: '30px '.repeat(24), gridTemplateRows: '30px '.repeat(10),
  });
  let captured;
  Object.assign(canvas, {
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: (id) => { captured = id; },
    hasPointerCapture: (id) => captured === id,
    releasePointerCapture: () => { captured = undefined; },
  });
  for (const id of ids) {
    const node = block(el, id);
    Object.assign(node, { getBoundingClientRect() {
      const [r0, c0, r1, c1] = node.getAttribute('data-area').split(',').map(Number);
      return { left: (c0 - 1) * 30, top: (r0 - 1) * 30, width: (c1 - c0) * 30, height: (r1 - r0) * 30 };
    } });
  }
  el.select(ids);
  block(el, 'h1').focus();
  const send = (type, dx, target = canvas, altKey = false) => dispatchFrom(target, type, {
    isPrimary: true, button: 0, pointerId: 1, clientX: 50 + dx, clientY: 45, altKey,
  });
  return { el, before, details, send, capture: () => captured,
    ghosts: () => canvas.querySelectorAll('[data-slot="agility-ghost"]').length };
}

test('dragging a mixed selection preserves both members and a click selects just its target', () => {
  const { el, before, details, send, capture, ghosts } = mountPointerGroup(true);
  assert.equal(block(el, 'p1').hasAttribute('data-arrangeable'), false);
  send('pointerdown', 0, block(el, 'h1'));
  assert.equal(capture(), 1);
  send('pointermove', 30);
  assert.equal(ghosts(), 0);
  send('pointerup', 30);
  assert.equal(capture(), undefined);
  assert.deepEqual(el.selected, ids);
  assert.deepEqual(el.section, before);
  assert.deepEqual(details('ops'), []);

  send('pointerdown', 0, block(el, 'h1'));
  send('pointerup', 0);
  assert.deepEqual(el.selected, ['h1']);
  assert.deepEqual(details('ops'), []);
});

test('dragging a fully placed selection previews each member and commits one move', () => {
  const { el, before, details, send, ghosts } = mountPointerGroup();
  send('pointerdown', 0, block(el, 'h1'));
  send('pointermove', 30);
  assert.equal(ghosts(), 2);
  assert.deepEqual(el.section, before);
  assert.deepEqual(details('ops'), []);
  send('pointerup', 30);
  assert.equal(ghosts(), 0);
  assert.deepEqual(el.selected, ids);
  assert.deepEqual(details('ops'), [{ rev: '1', ops: [
    { op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 3, 4, 13], ifRev: '0' },
    { op: 'place', section: 's1', frame: 'wide', id: 'p1', area: [4, 3, 7, 13], ifRev: '0' },
  ] }]);
  assert.equal(el.undo(), true);
  assert.deepEqual(el.section, before);
  assert.equal(el.undo(), false);
});

for (const dropKey of ['Enter', ' ']) {
  test(`Space and arrows move both blocks in one step on ${dropKey === ' ' ? 'Space' : dropKey}`, () => {
    const { el, doc, details } = mount();
    const before = el.section;
    press(block(el, 'p1'));
    press(block(el, 'h1'), true);
    assert.equal(key(doc, ' ').defaultPrevented, true);
    assert.ok(ids.every((id) => block(el, id).getAttribute('aria-grabbed') === 'true'));
    for (const arrow of ['ArrowRight', 'ArrowRight', 'ArrowDown']) key(doc, arrow);
    const preview = el.section;
    const { places } = preview.layout.frames.wide;
    assert.deepEqual(ids.map((id) => places[id].area), [[2, 4, 5, 14], [5, 4, 8, 14]]);
    assert.deepEqual(details('ops'), []);
    assert.equal(el.rev, '0');

    const after = structuredClone(preview);
    // The pair passes no block, so row 1 stays rather than close and move the image and the action up instead.
    /** @type {Record<string, import('../model/types.js').Area>} */
    const closed = { h1: [2, 4, 5, 14], p1: [5, 4, 8, 14] };
    assert.equal(key(doc, dropKey).defaultPrevented, true);
    assert.deepEqual(el.section, after);
    assert.deepEqual(el.selected, ids);
    assert.ok(ids.every((id) => !block(el, id).hasAttribute('aria-grabbed')));
    assert.deepEqual(details('ops'), [{ rev: '1', ops: Object.entries(closed).map(([id, area]) => ({
      op: 'place', section: 's1', frame: 'wide', id, area, ifRev: '0',
    })) }]);

    el.select([]);
    assert.equal(el.undo(), true);
    assert.equal(el.undo(), false);
    assert.deepEqual(el.section, before);
    assert.deepEqual(el.selected, ids);
    el.select(['img']);
    assert.equal(el.redo(), true);
    assert.equal(el.redo(), false);
    assert.deepEqual(el.section, after);
    assert.deepEqual(el.selected, ids);
    assert.deepEqual(details('ops').map(({ ops }) => ops.length), [2, 2, 2], 'the pair only, no closed rows');
  });
}

test('Escape and readonly restore a preview, and readonly still allows selection', () => {
  const { el, doc, details } = mount();
  const before = el.section;
  press(block(el, 'h1'));
  press(block(el, 'p1'), true);
  key(doc, ' ');
  key(doc, 'ArrowRight');
  key(doc, 'Escape');
  assert.deepEqual(el.section, before);
  assert.deepEqual(el.selected, ids);

  key(doc, ' ');
  key(doc, 'ArrowRight');
  el.readOnly = true;
  assert.deepEqual(el.section, before);
  assert.ok(ids.every((id) => !block(el, id).hasAttribute('aria-grabbed')));
  assert.equal(key(doc, ' ').defaultPrevented, false);
  assert.equal(key(doc, 'ArrowRight').defaultPrevented, false);
  press(block(el, 'p1'), true);
  assert.deepEqual(el.selected, ['h1']);
  assert.deepEqual(details('ops'), []);
});

test('typing and undo keys inside the text editor stay with that editor', () => {
  const { el, doc, details } = mount();
  el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 4, 13] });
  press(block(el, 'h1'));
  press(block(el, 'p1'), true);
  const editor = doc.createElement('bp-paper-editor'), field = doc.createElement('div');
  editor.append(field);
  block(el, 'h1').append(editor);
  assert.equal(press(field, true).defaultPrevented, false);
  field.focus();
  for (const name of [' ', 'ArrowRight', 'Enter']) assert.equal(key(doc, name).defaultPrevented, false);
  assert.equal(key(doc, 'z', { ctrlKey: true }).defaultPrevented, false);
  assert.deepEqual(details('ops').map(({ rev }) => rev), ['1']);
  assert.deepEqual(el.selected, ids);
});

for (const originals of [['h1'], ids]) {
  test(`Alt drag duplicates ${originals.length} block(s) and restores selection across undo and redo`, () => {
    const { el, before, details, send } = mountPointerGroup();
    el.select(originals);
    send('pointerdown', 0, block(el, 'h1'), true);
    send('pointermove', 30);
    assert.deepEqual(el.section, before);
    send('pointerup', 30);
    const copied = el.section;
    const copies = originals.map(id => `${id}-copy`);
    assert.deepEqual(el.selected, copies);
    assert.equal(details('ops').length, 1);
    assert.equal(details('ops')[0].ops.length, copies.length * 2);
    assert.deepEqual(copied.layout.frames.compact, before.layout.frames.compact);
    for (const [index, id] of originals.entries()) {
      const source = before.blocks.find(item => item.id === id);
      const copy = copies[index];
      assert.deepEqual(copied.blocks.find(item => item.id === copy), { ...source, id: copy });
      const { places } = copied.layout.frames.wide;
      assert.deepEqual(places[id], before.layout.frames.wide.places[id]);
      const [top, left, bottom, right] = places[id].area;
      assert.deepEqual(places[copy].area, [top, left + 1, bottom, right + 1]);
    }
    assert.equal(el.undo(), true);
    assert.deepEqual(el.section, before);
    assert.deepEqual(el.selected, originals);
    assert.equal(el.undo(), false);
    assert.equal(el.redo(), true);
    assert.deepEqual(el.section, copied);
    assert.deepEqual(el.selected, copies);
  });
}
