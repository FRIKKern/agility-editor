// View folds the viewport tools: shut in a window under 600 px, open in a wider one, following the window until
// View or a tool is used. The readout stays beside View either way.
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

  constructor(/** @type {string} */ localName) {
    super();
    this.localName = localName;
  }

  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  toggleAttribute(name, on) { if (on) this.setAttribute(name, ''); else this.removeAttribute(name); }
  append(...children) { this.children.push(...children); }
  querySelector(tag) {
    for (const child of this.children) {
      const match = child.localName === tag ? child : child.querySelector(tag);
      if (match) return match;
    }
    return null;
  }
}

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
  const doc = {
    createElement: (tag) => new Element(tag),
    importNode: (node) => node,
    defaultView: {
      DOMParser: class { parseFromString() { return { body: { firstElementChild: build(FIELD) } }; } },
      ...roomy && { matchMedia: () => roomy },
    },
  };
  const noop = () => {};
  const { bar, sync } = createViewportBar(/** @type {Document} */ (/** @type {unknown} */ (doc)),
    { onWidthChange: noop, onToggleGuides: noop, onStressChange: noop });
  const [toggle, status, tools] = /** @type {Element} */ (/** @type {unknown} */ (bar)).children;
  const slot = toggle.children[0];
  return { toggle, slot, status, tools, sync, fold: () => [slot.getAttribute('aria-expanded'), tools.hidden,
    tools.style.display] };
}

/** @param {boolean} matches */
const media = (matches) => Object.assign(new EventTarget(), { matches });
/** @param {EventTarget & { matches: boolean }} roomy @param {boolean} matches */
const resize = (roomy, matches) => { roomy.matches = matches; roomy.dispatchEvent(new Event('change')); };

test('View is a named button that controls the tools, with the readout beside it', () => {
  const { toggle, slot, status, tools } = mount(media(false));
  assert.deepEqual([toggle.localName, toggle.getAttribute('aria-label'), slot.textContent],
    ['ui-button', 'View', 'View']);
  assert.equal(toggle.hasAttribute('disabled'), false);
  assert.equal(slot.getAttribute('aria-controls'), tools.id);
  assert.ok(tools.id);
  assert.deepEqual(tools.children.map(({ localName }) => localName),
    ['ui-segmented-control', 'ui-button', 'ui-field']);
  assert.deepEqual([status.dataset.slot, status.textContent], ['agility-viewport-status', '1280 px · Wide']);
});

test('the tools start shut under 600 px and open wider, following the window until View is pressed', () => {
  const roomy = media(false);
  const { slot, fold } = mount(roomy);
  assert.deepEqual(fold(), ['false', true, 'none']);
  resize(roomy, true);
  assert.deepEqual(fold(), ['true', false, 'contents']);
  slot.dispatchEvent(new Event('click'));
  assert.deepEqual(fold(), ['false', true, 'none']);
  resize(roomy, false);
  resize(roomy, true);
  assert.deepEqual(fold(), ['false', true, 'none'], 'a pressed View keeps its choice');
  slot.dispatchEvent(new Event('click'));
  assert.deepEqual(fold(), ['true', false, 'contents']);
});

test('tools in use stay open when the window narrows, and with no window to measure they start open', () => {
  const roomy = media(true);
  const { tools, fold } = mount(roomy);
  tools.dispatchEvent(new Event('focusin'));
  resize(roomy, false);
  assert.deepEqual(fold(), ['true', false, 'contents']);
  assert.deepEqual(mount(undefined).fold(), ['true', false, 'contents']);
});
