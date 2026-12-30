// An embedded <bp-agility> with no `frame` starts in the layout that fits its own width and follows a resize across
// 768 px; a host's `frame` or the author's Screen size pick holds through any resize.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { BpAgility } from './embed-harness.mjs';

/** An element of the given width, with a ResizeObserver the test fires by hand. */
function sized(width, attrs = {}) {
  const el = new BpAgility();
  const box = { width };
  /** @type {(() => void)[]} */ const observers = [];
  Object.assign(el, { getBoundingClientRect: () => ({ ...box }) });
  Object.assign(el.ownerDocument.defaultView, {
    ResizeObserver: class { constructor(cb) { observers.push(cb); } observe() {} disconnect() {} },
  });
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.ownerDocument.body.append(el);
  el.connectedCallback();
  el.section = createM1Page();
  const screenSize = () => el.querySelector('[data-slot="segmented-control"]');
  return {
    el,
    shown: () => [el.frame, screenSize().getAttribute('value')],
    resize(next) { box.width = next; for (const cb of observers) cb(); },
    pick(next) {
      screenSize().dispatchEvent(Object.assign(new Event('valuechange'), { detail: { value: next } }));
    },
  };
}

test('a phone-width embed starts in Compact, a desktop one in Wide, cut at 768 px', () => {
  for (const [width, frame] of [[390, 'compact'], [767, 'compact'], [768, 'wide'], [1440, 'wide']]) {
    const { el, shown } = sized(width);
    assert.deepEqual(shown(), [frame, frame], `${width} px`);
    assert.equal(el.hasAttribute('frame'), false, 'following the width sets no attribute');
  }
});

test('without a pick, a resize across 768 px follows the width', () => {
  const { resize, shown } = sized(390);
  resize(1440);
  assert.deepEqual(shown(), ['wide', 'wide']);
  resize(600);
  assert.deepEqual(shown(), ['compact', 'compact']);
});

test("the author's Screen size pick holds through a resize, and the host can hand the choice back", () => {
  const { el, pick, resize, shown } = sized(390);
  pick('wide');
  assert.equal(el.getAttribute('frame'), 'wide');
  resize(600);
  assert.deepEqual(shown(), ['wide', 'wide']);
  pick('compact');
  resize(1440);
  assert.deepEqual(shown(), ['compact', 'compact']);
  el.removeAttribute('frame');
  assert.deepEqual(shown(), ['wide', 'wide'], 'removing frame lands on the layout that fits now');
});

test("a host's frame attribute or property wins over the width", () => {
  const attr = sized(390, { frame: 'wide' });
  assert.deepEqual(attr.shown(), ['wide', 'wide']);
  attr.resize(500);
  assert.deepEqual(attr.shown(), ['wide', 'wide']);
  const prop = sized(1440);
  prop.el.frame = 'compact';
  prop.resize(1600);
  assert.deepEqual(prop.shown(), ['compact', 'compact']);
});

test('an element not laid out yet keeps Wide until it has a width', () => {
  const { resize, shown } = sized(0);
  assert.deepEqual(shown(), ['wide', 'wide']);
  resize(390);
  assert.deepEqual(shown(), ['compact', 'compact']);
});
