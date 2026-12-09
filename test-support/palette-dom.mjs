// A small in-memory DOM for chrome that builds its own nodes (the block palette and "+ Block"): tags, attributes,
// dataset, children, focus and events, with querySelector by tag name or [name="value"].

export class MockElement extends EventTarget {
  attributes = new Map();
  /** @type {MockElement[]} */ children = [];
  dataset = {};
  hidden = false;
  id = '';
  className = '';
  textContent = '';
  type = '';
  value = '';

  constructor(tag, doc) {
    super();
    this.tag = tag;
    this.doc = doc;
  }

  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  toggleAttribute(name, present) {
    if (present) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }
  append(...nodes) { this.children.push(...nodes); }
  focus() { this.doc.activeElement = this; }
  /** @returns {MockElement[]} */
  descendants() { return this.children.flatMap((child) => [child, ...child.descendants()]); }
  /** @param {string} selector a tag name or [name="value"] */
  querySelector(selector) {
    const attr = /^\[([\w-]+)="([^"]*)"\]$/.exec(selector);
    return this.descendants().find((el) => (attr ? el.getAttribute(attr[1]) === attr[2] : el.tag === selector))
      ?? null;
  }
}

/** A document whose createElement makes MockElements; `activeElement` follows focus(). */
export function createMockDoc() {
  const doc = { activeElement: null };
  return Object.assign(doc, {
    createElement: (tag) => new MockElement(tag, doc),
    createElementNS: (_ns, tag) => new MockElement(tag, doc),
  });
}

/** A keydown event carrying `key`. */
export const key = (name) => Object.assign(new Event('keydown', { cancelable: true }), { key: name });

/** Handles on a mounted palette: press a template's Add button, or click the trigger. */
export function paletteHandles(trigger, panel) {
  const slot = trigger.children[0];
  return {
    slot,
    status: panel.querySelector('[role="status"]'),
    press: (/** @type {string} */ id) => {
      const item = panel.descendants().find((el) => el.dataset.templateId === id);
      item.children[2].children[0].dispatchEvent(new Event('click'));
    },
    click: () => slot.dispatchEvent(new Event('click')),
  };
}
