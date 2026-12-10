import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mount } from './embed-harness.mjs';
import { createM1Page } from '../model/m1-page.js';

const areas = (el, frame) => Object.fromEntries(Object.entries(el.section.layout.frames[frame].places)
  .map(([id, { area }]) => [id, area]));
const drawn = (el, id) => el.querySelector(`[data-block-id="${id}"]`)?.dataset.area;

test('a delete closes the rows it empties, keeps columns and neighbours, and Undo puts every row back', () => {
  const original = createM1Page();
  const { el } = mount({}, original);
  el.focusBlock('h1');
  assert.ok(el.apply({ op: 'remove-block', id: 'h1' }));
  // /live collapses rows no block covers, so the canvas starts where the reader's page does.
  assert.deepEqual(areas(el, 'wide'), { p1: [1, 2, 4, 12], img: [1, 14, 5, 22], a1: [5, 2, 7, 8] });
  assert.deepEqual(areas(el, 'compact'), { p1: [1, 1, 4, 9], img: [4, 1, 10, 9], a1: [10, 1, 12, 9] });
  assert.equal(el.section.layout.frames.wide.places.img.focal.join(), '0.5,0.4', 'only rows move');
  assert.equal(drawn(el, 'p1'), '1,2,4,12');

  for (const id of ['p1', 'img']) assert.ok(el.apply({ op: 'remove-block', id }));
  assert.deepEqual(areas(el, 'wide'), { a1: [1, 2, 3, 8] }, 'the last block is not stranded low');
  assert.deepEqual(areas(el, 'compact'), { a1: [1, 1, 3, 9] });
  assert.equal(drawn(el, 'a1'), '1,2,3,8');

  for (let i = 0; i < 3; i++) assert.ok(el.undo());
  assert.deepEqual(el.section, original, 'Undo restores the exact placement');
  for (let i = 0; i < 3; i++) assert.ok(el.redo());
  assert.deepEqual(areas(el, 'wide'), { a1: [1, 2, 3, 8] });
});

test('rows another block still covers stay, and an empty row between blocks closes as /live closes it', () => {
  const section = createM1Page();
  const { wide } = section.layout.frames;
  wide.places.a1.area = [10, 2, 12, 8]; // rows 8 and 9 hold nothing
  const { el } = mount({}, section);
  el.focusBlock('p1');
  assert.ok(el.apply({ op: 'remove-block', id: 'p1' }));
  assert.deepEqual(areas(el, 'wide'), { h1: [1, 2, 4, 12], img: [4, 14, 8, 22], a1: [8, 2, 10, 8] });
  assert.ok(el.undo());
  assert.deepEqual(el.section, section);
});

test('a Patch host still refuses a placed block, so its rows never move', () => {
  const section = createM1Page();
  const { el } = mount({}, section);
  el.accept = () => ({ rev: '1' });
  el.focusBlock('img');
  assert.equal(el.apply({ op: 'remove-block', id: 'img' }), false);
  assert.deepEqual(el.section, section);
});
