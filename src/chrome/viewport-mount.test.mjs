import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { createM1Page } from '../model/m1-page.js';
import { frameForWidth, mountViewport, VIEWPORT_WIDTHS } from './viewport-mount.js';

// A small DOM: enough for the bar, the canvas renderer and the guides, with MutationObserver-like records.
class Stub extends EventTarget {
  nodeType = 1; dataset = {}; children = []; parentNode = null; hidden = false; inert = false; dir = ''; text = '';
  style = {
    key(name) { return name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()); },
    getPropertyValue(name) { return this[this.key(name)] ?? ''; },
    getPropertyPriority() { return ''; },
    setProperty(name, value) { this[this.key(name)] = value; },
  };
  #attrs = new Map();
  constructor(doc, localName) { super(); this.ownerDocument = doc; this.localName = localName; }
  get childNodes() { return this.children; }
  get parentElement() { return this.parentNode; }
  getRootNode() { return this.ownerDocument; }
  getAttribute(name) { return this.#attrs.get(name) ?? null; }
  hasAttribute(name) { return this.#attrs.has(name); }
  setAttribute(name, value) { this.#attrs.set(name, String(value)); this.ownerDocument.record(this, name); }
  removeAttribute(name) { this.#attrs.delete(name); }
  toggleAttribute(name, on = !this.hasAttribute(name)) {
    if (on) this.setAttribute(name, ''); else this.removeAttribute(name);
    return on;
  }
  append(...nodes) {
    for (const node of nodes) { node.remove(); node.parentNode = this; this.children.push(node); }
    this.ownerDocument.record(this);
  }
  #insert(node, offset) {
    node.remove();
    const siblings = this.parentNode.children;
    siblings.splice(siblings.indexOf(this) + offset, 0, node);
    node.parentNode = this.parentNode;
    this.ownerDocument.record(this.parentNode);
  }
  before(node) { this.#insert(node, 0); }
  after(node) { this.#insert(node, 1); }
  remove() {
    const parent = this.parentNode;
    if (!parent) return;
    parent.children.splice(parent.children.indexOf(this), 1);
    this.parentNode = null;
    this.ownerDocument.record(parent);
  }
  replaceChildren(...nodes) { for (const child of [...this.children]) child.remove(); this.append(...nodes); }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  matches(selector) {
    const [, key, value] = /^\[data-([\w-]+)="([^"]*)"\]$/.exec(selector) ?? [];
    return key ? (this.dataset[key] ?? this.getAttribute(`data-${key}`)) === value : this.localName === selector;
  }
  querySelector(selector) {
    for (const child of this.children) {
      const hit = child.matches(selector) ? child : child.querySelector(selector);
      if (hit) return hit;
    }
    return null;
  }
  querySelectorAll() { return []; }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) { this.text = String(value); this.children = []; }
}

class ValuePart extends Stub {
  value = null;
  choose(value) {
    if (this.dispatchEvent(new CustomEvent('valuechange', { detail: { value }, cancelable: true }))) this.value = value;
  }
}

class Editor extends Stub {
  section = createM1Page();
  canvas = this.ownerDocument.createElement('div');
  constructor(doc) {
    super(doc, 'bp-agility');
    this.canvas.dataset.slot = 'agility-canvas';
    this.append(this.canvas);
    this.frame = 'wide';
  }
  get frame() { return this.getAttribute('frame'); }
  set frame(value) { this.setAttribute('frame', value); this.render(); }
  render() { renderCanvas(this.canvas, this.section, this.frame, { selected: [], lifted: null }); }
}

function setup(options) {
  const observers = new Set();
  const doc = {
    activeElement: null,
    createElementNS: (_, tag) => doc.createElement(tag),
    createElement: (tag) => tag === 'ui-segmented-control' || tag === 'ui-select'
      ? new ValuePart(doc, tag) : new Stub(doc, tag),
    importNode: (node) => node,
    record(target, attributeName) {
      for (const observer of observers) observer.note(target, attributeName);
    },
    defaultView: {
      DOMParser: class {
        parseFromString(markup) {
          const body = doc.createElement('body');
          const stack = [body];
          for (const [, tag, attrs, closing, text] of markup.matchAll(/<([\w-]+)([^>]*)>|<\/([\w-]+)>|([^<]+)/g)) {
            if (closing) stack.pop();
            else if (tag) {
              const child = doc.createElement(tag);
              for (const [, name, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) child.setAttribute(name, value);
              stack.at(-1).append(child);
              stack.push(child);
            } else if (text.trim()) stack.at(-1).textContent = text;
          }
          return { body: { firstElementChild: body.children[0] } };
        }
      },
      MutationObserver: class {
        records = []; targets = [];
        constructor(callback) { this.callback = callback; observers.add(this); }
        observe(target, options) { this.targets.push([target, options]); }
        note(target, attributeName) {
          const hit = this.targets.some(([node, { childList, attributeFilter }]) => node === target
            && (attributeName === undefined ? childList : attributeFilter?.includes(attributeName)));
          if (!hit) return;
          if (!this.records.length) queueMicrotask(() => this.records.length && this.callback(this.takeRecords()));
          this.records.push({ target, attributeName });
        }
        takeRecords() { return this.records.splice(0); }
        disconnect() { this.targets = []; this.records = []; }
      },
    },
  };
  const body = doc.createElement('body');
  const editor = new Editor(doc);
  body.append(editor);
  const view = mountViewport(/** @type {any} */ (editor), options);
  const [popover, status] = body.children[0].children, tools = popover.children[1].children[1];
  const [{ children: [, width] }, { children: [, guides] }, stress] = tools.children;
  const stressSelect = stress.querySelector('ui-select');
  assert.ok(width instanceof ValuePart);
  assert.ok(stressSelect instanceof ValuePart);
  const grid = (node) => node.children.find((child) => child.dataset.slot === 'agility-grid-guides');
  const blocks = (node) => node.children.filter((child) => child.dataset.slot === 'agility-block');
  return { editor, canvas: editor.canvas, view, width, guides, stressSelect, status, body,
    grid, blocks };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('maps each bar width to its frame and refuses any other width', () => {
  assert.deepEqual(VIEWPORT_WIDTHS.map(frameForWidth), ['compact', 'compact', 'wide', 'wide', 'wide']);
  for (const bad of [767, 0, -375, 1280.5, NaN, Infinity, '375', null, undefined, [375]]) {
    assert.equal(frameForWidth(bad), null, String(bad));
  }
});

test('a bar width sets the editor frame and shows the canvas at that many pixels', async () => {
  const { editor, canvas, view, width, status, body, blocks } = setup();
  assert.equal(body.children[0], view.bar);
  assert.equal(editor.children[1], view.preview);
  assert.deepEqual(width.children.slice(1).map((item) => Number(item.getAttribute('value'))), VIEWPORT_WIDTHS);
  assert.equal(view.state.width, 1280);
  assert.equal(canvas.style.inlineSize, '1280px');
  assert.equal(editor.style.overflowX, 'auto');
  for (const value of VIEWPORT_WIDTHS) {
    width.choose(String(value));
    await flush();
    const frame = value < 768 ? 'compact' : 'wide';
    assert.equal(editor.frame, frame);
    assert.equal(canvas.dataset.frame, frame);
    assert.equal(canvas.dataset.cols, frame === 'wide' ? '24' : '8');
    assert.equal(canvas.style.inlineSize, `${value}px`);
    assert.equal(canvas.dataset.viewport, String(value));
    assert.equal(blocks(canvas).length, 4);
    assert.equal(width.value, String(value));
    assert.equal(status.textContent, `${value} px · ${frame === 'wide' ? 'Wide' : 'Compact'}`);
  }
});

test('refuses a bad width, guide state or stress mode and keeps the last good state', async () => {
  const { editor, canvas, view, width, stressSelect } = setup({ width: 430 });
  assert.equal(editor.frame, 'compact');
  const before = view.state;
  for (const bad of [767, '768', NaN, null]) assert.equal(view.setWidth(bad), false);
  for (const bad of ['true', 1, null]) assert.equal(view.setGuides(bad), false);
  for (const bad of ['missing-fields', '__proto__', 'toString', '', null]) assert.equal(view.setStress(bad), false);
  width.choose('600');
  stressSelect.choose('toString');
  await flush();
  assert.deepEqual(view.state, before);
  assert.equal(editor.frame, 'compact');
  assert.equal(canvas.style.inlineSize, '430px');
  assert.equal(setup({ width: 767 }).view.state.width, 1280);
});

test('the guides toggle paints the column overlay and keeps it through re-renders', async () => {
  const { editor, canvas, view, guides, grid } = setup();
  assert.equal(grid(canvas), undefined);
  guides.value = 'on';
  await flush();
  assert.equal(view.state.showGuides, true);
  assert.equal(guides.value, 'on');
  assert.equal(grid(canvas).dataset.cols, '24');
  assert.equal(grid(canvas).children.length, 24);
  assert.equal(grid(canvas).getAttribute('aria-hidden'), 'true');

  view.setWidth(375);
  assert.equal(grid(canvas).dataset.cols, '8');
  editor.render();
  assert.equal(grid(canvas), undefined);
  await flush();
  assert.equal(grid(canvas).dataset.cols, '8');
  assert.equal(canvas.children.filter((child) => child.dataset.slot === 'agility-grid-guides').length, 1);

  guides.value = 'off';
  await flush();
  assert.equal(view.state.showGuides, false);
  assert.equal(guides.value, 'off');
  assert.equal(grid(canvas), undefined);
});

test('copy stress swaps in a read-only stressed copy at the same width and frame, then back', async () => {
  const { editor, canvas, view, stressSelect, status, blocks, grid } = setup({ width: 375 });
  view.setGuides(true);
  stressSelect.choose('rtl');
  await flush();
  const { preview } = view;
  assert.equal(view.state.stress, 'rtl');
  assert.equal(canvas.hidden, true);
  assert.equal(canvas.style.display, 'none');
  assert.equal(grid(canvas), undefined);
  assert.deepEqual([preview.hidden, preview.inert, preview.getAttribute('aria-label'), preview.dir,
    preview.dataset.frame, preview.style.inlineSize],
  [false, false, 'Preview with test text', 'rtl', 'compact', '375px']);
  assert.equal(grid(preview).dataset.cols, '8');
  assert.match(blocks(preview)[0].textContent, /\p{Script=Arabic}/u);
  assert.equal(editor.section.blocks[0].heading, 'Welcome');
  assert.equal(status.textContent, '375 px · Compact · Preview with right-to-left text · Read-only');

  editor.section.blocks[0].heading = 'Changed';
  view.setStress('heading-3x');
  assert.equal(preview.dir, 'ltr');
  assert.match(blocks(preview)[0].textContent, /^Changed Changed Chang$/);
  editor.section.blocks[0].heading = 'Again';
  editor.render();
  await flush();
  assert.match(blocks(preview)[0].textContent, /^Again Again Aga$/);

  view.setStress('off');
  assert.equal(canvas.hidden, false);
  assert.equal(canvas.style.display, '');
  assert.equal(preview.hidden, true);
  assert.equal(preview.children.length, 0);
  assert.equal(grid(canvas).dataset.cols, '8');
});

test('follows a frame the editor picks itself, and destroy restores the canvas', async () => {
  const { editor, canvas, view, status, body, grid } = setup();
  view.setGuides(true);
  editor.frame = 'compact';
  await flush();
  assert.equal(view.state.width, 375);
  assert.equal(canvas.style.inlineSize, '375px');
  assert.equal(status.textContent, '375 px · Compact');
  editor.frame = 'print';
  await flush();
  assert.equal(view.state.width, 1280);
  assert.equal(editor.frame, 'print');

  view.destroy();
  assert.equal(body.children.includes(view.bar), false);
  assert.equal(editor.children.includes(view.preview), false);
  assert.equal(grid(canvas), undefined);
  assert.equal(canvas.style.inlineSize, '');
  assert.equal(canvas.dataset.viewport, undefined);
  assert.equal(editor.style.overflowX, '');
  editor.frame = 'compact';
  await flush();
  assert.equal(view.state.width, 1280);
});
