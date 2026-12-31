import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorkspaceDock } from './workspace-dock.js';

class Element extends EventTarget {
  attributes = new Map();
  dataset = {};
  /** @type {Element[]} */ children = [];
  textContent = '';
  id = '';

  /** @param {string} tag @param {{ activeElement: Element | null }} doc */
  constructor(tag, doc) {
    super();
    this.tag = tag;
    this.doc = doc;
  }

  setAttribute(key, value) { this.attributes.set(key, String(value)); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  hasAttribute(key) { return this.attributes.has(key); }
  toggleAttribute(key, on) { if (on) this.setAttribute(key, ''); else this.attributes.delete(key); }
  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(on) { this.toggleAttribute('hidden', on); }
  append(...children) { this.children.push(...children); }
  contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  focus() { this.doc.activeElement = this; }
}

function fixture() {
  const doc = {
    /** @type {Element | null} */ activeElement: null,
    createElement: (tag) => new Element(tag, doc),
  };
  const tabs = [
    { id: 'content', label: 'Content', panel: doc.createElement('div') },
    { id: 'layout', label: 'Layout', panel: doc.createElement('div'), badge: 0 },
    { id: 'proof', label: 'Proof', panel: doc.createElement('div'), badge: 'Needs review' },
  ];
  const changes = [];
  function build(activeTab = 'layout', entries = tabs) {
    const { dock, sync } = createWorkspaceDock(/** @type {Document} */ (/** @type {unknown} */ (doc)), {
      tabs: /** @type {Parameters<typeof createWorkspaceDock>[1]['tabs']} */ (/** @type {unknown} */ (entries)),
      activeTab,
      onTabChange: (id) => changes.push(id),
    });
    return { dock: /** @type {Element} */ (/** @type {unknown} */ (dock)), sync };
  }
  return { doc, tabs, changes, build };
}

test('workspace dock matches the BarkUI tab, list, indicator and panel slots', () => {
  const { tabs, build } = fixture();
  const { dock } = build();
  const [toggle, tabset] = dock.children;
  const [list, ...panels] = tabset.children;
  assert.equal(dock.getAttribute('aria-label'), 'Inspector');
  assert.equal(tabset.tag, 'ui-tabs');
  assert.equal(tabset.getAttribute('aria-label'), 'Inspector tabs');
  assert.equal(tabset.dataset.slot, 'tabs');
  assert.equal(tabset.getAttribute('value'), 'layout');
  assert.equal(toggle.tag, 'ui-button');
  assert.equal(toggle.children[0].getAttribute('aria-controls'), tabset.id);
  assert.equal(list.tag, 'ui-tabs-list');
  assert.equal(list.getAttribute('aria-label'), 'Inspector tabs');
  assert.equal(list.dataset.slot, 'tabs-list');
  assert.equal(list.children.at(-1).tag, 'ui-tabs-indicator');
  assert.equal(list.children.at(-1).dataset.slot, 'tabs-indicator');
  for (const [index, { id, label, panel }] of tabs.entries()) {
    const tab = list.children[index];
    const host = panels[index];
    assert.equal(tab.tag, 'ui-tabs-tab');
    assert.equal(tab.getAttribute('value'), id);
    assert.equal(tab.children[0].dataset.slot, 'tabs-tab');
    assert.equal(tab.children[0].children[0].textContent, label);
    assert.equal(host.tag, 'ui-tabs-panel');
    assert.equal(host.getAttribute('value'), id);
    assert.equal(host.dataset.slot, 'tabs-panel');
    assert.equal(host.hasAttribute('keep-mounted'), true);
    assert.equal(host.hidden, id !== 'layout');
    assert.equal(host.children[0], panel);
  }
});

test('workspace dock applies partial selection and badge updates without replacing panels', () => {
  const { tabs, changes, build } = fixture();
  const { dock, sync } = build();
  const [, tabset] = dock.children;
  const [list, ...panels] = tabset.children;
  const counts = list.children.slice(0, -1).map((tab) => tab.children[0].children[1]);
  assert.deepEqual(counts.map((count) => count.hidden), [true, false, false]);
  assert.deepEqual(counts.map((count) => count.textContent), ['', ' (0)', ' (Needs review)']);

  tabs[1].panel.textContent = 'Unsubmitted draft';
  sync({ activeTab: 'proof', badges: { content: 3, layout: null, outside: 2 } });
  sync({ activeTab: 'missing' });
  assert.equal(tabset.getAttribute('value'), 'proof');
  assert.deepEqual(panels.map((panel) => panel.hidden), [true, true, false]);
  assert.deepEqual(counts.map((count) => count.textContent), [' (3)', '', ' (Needs review)']);
  assert.deepEqual(counts.map((count) => count.hidden), [false, true, false]);
  sync({ activeTab: 'layout', badges: { proof: '' } });
  assert.deepEqual(tabset.children.slice(1), panels);
  assert.deepEqual(panels.map((panel) => panel.children[0]), tabs.map(({ panel }) => panel));
  assert.equal(panels[1].children[0].textContent, 'Unsubmitted draft');
  assert.equal(counts[2].hidden, true);
  assert.deepEqual(changes, []);
});

test('workspace dock calls the host for BarkUI selections and uses the upgraded value property', () => {
  const { changes, build } = fixture();
  const { dock, sync } = build();
  const [, tabset] = dock.children;
  let value = 'layout';
  let writes = 0;
  Object.defineProperty(tabset, 'value', {
    get: () => value,
    set: (next) => { value = next; writes++; },
  });
  const emit = (next) => tabset.dispatchEvent(new CustomEvent('valuechange', { detail: { value: next } }));
  emit('proof');
  emit('missing');
  emit(null);
  sync({ activeTab: 'content' });
  sync({ activeTab: 'content' });
  assert.equal(value, 'content');
  assert.equal(writes, 1);
  assert.deepEqual(changes, ['proof']);
});

test('workspace dock moves focus to its toggle when collapsing and retains the selected panel', () => {
  const { doc, tabs, build } = fixture();
  const { dock, sync } = build();
  const [toggle, tabset] = dock.children;
  const target = toggle.children[0];
  const layout = tabset.children[2];
  assert.equal(toggle.getAttribute('aria-label'), 'Hide inspector');
  assert.equal(target.getAttribute('aria-expanded'), 'true');
  tabs[1].panel.focus();
  sync({ collapsed: true });
  assert.equal(doc.activeElement, target);
  assert.equal(tabset.hidden, true);
  assert.equal(target.getAttribute('aria-expanded'), 'false');
  assert.equal(toggle.getAttribute('aria-label'), 'Show inspector');
  assert.equal(target.textContent, 'Show inspector');
  target.dispatchEvent(new Event('click'));
  assert.equal(tabset.hidden, false);
  assert.equal(toggle.getAttribute('aria-label'), 'Hide inspector');
  assert.equal(target.getAttribute('aria-expanded'), 'true');
  assert.equal(tabset.getAttribute('value'), 'layout');
  assert.equal(layout.hidden, false);
  assert.equal(layout.children[0], tabs[1].panel);
  target.dispatchEvent(new Event('click'));
  assert.equal(tabset.hidden, true);
});

test('workspace dock falls back to the first tab and supports multiple or empty docks', () => {
  const first = fixture().build('missing').dock;
  const second = fixture().build('missing').dock;
  const empty = fixture().build(undefined, []);
  assert.equal(first.children[1].getAttribute('value'), 'content');
  assert.notEqual(first.children[1].id, second.children[1].id);
  assert.equal(empty.dock.children[0].hasAttribute('disabled'), true);
  assert.equal(empty.dock.children[1].getAttribute('value'), null);
  empty.sync({ activeTab: 'layout', badges: { layout: 1 } });
  assert.equal(empty.dock.children[1].getAttribute('value'), null);
});

test('workspace dock rejects duplicate tab values', () => {
  const { tabs, build } = fixture();
  assert.throws(() => build('content', [tabs[0], { ...tabs[1], id: 'content' }]), RangeError);
  assert.throws(() => build('', [{ ...tabs[0], id: '' }]), RangeError);
});
