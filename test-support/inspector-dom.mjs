// The small DOM the block inspector's unit tests parse its markup into: enough for its selectors, nothing more.

export class MockElement extends EventTarget {
  attributes = new Map();
  /** @type {MockElement[]} */ children = [];
  /** @type {MockElement | null} */ parent = null;
  dataset = {};
  style = {
    setProperty(name, value) {
      if (value) this[name] = value;
      else delete this[name];
    },
  };
  textContent = '';
  value = '';
  readOnly = false;
  /** What an address box asks of its page (src/chrome/address-box.js). */
  ownerDocument = { createElement: (/** @type {string} */ tag) => new MockElement(tag),
    addEventListener() {}, removeEventListener() {} };

  constructor(tagName) {
    super();
    this.tagName = tagName;
  }

  setAttribute(key, value) { this.attributes.set(key, value); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  hasAttribute(key) { return this.attributes.has(key); }
  toggleAttribute(key, enabled) {
    if (enabled) this.setAttribute(key, '');
    else this.attributes.delete(key);
  }

  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(value) { this.toggleAttribute('hidden', value); }
  get name() { return this.getAttribute('name') ?? ''; }
  get firstElementChild() { return this.children[0] ?? null; }
  get parentElement() { return this.parent; }
  /** @returns {boolean} */
  get isConnected() { return this.tagName === 'body' || Boolean(this.parent?.isConnected); }

  append(...children) {
    for (const child of children) child.parent = this;
    this.children.push(...children);
  }

  after(node) {
    node.parent = this.parent;
    this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, node);
  }

  matches(selector) {
    const [, tag, attr, value] = /^([\w-]*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(selector);
    return (!tag || this.tagName === tag) && (!attr || this.hasAttribute(attr))
      && (value === undefined || this.getAttribute(attr) === value);
  }

  querySelectorAll(selector) {
    const selectors = selector.split(', ');
    return this.children.flatMap((node) => [
      ...selectors.some((part) => node.matches(part)) ? [node] : [],
      ...node.querySelectorAll(selector),
    ]);
  }

  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector); }
}
