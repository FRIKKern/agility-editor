// The keyboard model on synthetic sections: an arrow is a place op one cell over and one undo step, Shift+arrow
// resizes from the far edge, a lifted run of three arrows dropped with Space is one undo step, Escape after a lifted
// move gives the section back with no step, and moves and resizes stop at the frame's edges.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createKeyLift, keyArea, placeOpFor } from './lift.js';
import { createStack } from '../../history/stack.js';

/** @returns {any} */
const fresh = () => ({
  type: 'section', id: 's1',
  blocks: [{ type: 'heading', id: 'h1', heading: 'Welcome' }, { type: 'image', id: 'img' }],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: { h1: { area: [2, 2, 5, 16], z: 1 }, img: { area: [1, 14, 12, 25] } } },
      compact: { cols: 8 },
    },
    relations: [],
  },
});
const H1 = { frame: 'wide', id: 'h1' }, IMG = { frame: 'wide', id: 'img' };
const key = (k, shiftKey = false) => ({ key: k, shiftKey });
const areaOf = (s, id) => s.layout.frames.wide.places[id].area;
const setup = (getFields = () => undefined) => {
  const history = createStack(), said = [];
  return { history, said, keys: createKeyLift({ history, getFields, say: (t) => said.push(t) }) };
};

test('an arrow sends a place op one cell over and makes one undo step', () => {
  const { history, keys } = setup(), start = fresh();
  const r = keys.press(start, H1, key('ArrowRight'));
  assert.deepEqual(r.op, { op: 'place', frame: 'wide', id: 'h1', area: [2, 3, 5, 17] });
  assert.equal(r.handled, true);
  assert.deepEqual(areaOf(r.section, 'h1'), [2, 3, 5, 17]);
  assert.equal(r.section.layout.frames.wide.places.h1.z, 1, 'the z is kept');
  assert.deepEqual(areaOf(start, 'h1'), [2, 2, 5, 16], 'the section passed in is not changed');
  assert.deepEqual(history.names(), ['Moved Welcome']);
  assert.deepEqual(history.undo(r.section).section, start);
  assert.deepEqual(keys.press(start, H1, key('ArrowDown')).op.area, [3, 2, 6, 16]);
});

test('Shift+arrows resize from the far edge', () => {
  const { history, keys } = setup();
  let s = fresh();
  s = keys.press(s, H1, key('ArrowRight', true)).section;
  assert.deepEqual(areaOf(s, 'h1'), [2, 2, 5, 17]);
  s = keys.press(s, H1, key('ArrowUp', true)).section;
  assert.deepEqual(areaOf(s, 'h1'), [2, 2, 4, 17]);
  s = keys.press(s, H1, key('ArrowLeft', true)).section;
  assert.deepEqual(areaOf(s, 'h1'), [2, 2, 4, 16]);
  assert.deepEqual(history.names(), ['Resized Welcome', 'Resized Welcome', 'Resized Welcome']);
  assert.equal(keyArea([1, 3, 2, 4], 'ArrowLeft', true, 8), null, 'a resize keeps one cell');
  assert.equal(keyArea([1, 3, 2, 4], 'ArrowUp', true, 8), null);
});

test('a lifted run of three arrows then Space is one undo step', () => {
  const start = fresh();
  start.blocks[0].binding = { field: 'title' };
  const { history, keys, said } = setup(() => [{ name: 'title', title: 'Form title' }]);
  const lifted = keys.press(start, H1, key(' '));
  assert.equal(lifted.signal, 'lift');
  assert.deepEqual(keys.lifted(), H1);
  let s = start;
  for (const k of ['ArrowRight', 'ArrowRight', 'ArrowDown']) {
    const r = keys.press(s, H1, key(k));
    assert.deepEqual(r.steps, [], 'a lifted move makes no step');
    s = r.section;
  }
  assert.equal(history.steps().length, 0);
  assert.deepEqual(areaOf(s, 'h1'), [3, 4, 6, 18]);
  const dropped = keys.press(s, H1, key(' '));
  assert.equal(dropped.signal, 'drop');
  assert.equal(dropped.steps.length, 1);
  assert.equal(keys.lifted(), null);
  assert.deepEqual(history.names(), ['Moved [Form title: no value yet] by keyboard']);
  const back = history.undo(s);
  assert.deepEqual(back.section, start, 'one undo reaches the lifted state');
  assert.deepEqual(back.selection, { section: 's1', ids: ['h1'] });
  assert.equal(history.undo(back.section), null, 'nothing is left to undo');
  assert.deepEqual(history.redo(back.section).section, s, 'redo reaches the dropped state');
  assert.match(said[0], /^Lifted Heading “\[Form title: no value yet\]”/);
  assert.equal(said.at(-1), 'Dropped Heading “[Form title: no value yet]”');
});

test('Enter drops too, and another key drops first then goes on', () => {
  const { history, keys } = setup();
  let s = fresh();
  keys.press(s, H1, key(' '));
  s = keys.press(s, H1, key('ArrowRight')).section;
  assert.equal(keys.press(s, H1, key('Enter')).signal, 'drop');
  keys.press(s, H1, key(' '));
  s = keys.press(s, H1, key('ArrowDown')).section;
  const other = keys.press(s, H1, key('Tab'));
  assert.equal(other.signal, 'drop');
  assert.equal(other.handled, false, 'Tab itself is the caller\'s');
  assert.deepEqual(history.names(), ['Moved Welcome by keyboard', 'Moved Welcome by keyboard']);
});

test('Escape after a lifted move leaves the section as lifted and no step', () => {
  const { history, keys } = setup(), start = fresh(), frozen = JSON.stringify(start);
  keys.press(start, H1, key(' '));
  let s = keys.press(start, H1, key('ArrowLeft')).section;
  s = keys.press(s, H1, key('ArrowDown', true)).section;
  assert.notDeepEqual(s, start);
  const r = keys.press(s, H1, key('Escape'));
  assert.equal(r.signal, 'cancel');
  assert.deepEqual(r.section, start);
  assert.equal(JSON.stringify(start), frozen);
  assert.equal(history.steps().length, 0, 'no step');
  assert.equal(history.isOpen(), false);
  assert.equal(keys.lifted(), null);
});

test('moves and resizes clamp at the frame edge', () => {
  const { history, keys } = setup(), start = fresh();
  for (const ev of [key('ArrowRight'), key('ArrowUp'), key('ArrowRight', true)]) {
    const r = keys.press(start, IMG, ev);
    assert.equal(r.op, null, `${ev.key} at the edge sends nothing`);
    assert.equal(r.section, start);
  }
  assert.equal(history.steps().length, 0, 'a clamped key makes no step');
  assert.deepEqual(keys.press(start, IMG, key('ArrowLeft')).op.area, [1, 13, 12, 24]);
  assert.deepEqual(history.names(), ['Moved Image']);
  assert.deepEqual(keyArea([1, 1, 2, 3], 'ArrowLeft', false, 8), null, 'column line 1 is the left edge');
  assert.deepEqual(keyArea([1, 7, 2, 9], 'ArrowRight', false, 8), null, 'cols + 1 is the right edge');
});

test('a derived frame takes its boxes into the op', () => {
  const boxes = () => ({ h1: { area: [1, 1, 3, 9] }, img: { area: [3, 1, 9, 9] } });
  const op = placeOpFor(fresh(), { frame: 'compact', id: 'img' }, key('ArrowDown'), boxes);
  assert.deepEqual(op.area, [4, 1, 10, 9]);
  assert.deepEqual(op.derived.img.area, [3, 1, 9, 9]);
  assert.equal(placeOpFor(fresh(), { frame: 'compact', id: 'img' }, key('ArrowDown')), null, 'no boxes, no op');
});
