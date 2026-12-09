import { deepEqual, doesNotThrow, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mountTuiPreview, showTuiPreview } from './tui-preview-toggle.js';

// A small DOM: enough tree, attributes and events for the toggle, the button and the panel it builds.
class MockElement extends EventTarget {
  attrs = new Map();
  /** @type {MockElement[]} */ children = [];
  /** @type {MockElement | null} */ parentNode = null;
  dataset = {};
  textContent = '';
  tabIndex = -1;
  hidden = false;
  title = '';
  className = '';
  constructor(tagName, ownerDocument) {
    super();
    this.tagName = tagName;
    this.localName = tagName;
    this.ownerDocument = ownerDocument;
  }
  get id() { return this.getAttribute('id') ?? ''; }
  set id(value) { this.setAttribute('id', value); }
  setAttribute(key, value) { this.attrs.set(key, String(value)); }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  hasAttribute(key) { return this.attrs.has(key); }
  focus() { this.ownerDocument.activeElement = this; }
  removeAttribute(key) { this.attrs.delete(key); }
  toggleAttribute(key, enabled) {
    if (enabled) this.setAttribute(key, '');
    else this.attrs.delete(key);
  }
  get firstElementChild() { return this.children[0] ?? null; }
  get nextElementSibling() { return this.parentNode?.children[this.parentNode.children.indexOf(this) + 1] ?? null; }
  get isConnected() { return this.tagName === 'document' || Boolean(this.parentNode?.isConnected); }
  append(...nodes) {
    for (const node of nodes) {
      node.remove();
      node.parentNode = this;
      this.children.push(node);
    }
  }
  after(node) {
    node.remove();
    node.parentNode = this.parentNode;
    this.parentNode.children.splice(this.parentNode.children.indexOf(this) + 1, 0, node);
  }
  remove() {
    const parent = this.parentNode;
    if (parent) parent.children.splice(parent.children.indexOf(this), 1);
    this.parentNode = null;
  }
  querySelectorAll(selector) {
    const [, tag, attr, value] = /^([\w-]*)(?:\[([\w-]+)="([^"]*)"\])?$/.exec(selector);
    return this.children.flatMap((node) => [
      ...(!tag || node.tagName === tag) && (!attr || node.getAttribute(attr) === value) ? [node] : [],
      ...node.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

class MockParser {
  parseFromString(markup) {
    const body = new MockElement('body');
    const stack = [body];
    for (const token of markup.match(/<[^>]+>|[^<]+/g)) {
      const parent = stack.at(-1);
      if (token.startsWith('</')) stack.pop();
      else if (token.startsWith('<')) {
        const [, tag, attrs] = /^<([\w-]+)([^>]*)>$/.exec(token);
        const node = new MockElement(tag);
        for (const [, key, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) node.setAttribute(key, value);
        parent.append(node);
        stack.push(node);
      } else parent.textContent += token;
    }
    return { body };
  }
}

/**
 * A page with the editor's Reset control in a nav and an empty details row, typed loosely as the stand-in it is.
 * @param {{ parser?: any }} [options] @returns {any}
 */
function page({ parser = MockParser } = {}) {
  /** @type {any} */ const doc = {
    defaultView: { DOMParser: parser },
    createElement: (tag) => new MockElement(tag, doc),
    importNode(node) {
      node.remove();
      return node;
    },
    getElementById: (id) => doc.root.querySelector(`[id="${id}"]`),
    querySelector: (selector) => (selector === '.details' ? doc.details : null),
  };
  doc.root = new MockElement('document', doc);
  const nav = doc.createElement('nav');
  doc.reset = doc.createElement('ui-button');
  doc.reset.id = 'reset';
  doc.details = doc.createElement('div');
  nav.append(doc.reset);
  doc.root.append(nav, doc.details);
  return doc;
}

const section = (heading) => ({
  id: 'story', type: 'section', layout: { mode: 'place' },
  blocks: [
    { id: 'title', type: 'heading', heading, level: 1 },
    { id: 'intro', type: 'paragraph', text: 'Plain words about the trail.' },
  ],
});

function view(doc) {
  const toggle = doc.root.querySelector('ui-button[aria-label="Terminal preview"]');
  const slot = toggle?.firstElementChild;
  const region = doc.root.querySelector('[id="tui-preview"]');
  const panel = region?.querySelector('section[data-slot="agility-tui-preview-panel"]');
  return {
    toggle, slot, region, panel,
    click: () => slot.dispatchEvent(new Event('click')),
    frame: () => panel?.querySelector('pre').textContent ?? null,
    note: () => region.children[1].textContent,
    state: () => ({ expanded: slot.getAttribute('aria-expanded'), controls: slot.getAttribute('aria-controls'),
      hidden: region.hidden, built: !!region.querySelector('section[data-slot="agility-tui-preview-panel"]') }),
  };
}

test('mounts one collapsed, named toggle after Reset and builds nothing until opened', () => {
  const doc = page();
  showTuiPreview(section('Saved'), doc);
  showTuiPreview(section('Saved'), doc);
  const v = view(doc);
  equal(doc.root.querySelectorAll('ui-button[aria-label="Terminal preview"]').length, 1);
  equal(doc.reset.nextElementSibling, v.toggle);
  equal(doc.details.children.at(-1), v.region);
  deepEqual(v.state(), { expanded: 'false', controls: 'tui-preview', hidden: true, built: false });
  equal(v.toggle.hasAttribute('disabled'), false);
  equal(v.slot.textContent, 'Terminal preview');
  equal(v.slot.title, 'Show or hide a read-only terminal preview of the saved page');
  equal(v.region.localName, 'section');
  equal(v.region.getAttribute('aria-labelledby'), 'tui-preview-heading');
  equal(v.region.children[0].id, 'tui-preview-heading');
  equal(v.region.children[0].textContent, 'Terminal preview');
  equal(v.region.children[1].getAttribute('role'), 'status');
  equal(v.note(), '');
});

test('opens on the last synced section as one region named by its heading, with no selection hook', () => {
  const doc = page();
  showTuiPreview(section('First'), doc);
  showTuiPreview(section('Saved'), doc);
  const v = view(doc);
  v.click();
  equal(doc.activeElement, v.region.children[0]);
  const { panel } = view(doc);
  deepEqual(v.state(), { expanded: 'true', controls: 'tui-preview', hidden: false, built: true });
  equal(panel.hidden, false);
  equal(panel.hasAttribute('aria-label'), false, 'the heading names the region; the panel adds no second name');
  equal(doc.root.querySelectorAll('[aria-label="Terminal preview"]').length, 1, 'only the toggle carries the name');
  match(view(doc).frame(), /Saved/);
  ok(!/First/.test(view(doc).frame()));
  equal(panel.querySelector('p[role="status"]').textContent, 'Keyboard order looks good. Terminal layout looks good.');
  deepEqual(panel.querySelectorAll('ui-button').map((b) => b.getAttribute('aria-label')),
    ['Previous block', 'Next block']);
  doesNotThrow(() => panel.querySelector('ui-button[aria-label="Next block"]').firstElementChild
    .dispatchEvent(new Event('click')));
  equal(v.note(), '');
  v.click();
  deepEqual(v.state(), { expanded: 'false', controls: 'tui-preview', hidden: true, built: true });
});

test('follows synced sections only, never later edits to the object it was given', () => {
  const doc = page();
  const draft = section('Accepted');
  showTuiPreview(draft, doc);
  draft.blocks[0].heading = 'Unsaved';
  const v = view(doc);
  v.click();
  match(view(doc).frame(), /Accepted/);
  draft.blocks[0].heading = 'Still unsaved';
  v.click();
  v.click();
  match(view(doc).frame(), /Accepted/);
  ok(!/nsaved/.test(view(doc).frame()));
  v.click();
  showTuiPreview(section('Reset'), doc);
  deepEqual([v.region.hidden, v.slot.getAttribute('aria-expanded')], [true, 'false']);
  v.click();
  match(view(doc).frame(), /Reset/);
  ok(!/Accepted/.test(view(doc).frame()));
  showTuiPreview(section('Saved while open'), doc);
  match(view(doc).frame(), /Saved while open/);
});

test('a section it cannot copy shows a note and never throws into the caller', () => {
  const doc = page();
  showTuiPreview(section('Before'), doc);
  const v = view(doc);
  v.click();
  doesNotThrow(() => showTuiPreview({ ...section('Broken'), read() {} }, doc));
  const { panel } = view(doc);
  equal(v.note(), 'Could not build the terminal preview for the saved page.');
  equal(panel.hidden, true);
  equal(view(doc).frame(), '', 'the failed section leaves no stale frame behind');
  showTuiPreview(section('Recovered'), doc);
  equal(v.note(), '');
  equal(panel.hidden, false);
  match(view(doc).frame(), /Recovered/);
});

test('a panel that cannot be built shows a note and never throws into the caller', () => {
  const doc = page({ parser: class { parseFromString() { throw new Error('no parser'); } } });
  const mount = mountTuiPreview(doc.reset, doc.details);
  doesNotThrow(() => mount.sync(section('Saved')));
  const v = view(doc);
  doesNotThrow(() => v.click());
  deepEqual(v.state(), { expanded: 'true', controls: 'tui-preview', hidden: false, built: false });
  equal(v.note(), 'Could not build the terminal preview for the saved page.');
  doesNotThrow(() => mount.sync(section('Again')));
  equal(v.note(), 'Could not build the terminal preview for the saved page.');
});

test('a page without Reset or the details row gets no preview and no error', () => {
  const doc = page();
  doc.reset.remove();
  doesNotThrow(() => showTuiPreview(section('Saved'), doc));
  equal(doc.root.querySelector('ui-button[aria-label="Terminal preview"]'), null);
  equal(doc.details.children.length, 0);
});
