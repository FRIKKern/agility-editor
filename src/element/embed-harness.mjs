import assert from 'node:assert/strict';
import { createM1Page } from '../model/m1-page.js';

// Stub the DOM used by mounting, rendering and focus. Event dispatch uses Node's EventTarget and CustomEvent.
class StubElement extends EventTarget {
  static observedAttributes = [];
  nodeType = 1;
  dataset = {};
  style = { setProperty() {} };
  /** @type {StubElement[]} */ childNodes = [];
  /** @type {StubElement | null} */ parentNode = null;
  /** @type {Map<string, string>} */ #attributes = new Map();

  constructor(ownerDocument = new StubDocument(), localName = 'div') {
    super();
    this.ownerDocument = ownerDocument;
    this.localName = localName;
  }

  get parentElement() { return this.parentNode; }
  get isConnected() { return this === this.ownerDocument.body || Boolean(this.parentNode?.isConnected); }
  getAttribute(name) {
    const dataKey = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
    return this.#attributes.get(name) ?? (name.startsWith('data-') ? this.dataset[dataKey] : null) ?? null;
  }
  hasAttribute(name) { return this.getAttribute(name) !== null; }
  setAttribute(name, value) { this.#writeAttribute(name, String(value)); }
  removeAttribute(name) { this.#writeAttribute(name, null); }
  toggleAttribute(name, force = !this.hasAttribute(name)) {
    if (force && !this.hasAttribute(name)) this.setAttribute(name, '');
    if (!force) this.removeAttribute(name);
    return force;
  }
  #writeAttribute(name, value) {
    const old = this.getAttribute(name);
    if (value === null) this.#attributes.delete(name);
    else this.#attributes.set(name, value);
    if (/** @type {typeof StubElement} */ (this.constructor).observedAttributes.includes(name)) {
      this.attributeChangedCallback(name, old, value);
    }
  }
  attributeChangedCallback(_name, _old, _value) {}
  append(/** @type {StubElement[]} */ ...children) {
    for (const child of children) {
      child.remove();
      child.parentNode = this;
      this.childNodes.push(child);
    }
  }
  remove() {
    // As in a browser: what is taken out can't have the caret, and nobody is told.
    if (this.contains(this.ownerDocument.activeElement)) this.ownerDocument.activeElement = null;
    const siblings = this.parentNode?.childNodes;
    if (siblings) siblings.splice(siblings.indexOf(this), 1);
    this.parentNode = null;
  }
  get children() { return this.childNodes; }
  /** Without what is in it, and without a size: enough for the picture of a block in the hand. */
  cloneNode() {
    return Object.assign(new StubElement(this.ownerDocument, this.localName), { dataset: { ...this.dataset } });
  }
  after(/** @type {StubElement} */ node) { this.parentNode?.append(node); }
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  contains(node) { return Boolean(node && (node === this || this.childNodes.some((child) => child.contains(node)))); }
  matches(selector) {
    if (selector.includes(', ')) return selector.split(', ').some((one) => this.matches(one));
    if (selector === ':read-write') return false;
    if (selector.includes(', ')) return selector.split(', ').some((one) => this.matches(one));
    if (/^[a-z]+$/.test(selector)) return this.localName === selector;
    // What stands in something: the last part is the element's own.
    const inside = selector.lastIndexOf('] [') + 1;
    if (inside) {
      return this.matches(selector.slice(inside + 1)) && !!this.parentNode?.closest(selector.slice(0, inside));
    }
    const match = /^\[([\w-]+)(?:="?([^"\]]*)"?)?\]$/.exec(selector);
    assert.ok(match, `Unsupported stub selector ${selector}`);
    return match[2] === undefined ? this.hasAttribute(match[1]) : this.getAttribute(match[1]) === match[2];
  }
  closest(selector) { return this.matches(selector) ? this : this.parentNode?.closest(selector) ?? null; }
  /** @returns {StubElement[]} */
  querySelectorAll(selector) {
    return this.childNodes.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  focus() {
    if (this.ownerDocument.activeElement === this) return;
    this.ownerDocument.activeElement = this;
    dispatchFrom(this, 'focusin');
  }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null; }
}

class StubDocument {
  body = new StubElement(this);
  /** @type {StubElement | null} */ activeElement = null;
  defaultView = Object.assign(new EventTarget(), {
    getComputedStyle: () => ({ gridTemplateColumns: '', gridTemplateRows: '' }),
  });
  createElement(localName) { return new StubElement(this, localName); }
}

/** @param {StubElement | HTMLElement} target @param {string} type @param {object} [props] */
export function dispatchFrom(target, type, props = {}) {
  const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), props);
  const path = [];
  for (let node = target; node; node = node.parentElement) path.push(node);
  Object.defineProperty(event, 'target', { value: target });
  event.composedPath = () => [...path];
  for (const node of path) node.dispatchEvent(event);
  return event;
}

export const elements = new Map();
Object.assign(globalThis, {
  HTMLElement: StubElement,
  customElements: { get: elements.get.bind(elements), define: elements.set.bind(elements) },
  CSS: { escape: (id) => id },
});
export const { BpAgility } = await import('./bp-agility.js');

export function mount(attrs = {}, section = createM1Page()) {
  const el = new BpAgility();
  const doc = /** @type {StubDocument} */ (/** @type {unknown} */ (el.ownerDocument));
  /** @type {Event[]} */ const events = [];
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  for (const name of ['ready', 'select', 'ops', 'error']) {
    el.addEventListener(`bp-agility:${name}`, (event) => events.push(event));
  }
  doc.body.append(/** @type {StubElement} */ (/** @type {unknown} */ (el)));
  el.connectedCallback();
  el.section = section;
  const details = (name) => events.filter((event) => event.type === `bp-agility:${name}`).map((event) => {
    assert.ok(event instanceof CustomEvent);
    return event.detail;
  });
  return { el, doc, details };
}
