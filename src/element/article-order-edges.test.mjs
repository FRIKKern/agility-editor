import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frameCss } from '../../scripts/lib/dev-live-page.mjs';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { articleFlow } from '../canvas/article-flow.js';
import { compactOrder, followArticle } from '../canvas/article-order.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

const notice = '[data-slot="agility-compact-order"]';
const node = (el, id) => el.querySelector(`[data-block-id="${id}"]`);
const ids = section => section.blocks.map(b => b.id);

function down(el, id, modifiers) {
  el.focusBlock(id);
  assert.ok(dispatchFrom(node(el, id), 'keydown', { key: 'ArrowDown', ...modifiers }).defaultPrevented);
  if (modifiers?.altKey) dispatchFrom(node(el, id), 'keyup', { key: 'Alt' });
}

function live(section, frame) {
  const areas = [...frameCss(section, frame).matchAll(/grid-area:([\d/]+);/g)].map(m => m[1].split('/').map(Number));
  return ids(section).map((id, i) => ({ id, area: areas[i] }))
    .sort((a, b) => a.area[0] - b.area[0] || a.area[1] - b.area[1]).map(b => b.id);
}

for (const frame of ['wide', 'compact']) {
  test('a Compact resize across the next row still follows a move from ' + frame, () => {
    const initial = startPage();
    const { el, details } = mount({ frame: 'compact' }, initial);
    down(el, 'img', { shiftKey: true });
    const taller = el.section;
    const image = taller.layout.frames.compact.places.img;
    assert.deepEqual(image.area, [6, 1, 13, 9]);
    assert.equal(el.querySelector(notice), null);
    el.frame = frame;
    down(el, 'img', { altKey: true });
    const moved = el.section;
    const order = ['h1', 'p1', 'a1', 'img'];
    assert.deepEqual(ids(moved), order);
    for (const name of ['wide', 'compact']) assert.deepEqual(live(moved, name), order);
    const { img, a1 } = moved.layout.frames.compact.places;
    assert.deepEqual(a1.area, [6, 1, 8, 9]);
    assert.deepEqual(img, { ...image, area: [8, 1, 15, 9] });
    assert.equal(el.querySelector(notice), null);
    assert.deepEqual(details('error'), []);
    assert.equal(details('ops').length, 2);
    assert.ok(el.undo());
    assert.deepEqual(el.section, taller);
    assert.ok(el.redo());
    assert.deepEqual(el.section, moved);
    const reopened = mount({ frame: 'compact' }, JSON.parse(JSON.stringify(taller))).el;
    down(reopened, 'img', { altKey: true });
    assert.deepEqual(reopened.section, moved);
  });
}

test('overlapping Compact boxes use their painted top, then left, even with a shared edge', () => {
  for (const sameTop of [false, true]) {
    const page = startPage();
    const compact = page.layout.frames.compact;
    compact.places.img.area = sameTop ? [6, 5, 12, 9] : [7, 1, 13, 9];
    compact.places.a1.area = sameTop ? [6, 1, 8, 5] : [6, 1, 8, 9];
    const { el } = mount({ frame: 'wide' }, page);
    assert.deepEqual(live(page, 'compact'), ['h1', 'p1', 'a1', 'img']);
    for (const frame of ['wide', 'compact']) {
      el.frame = frame;
      assert.ok(el.querySelector(notice));
      assert.ok(el.querySelector('[aria-label="Follow article order"]'));
    }
    el.frame = 'wide';
    down(el, 'h1', { altKey: true });
    assert.deepEqual(el.section.layout.frames.compact, compact);
    assert.ok(el.querySelector(notice));
    assert.ok(el.undo());
    assert.deepEqual(el.section, page);
    const follow = el.querySelector('[aria-label="Follow article order"]');
    const button = /** @type {HTMLElement} */ (follow.childNodes[0]);
    button.focus();
    dispatchFrom(button, 'click');
    assert.deepEqual(live(el.section, 'compact'), ids(page));
    assert.equal(el.querySelector(notice), null);
    assert.ok(el.undo());
    assert.deepEqual(el.section, page);
    assert.ok(el.querySelector(notice));
  }
});

test('a side-by-side Compact stays composed and reports a difference after a Wide move', () => {
  const page = startPage();
  const compact = page.layout.frames.compact;
  compact.places.img.area = [6, 1, 12, 5];
  compact.places.a1.area = [6, 5, 8, 9];
  const { el } = mount({ frame: 'wide' }, page);
  assert.equal(el.querySelector(notice), null);
  down(el, 'img', { altKey: true });
  assert.deepEqual(el.section.layout.frames.compact, compact);
  assert.ok(el.querySelector(notice));
});

test('hand-placed Wide and Compact keep drawn navigation and never offer to change the phone', () => {
  const page = startPage();
  const { wide, compact } = page.layout.frames;
  wide.places.a1.area = [6, 5, 7, 21];
  wide.places.img.area = [7, 5, 10, 21];
  compact.places.a1.area = [6, 1, 8, 9];
  compact.places.img.area = [8, 1, 14, 9];
  assert.equal(articleFlow(page, 'wide'), false);
  assert.deepEqual(live(page, 'wide'), live(page, 'compact'));
  assert.equal(compactOrder(page), null);
  assert.deepEqual(followArticle(page), []);
  const flowing = startPage();
  flowing.layout.frames.compact = structuredClone(compact);
  const { el, doc } = mount({ frame: 'compact' }, flowing);
  assert.ok(el.querySelector(notice));
  down(el, 'p1');
  assert.equal(doc.activeElement, node(el, 'img'));
  el.section = page;
  for (const frame of ['wide', 'compact']) {
    el.frame = frame;
    assert.equal(el.querySelector(notice), null);
    assert.equal(el.querySelector('[aria-label="Follow article order"]'), null);
    down(el, 'p1');
    assert.equal(doc.activeElement, node(el, 'a1'));
    assert.deepEqual(el.section, page);
  }
});

test('empty and trailing fallback rows follow without writing extra places', () => {
  for (const empty of [true, false]) {
    const page = startPage();
    const compact = page.layout.frames.compact;
    if (empty) compact.places = {};
    else delete compact.places.a1;
    const { el, details } = mount({ frame: 'wide' }, page);
    down(el, 'h1', { altKey: true });
    assert.deepEqual(ids(el.section), ['p1', 'h1', 'img', 'a1']);
    assert.deepEqual(live(el.section, 'compact'), ids(el.section));
    const added = details('ops')[0].ops.filter(op => op.frame === 'compact' && !Object.hasOwn(compact.places, op.id));
    assert.deepEqual(added, []);
    assert.ok(el.undo());
    assert.deepEqual(el.section, page);
  }
});
