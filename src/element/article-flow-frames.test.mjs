import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { articleFlow, reorderArticle } from '../canvas/article-flow.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

function keys(el, id) {
  el.focusBlock(id);
  const block = () => el.querySelector(`[data-block-id="${id}"]`);
  return {
    press: key => dispatchFrom(block(), 'keydown', { key, altKey: true }),
    release: () => dispatchFrom(block(), 'keyup', { key: 'Alt', altKey: false }),
  };
}

test('one centred heading cannot opt a custom grid into article reorder', () => {
  const page = startPage();
  const wide = page.layout.frames.wide.places;
  wide.p1.area = [4, 1, 6, 9];
  wide.img.area = [6, 16, 9, 25];
  const mobile = page.layout.frames.compact.places;
  mobile.p1.area = [3, 1, 9, 9];
  mobile.img.area = [9, 1, 12, 9];
  const { el, details } = mount({ frame: 'wide' }, page);
  const { press, release } = keys(el, 'p1');
  press('ArrowDown');
  release();
  assert.equal(el.section.layout.frames.compact.places.img.area[0], 9);
  assert.deepEqual(el.section.blocks, page.blocks);
  assert.deepEqual(el.section.layout.frames.compact, page.layout.frames.compact);
  const ops = details('ops').flatMap(batch => batch.ops);
  assert.ok(ops.length && ops.every(op => op.op === 'place' && op.frame === 'wide'));
  assert.equal(articleFlow(page), false);
  assert.deepEqual(reorderArticle(page, 'p1', 2), []);
});

test('a single displaced block or overlapping rows keep a grid out of article flow', () => {
  const page = startPage();
  page.layout.frames.wide.places.p1.area = [4, 4, 6, 20];
  assert.equal(articleFlow(page), false);
  page.layout.frames.wide.places.p1.area = [3, 5, 6, 21];
  assert.equal(articleFlow(page), false);
});

test('an independently pinned compact composition survives a wide move byte for byte', () => {
  const page = startPage();
  const compact = page.layout.frames.compact;
  compact.pin = { by: 'owner', reason: 'Action above image' };
  compact.places.a1.area = [6, 1, 8, 9];
  compact.places.img.area = [8, 1, 14, 9];
  const { el } = mount({ frame: 'wide' }, page);
  const { press, release } = keys(el, 'h1');
  press('ArrowDown');
  release();
  assert.equal(el.section.blocks[1].id, 'h1');
  assert.deepEqual(el.section.layout.frames.compact, page.layout.frames.compact);
  assert.equal(articleFlow(page, 'compact'), false);
});

test('a saved stack follows even with a custom image width, crop or pin note', () => {
  for (const note of [true, false]) {
    const page = startPage();
    const original = page.layout.frames.compact;
    if (!note) delete original.pin;
    original.places.img = { area: [6, 2, 12, 8], focal: [0.25, 0.75], z: 3 };
    const { el, details } = mount({ frame: 'wide' }, page);
    keys(el, 'p1').press('ArrowDown');
    assert.equal(el.section.blocks[2].id, 'p1');
    const { places, pin } = el.section.layout.frames.compact;
    assert.deepEqual(pin, original.pin);
    assert.deepEqual(places.img, { ...original.places.img, area: [3, 2, 9, 8] });
    assert.deepEqual(places.p1.area, [9, 1, 12, 9]);
    assert.equal(details('ops').flatMap(batch => batch.ops).filter(op => op.frame === 'compact').length, 2);
    keys(el, 'p1').press('ArrowUp');
    assert.deepEqual(el.section, page);
  }
});

test('reordering a derived view never pins it', () => {
  const page = startPage();
  page.layout.frames.compact = { cols: 8 };
  const { el } = mount({ frame: 'compact' }, page);
  keys(el, 'h1').press('ArrowDown');
  assert.deepEqual(el.section.layout.frames.compact, { cols: 8 });
  assert.equal(el.section.blocks[1].id, 'h1');
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});

test('a narrowed figure moves in article order, keeping its width and mobile crop', () => {
  const page = startPage();
  page.layout.frames.wide.places.img.area[3] = 20;
  const { el } = mount({ frame: 'wide' }, page);
  const { press, release } = keys(el, 'img');
  press('ArrowUp');
  release();
  assert.deepEqual(el.section.blocks.map(block => block.id), ['h1', 'img', 'p1', 'a1']);
  assert.deepEqual(el.section.layout.frames.wide.places.img.area, [4, 5, 7, 20]);
  const image = page.layout.frames.compact.places.img;
  assert.deepEqual(el.section.layout.frames.compact.places.img, { ...image, area: [3, 1, 9, 9] });
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
});

test('an unsaved fallback row cannot receive a reading-order move', () => {
  const page = startPage();
  delete page.layout.frames.wide.places.a1;
  assert.equal(articleFlow(page), false);
  assert.deepEqual(reorderArticle(page, 'img', 3), []);
});

test('an unmarked saved stack never gains article reorder just by matching the starter areas', () => {
  const page = startPage();
  delete page.layout.article;
  assert.equal(articleFlow(page), false);
  assert.deepEqual(reorderArticle(page, 'p1', 2), []);
});

test('reading-order edits cannot rearrange a pinned reference or an authored relation', () => {
  const page = startPage();
  page.layout.frames.wide.pin = { by: 'owner', reason: 'Hand-positioned' };
  assert.equal(articleFlow(page), false);
  delete page.layout.frames.wide.pin;
  page.layout.relations = [{ rel: 'lead', block: 'h1' }];
  assert.equal(articleFlow(page), false);
  assert.deepEqual(reorderArticle(page, 'p1', 2), []);
});
