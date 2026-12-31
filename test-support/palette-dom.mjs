// A small in-memory DOM for chrome that builds its own nodes (the block palette and "+ Block"): tags, attributes,
// dataset, children, focus, inline style and events, with querySelector by tag name or [name="value"].

export class MockElement extends EventTarget {
  attributes = new Map();
  /** @type {MockElement[]} */ children = [];
  dataset = {};
  disabled = false;
  hidden = false;
  id = '';
  className = '';
  textContent = '';
  type = '';
  value = '';
  title = '';
  style = { cssText: '' };

  constructor(tag, doc) {
    super();
    this.tag = tag;
    this.doc = doc;
  }

  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  toggleAttribute(name, present) {
    if (present) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }
  append(...nodes) { this.children.push(...nodes); }
  prepend(...nodes) { this.children.unshift(...nodes); }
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

/**
 * Handles on a mounted "+ Block": press a template's Add button, or click the trigger. The in-memory DOM has no
 * UI SDK, so a click toggles the popover's `open` and sends its openchange, as ui-popover does.
 */
export function paletteHandles(ui) {
  const { trigger, popover, panel } = ui;
  return {
    slot: trigger,
    status: panel.querySelector('[role="status"]'),
    press: (/** @type {string} */ id) => {
      const item = panel.descendants().find((el) => el.dataset.templateId === id);
      item.children.at(-1).children[0].dispatchEvent(new Event('click'));
    },
    click: () => {
      popover.open = !popover.open;
      popover.dispatchEvent(Object.assign(new Event('openchange'), { detail: { value: popover.open } }));
    },
  };
}
