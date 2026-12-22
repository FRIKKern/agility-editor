// View holds what an author seldom uses: the preview widths, Grid guides, Canvas text and Wide layout. It starts
// shut at every size and opens over the canvas, under the bar while that shows, so it never covers the bar or View. In
// a roomy window it is a card under View, else it takes the window's width.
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

test('View is a named button that controls the tools', () => {
  const { toggle, slot, status, tools } = mount(media(false));
  assert.deepEqual([toggle.localName, toggle.getAttribute('aria-label'), slot.textContent],
    ['ui-button', 'View', 'View']);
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

test('the tools start shut at every size, and open over the canvas when View is pressed', () => {
  for (const [matches, flow] of /** @type {const} */ ([[false, 'row wrap'], [true, 'column']])) {
    const { slot, tools, fold } = mount(media(matches));
    assert.deepEqual(fold(), ['false', true, 'none']);
    slot.dispatchEvent(new Event('click'));
    assert.deepEqual([...fold(), tools.style.position, tools.style.flexFlow], ['true', false, 'flex', 'fixed', flow]);
    slot.dispatchEvent(new Event('click'));
    assert.deepEqual(fold(), ['false', true, 'none']);
  }
  const plain = mount(undefined);
  assert.deepEqual(plain.fold(), ['false', true, 'none'], 'with no window to measure too');
});

test('open tools stay open when the window changes size, and shut ones stay shut', () => {
  const roomy = media(true), { slot, tools, fold } = mount(roomy);
  resize(roomy, false);
  assert.equal(fold()[0], 'false');
  slot.dispatchEvent(new Event('click'));
  resize(roomy, true);
  assert.deepEqual([...fold(), tools.style.flexFlow], ['true', false, 'flex', 'column']);
  resize(roomy, false);
  assert.deepEqual([...fold(), tools.style.flexFlow], ['true', false, 'flex', 'row wrap']);
});

test('in a roomy window the card stands under View, inside a line that can be seen in the dark', () => {
  const { slot, tools } = mount(media(true));
  slot.getBoundingClientRect = () => ({ top: 60, bottom: 96, left: 186 });
  slot.dispatchEvent(new Event('click'));
  assert.deepEqual([tools.style.left, tools.style.border], ['186px', '1px solid var(--ui-muted-foreground)']);
});

test('View says what is switched on while it is shut, the test text first', () => {
  const { bar, toggle, slot, sync } = mount(media(true));
  const at = { width: 1440, usual: 1440, showGuides: false, stress: 'off' };
  Object.assign(bar, { closest: () => bar });
  for (const [state, name] of /** @type {[object, string][]} */ ([
    [{}, 'View'], [{ width: 768 }, 'View: 768 px'], [{ showGuides: true }, 'View: grid guides'],
    [{ width: 1280, usual: 1280, wide: true, frame: 'wide' }, 'View: Wide layout'],
    [{ width: 768, stress: 'missing', showGuides: true }, 'View: test text'], [{}, 'View'],
  ])) {
    sync({ ...at, ...state });
    assert.deepEqual([slot.textContent, toggle.getAttribute('aria-label')], [name, name]);
  }
});

for (const wide of [false, true]) test(`${wide ? 'in a roomy window' : 'under 600 px'} the open tools lie `
  + 'under the bar, then at the window\'s top, and fold on Escape or outside', () => {
  const { doc, view, bar, slot, tools, fold } = mount(media(wide));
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
  assert.deepEqual(fold(), ['false', true, 'none'], 'a press outside folds them');

  slot.dispatchEvent(new Event('click'));
  focused = null;
  const prevented = new Event('keydown', { cancelable: true });
  Object.assign(prevented, { key: 'Escape' }).preventDefault();
  bar.dispatchEvent(prevented);
  assert.equal(fold()[0], 'true', 'an Escape a tool has used (a list closing) leaves them open');
  bar.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.deepEqual([fold()[0], focused], ['false', slot], 'Escape folds them and focus goes back to View');
  slot.dispatchEvent(new Event('click'));
  doc.dispatchEvent(Object.defineProperty(new Event('focusin'), 'target', { value: new Element('div') }));
  assert.equal(fold()[0], 'false', 'focus moving outside folds them');
});

test('View leaves a third of a phone for a short selected article and restores its spacing on Escape', () => {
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
  assert.ok(room >= height / 3, 'View left ' + room + ' px of canvas');
  assert.ok(block.getBoundingClientRect().bottom <= end && block.getBoundingClientRect().top >= start);
  bar.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  assert.equal(gap(), 0);
  article = 900;
  slot.dispatchEvent(new Event('click'));
  assert.equal(gap(), 0, 'a long page already fills the space');
});
