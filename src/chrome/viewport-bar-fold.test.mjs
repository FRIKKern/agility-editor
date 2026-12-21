// Width folds the viewport tools: shut in a window under 600 px, open in a wider one, following the window until
// Width or a tool is used. The readout stays beside Width either way. Under 600 px the open tools lie over the
// canvas, under the bar while it shows, so they never cover it or Width.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createViewportBar } from './viewport-bar.js';

class Element extends EventTarget {
  attributes = new Map();
  /** @type {Element[]} */ children = [];
  dataset = {};
  style = {};
  textContent = '';
  id = '';
  hidden = false;
  /** @type {Element | null} */ parent = null;

  constructor(/** @type {string} */ localName) {
    super();
    this.localName = localName;
  }

  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  toggleAttribute(name, on) { if (on) this.setAttribute(name, ''); else this.removeAttribute(name); }
  append(...children) {
    for (const child of children) child.parent = this;
    this.children.push(...children);
  }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  focus() { focused = this; }
  bottom = 0;
  getBoundingClientRect() { return { top: 0, bottom: this.bottom }; }
  querySelector(tag) {
    for (const child of this.children) {
      const match = child.localName === tag ? child : child.querySelector(tag);
      if (match) return match;
    }
    return null;
  }
}

/** @type {Element | null} */ let focused = null;
/** @typedef {[string, ...Tree[]]} Tree */
/** @type {Tree} */
const FIELD = ['ui-field', ['ui-field-label'], ['ui-select', ['ui-select-trigger', ['button', ['ui-select-value']]]]];
/** @param {Tree} tree @returns {Element} */
const build = ([tag, ...kids]) => {
  const node = new Element(tag);
  node.append(...kids.map(build));
  return node;
};

/** @param {(EventTarget & { matches: boolean }) | undefined} roomy */
function mount(roomy) {
  const view = Object.assign(new EventTarget(), {
    DOMParser: class { parseFromString() { return { body: { firstElementChild: build(FIELD) } }; } },
    ...roomy && { matchMedia: () => roomy },
  });
  const doc = Object.assign(new EventTarget(), {
    createElement: (tag) => new Element(tag),
    importNode: (node) => node,
    querySelector: () => null,
    defaultView: view,
  });
  const noop = () => {};
  const { bar, sync } = createViewportBar(/** @type {Document} */ (/** @type {unknown} */ (doc)),
    { onWidthChange: noop, onToggleGuides: noop, onStressChange: noop });
  const [toggle, status, tools] = /** @type {Element} */ (/** @type {unknown} */ (bar)).children;
  const slot = toggle.children[0];
  return { doc, view, bar, toggle, slot, status, tools, sync, fold: () => [slot.getAttribute('aria-expanded'),
    tools.hidden, tools.style.display] };
}

/** @param {boolean} matches */
const media = (matches) => Object.assign(new EventTarget(), { matches });
/** @param {EventTarget & { matches: boolean }} roomy @param {boolean} matches */
const resize = (roomy, matches) => { roomy.matches = matches; roomy.dispatchEvent(new Event('change')); };

test('Width is a named button that controls the tools, with the readout beside it', () => {
  const { toggle, slot, status, tools } = mount(media(false));
  assert.deepEqual([toggle.localName, toggle.getAttribute('aria-label'), slot.textContent],
    ['ui-button', 'Width', 'Width']);
  assert.equal(toggle.hasAttribute('disabled'), false);
  assert.equal(slot.getAttribute('aria-controls'), tools.id);
  assert.ok(tools.id);
  assert.deepEqual(tools.children.map(({ localName }) => localName),
    ['ui-segmented-control', 'ui-button', 'ui-field', 'ui-button']);
  // Wide layout, offered only at large text.
  const wide = tools.children[3];
  assert.deepEqual([wide.getAttribute('aria-label'), wide.style.display], ['Wide layout', 'none']);
  assert.deepEqual([status.dataset.slot, status.textContent], ['agility-viewport-status', '1280 px · Wide']);
});

test('the tools start shut under 600 px and open wider, following the window until Width is pressed', () => {
  const roomy = media(false);
  const { slot, fold } = mount(roomy);
  assert.deepEqual(fold(), ['false', true, 'none']);
  resize(roomy, true);
  assert.deepEqual(fold(), ['true', false, 'contents']);
  slot.dispatchEvent(new Event('click'));
  assert.deepEqual(fold(), ['false', true, 'none']);
  resize(roomy, false);
  resize(roomy, true);
  assert.deepEqual(fold(), ['false', true, 'none'], 'a pressed Width keeps its choice');
  slot.dispatchEvent(new Event('click'));
  assert.deepEqual(fold(), ['true', false, 'contents']);
});

test('tools in use stay open when the window narrows, and with no window to measure they start open', () => {
  const roomy = media(true);
  const { tools, fold } = mount(roomy);
  tools.dispatchEvent(new Event('focusin'));
  resize(roomy, false);
  assert.deepEqual(fold(), ['true', false, 'flex']);
  resize(roomy, true);
  assert.deepEqual([...fold(), tools.style.position], ['true', false, 'contents', '']);
  assert.deepEqual(mount(undefined).fold(), ['true', false, 'contents']);
});

test('under 600 px the open tools lie under the bar, then at the window\'s top, and fold on Escape or outside', () => {
  const { doc, view, bar, slot, tools, fold } = mount(media(false));
  const place = () => [tools.style.position, tools.style.top];
  Object.assign(bar, { bottom: 284 });
  slot.dispatchEvent(new Event('click'));
  assert.deepEqual([...fold(), ...place()], ['true', false, 'flex', 'fixed', '284px'], 'under the bar, not over it');
  Object.assign(bar, { bottom: -40 });
  view.dispatchEvent(new Event('scroll'));
  assert.deepEqual(place(), ['fixed', '0px'], 'the page scrolled the bar away: at the window\'s top');
  doc.dispatchEvent(Object.defineProperty(new Event('pointerdown'), 'target', { value: tools.children[0] }));
  assert.equal(fold()[0], 'true', 'a press on a tool keeps them open');
  doc.dispatchEvent(Object.defineProperty(new Event('pointerdown'), 'target', { value: new Element('div') }));
  assert.deepEqual([...fold(), ...place()], ['false', true, 'none', '', ''], 'a press outside folds them');

  slot.dispatchEvent(new Event('click'));
  focused = null;
  const prevented = new Event('keydown', { cancelable: true });
  Object.assign(prevented, { key: 'Escape' }).preventDefault();
  bar.dispatchEvent(prevented);
  assert.equal(fold()[0], 'true', 'an Escape a tool has used (a list closing) leaves them open');
  bar.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.deepEqual([fold()[0], focused], ['false', slot], 'Escape folds them and focus goes back to Width');
  slot.dispatchEvent(new Event('click'));
  doc.dispatchEvent(Object.defineProperty(new Event('focusin'), 'target', { value: new Element('div') }));
  assert.equal(fold()[0], 'false', 'focus moving outside folds them');

  const wide = mount(media(true));
  wide.doc.dispatchEvent(Object.defineProperty(new Event('pointerdown'), 'target', { value: new Element('div') }));
  wide.bar.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.deepEqual([...wide.fold(), wide.tools.style.position], ['true', false, 'contents', ''],
    'at 600 px and wider the tools stay in the bar and ignore Escape and outside presses');
});

test('Width leaves a third of a phone for a short selected article and restores its spacing on Escape', () => {
  const { doc, view, bar, slot, tools } = mount(media(false));
  const height = 844, end = height * 0.62;
  let y = 0;
  const header = new Element('div');
  Object.assign(bar, { parentElement: header });
  bar.style.display = 'contents';
  const gap = () => parseFloat(header.style.marginBlockEnd) || 0;
  let article = 390;
  const canvas = { getBoundingClientRect: () => ({ top: 60 + gap() - y, bottom: 60 + article + gap() - y,
    height: article }) };
  const block = {
    closest: () => canvas,
    getBoundingClientRect: () => ({ top: 389 + gap() - y, bottom: 441 + gap() - y }),
  };
  Object.assign(doc, { querySelector: () => block });
  Object.assign(view, { innerHeight: height, scrollBy: (_, dy) => { y += dy; },
    getComputedStyle: () => ({ scrollMarginBottom: String(height - end) }) });
  header.getBoundingClientRect = () => ({ top: -y, bottom: 48 - y });
  Object.assign(tools, { offsetHeight: 177 });
  tools.getBoundingClientRect = () => ({ top: Math.max(0, 48 - y), bottom: Math.max(0, 48 - y) + 177 });
  slot.dispatchEvent(new Event('click'));
  const { top, bottom } = canvas.getBoundingClientRect();
  const start = tools.getBoundingClientRect().bottom;
  const room = Math.min(end, bottom) - Math.max(top, start);
  assert.ok(room >= height / 3, 'Width left ' + room + ' px of canvas');
  assert.ok(block.getBoundingClientRect().bottom <= end && block.getBoundingClientRect().top >= start);
  bar.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(gap(), 0);
  article = 900;
  slot.dispatchEvent(new Event('click'));
  assert.equal(gap(), 0, 'a long page already fills the space');
});
