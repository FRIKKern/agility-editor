import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { resolvePlaces } from '../canvas/frames.js';
import { BpAgility, mount } from './embed-harness.mjs';

const grid = el => el.querySelector('[data-slot="agility-canvas"]');

test('an embed measures the reader body token before its first paint and on resize', () => {
  const el = new BpAgility();
  let width = 768;
  /** @type {(() => void)[]} */ const observers = [];
  Object.assign(el, { getBoundingClientRect: () => ({ width }) });
  Object.assign(el.ownerDocument.defaultView, {
    getComputedStyle: node => ({
      fontSize: node.dataset?.slot === 'agility-canvas' ? '19px' : '16px',
      getPropertyValue: name => name === '--agility-type-body' ? '19px' : '',
    }),
    ResizeObserver: class { constructor(cb) { observers.push(cb); } observe() {} disconnect() {} },
  });
  el.ownerDocument.body.append(el);
  el.connectedCallback();
  el.section = startPage();
  assert.equal(el.hasAttribute('frame'), false);
  assert.equal(grid(el).dataset.cols, '8');
  for (width of [769, 911, 912, 768]) {
    for (const notify of observers) notify();
    assert.equal(grid(el).dataset.cols, width < 912 ? '8' : '24', width + 'px');
  }
});

test('a focal-point edit pins the derived mobile grid without a row or gap jump, including undo', () => {
  const page = startPage();
  page.layout.frames.compact = { cols: 8 };
  const { el } = mount({ frame: 'compact' }, page);
  const sizes = {};
  grid(el).style.setProperty = (name, value) => { sizes[name] = value; };
  el.section = page;
  const derived = resolvePlaces(page, 'compact');
  const before = { ...sizes };
  assert.ok(before['--agility-row']);
  assert.ok(el.apply({ op: 'place', frame: 'compact', id: 'img', area: derived.img.area, focal: [0, 1], derived }));
  const pinned = el.section.layout.frames.compact.places;
  for (const [id, place] of Object.entries(derived)) assert.deepEqual(pinned[id].area, place.area);
  assert.deepEqual(sizes, before);
  assert.ok(el.undo());
  assert.deepEqual(el.section, page);
  assert.deepEqual(sizes, before);
});

test('explicit block focus reveals a newly inserted paragraph even when focus prevents default scrolling', () => {
  const { el } = mount();
  const block = el.querySelector('[data-block-id="p1"]');
  /** @type {ScrollIntoViewOptions | undefined} */ let shown;
  block.scrollIntoView = options => { if (typeof options === 'object') shown = options; };
  assert.ok(el.focusBlock('p1'));
  assert.equal(el.ownerDocument.activeElement, block);
  assert.equal(shown?.block, 'nearest');
});
