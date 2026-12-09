import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHELL_PROFILES } from '../core/shell-profile.js';
import { createTasteJournal, recordTasteIteration } from '../history/taste-journal.js';
import { TASTE_PRESETS } from '../ops/taste-presets.js';
import { createSurfaceBar } from './surface-bar.js';

/** @template T @param {T} data @returns {T} */
function freeze(data) {
  if (data && typeof data === 'object') Object.values(Object.freeze(data)).forEach(freeze);
  return data;
}

class Element extends EventTarget {
  attrs = new Map();
  dataset = {};
  /** @type {Element[]} */ children = [];
  text = '';
  textWrites = 0;

  constructor(tag) {
    super();
    this.tag = tag;
  }

  get textContent() { return this.text; }
  set textContent(value) { this.text = value; this.textWrites++; }
  get firstElementChild() { return this.children[0]; }
  setAttribute(name, value) { this.attrs.set(name, value); }
  getAttribute(name) { return this.attrs.get(name) ?? null; }
  hasAttribute(name) { return this.attrs.has(name); }
  removeAttribute(name) { this.attrs.delete(name); }
  toggleAttribute(name, enabled) {
    if (enabled) this.setAttribute(name, '');
    else this.removeAttribute(name);
  }
  append(...children) { this.children.push(...children); }
}

// BarkUI emits before its value changes and refuses writes to disabled controls or items.
class ValueControl extends Element {
  #value = null;
  open = false;
  close() { this.open = false; }
  get value() { return this.#value; }
  set value(value) {
    const item = this.children.find((child) => child.getAttribute('value') === value);
    if (!this.hasAttribute('disabled') && !item?.hasAttribute('disabled')) this.#value = value;
  }
  propose(value, commit = true) {
    const event = new CustomEvent('valuechange', { cancelable: true, detail: { value } });
    if (this.dispatchEvent(event) && commit) this.value = value;
  }
}

/** @param {{ upgraded?: boolean, onPresetChange?: (value: string) => void }} [options] */
function mount({ upgraded = true, onPresetChange } = {}) {
  const createElement = (tag) => upgraded && ['ui-segmented-control', 'ui-select'].includes(tag)
    ? new ValueControl(tag) : new Element(tag);
  class DOMParser {
    parseFromString(markup, type) {
      assert.equal(type, 'text/html');
      const body = new Element('body');
      const stack = [body];
      for (const [token, closing, tag, attrs] of markup.matchAll(/<(\/?)([\w-]+)([^>]*)>/g)) {
        if (closing) {
          assert.equal(stack.pop().tag, tag, token);
          continue;
        }
        const child = createElement(tag);
        for (const [, name, value] of attrs.matchAll(/([\w-]+)="([^"]*)"/g)) child.setAttribute(name, value);
        stack.at(-1).append(child);
        stack.push(child);
      }
      assert.deepEqual(stack, [body]);
      return { body };
    }
  }
  const doc = /** @type {Document} */ (/** @type {unknown} */ ({
    createElement, defaultView: { DOMParser }, importNode: (element) => element,
  }));
  /** @type {string[][]} */ const calls = [];
  const { bar, sync } = createSurfaceBar(doc, {
    onSurfaceChange: (value) => calls.push(['surface', value]),
    onPresetChange: onPresetChange ?? ((value) => calls.push(['preset', value])),
  });
  const [control, select, status] = /** @type {[ValueControl, ValueControl, Element]} */ (
    /** @type {unknown} */ (bar.children)
  );
  const [indicator, ...items] = control.children;
  return { sync, control, select, status, indicator, items, calls };
}

test('builds named BarkUI controls with the supported surface IDs and preset labels', () => {
  const { control, select, status, indicator, items } = mount();
  assert.equal(control.tag, 'ui-segmented-control');
  assert.equal(control.getAttribute('aria-label'), 'Preview surface');
  assert.equal(indicator.tag, 'ui-segmented-control-indicator');
  assert.deepEqual(items.map((item) => item.getAttribute('value')), SHELL_PROFILES['page-builder'].previewTargets);
  assert.deepEqual(items.map((item) => item.tag), Array(3).fill('ui-segmented-control-item'));
  assert.deepEqual(items.map((item) => item.textContent), ['Web', 'Email', 'Terminal']);
  assert.equal(select.tag, 'ui-select');
  assert.equal(select.getAttribute('aria-label'), 'Style preset');
  const trigger = select.firstElementChild;
  assert.equal(trigger.tag, 'ui-select-trigger');
  assert.equal(trigger.firstElementChild.tag, 'button');
  assert.equal(trigger.firstElementChild.getAttribute('data-slot'), 'select-trigger');
  assert.equal(trigger.firstElementChild.getAttribute('aria-label'), 'Style preset');
  const options = /** @type {{ items: { value: string, label: string }[] }} */ (/** @type {unknown} */ (select)).items;
  assert.deepEqual(options.map(({ value }) => value), Object.keys(TASTE_PRESETS));
  assert.deepEqual(options.map(({ label }) => label), ['Editorial', 'Feature', 'Compact']);
  assert.equal(status.getAttribute('aria-live'), 'polite');
  assert.deepEqual([control.value, select.value], ['web', 'editorial']);
  assert.equal(status.textContent, 'Web preview. Standard layout.');
});

test('seeds values in attributes before BarkUI upgrades', () => {
  const { control, select, sync } = mount({ upgraded: false });
  sync({ surface: 'mail', preset: 'compact' });
  assert.equal(control.getAttribute('value'), 'email');
  assert.equal(select.getAttribute('value'), 'compact');
});

test('requests committed changes once and leaves the status to host sync', async () => {
  const { sync, control, select, status, calls } = mount();
  control.propose('tui');
  select.propose('feature');
  assert.deepEqual(calls, []);
  await Promise.resolve();
  assert.deepEqual(calls, [['surface', 'tui'], ['preset', 'feature']]);
  assert.equal(status.textContent, 'Web preview. Standard layout.');

  sync({ surface: 'tui', preset: 'feature' });
  control.propose('tui');
  select.propose('feature');
  await Promise.resolve();
  assert.equal(calls.length, 2);
  assert.equal(status.textContent, 'Terminal preview. Standard layout.');
});

test('a host can override the preset synchronously from the callback', async () => {
  const { sync, select } = mount({ onPresetChange: () => sync({ preset: 'compact' }) });
  select.propose('feature');
  assert.equal(select.value, 'feature');
  await Promise.resolve();
  assert.equal(select.value, 'compact');
});

test('ignores invalid, canceled, uncommitted, and superseded changes', async () => {
  const { sync, control, select, calls } = mount();
  control.propose('print');
  select.propose('constructor');
  await Promise.resolve();
  control.propose(null);
  select.propose('compact', false);
  await Promise.resolve();
  select.addEventListener('valuechange', (event) => event.preventDefault(), { once: true });
  select.propose('feature');
  await Promise.resolve();
  control.propose('tui');
  select.propose('compact');
  sync({ surface: 'web', preset: 'editorial' });
  await Promise.resolve();
  assert.deepEqual(calls, []);
  assert.deepEqual([control.value, select.value], ['web', 'editorial']);
});

test('availability and read-only changes lock requests while allowing host updates', async () => {
  const { sync, control, select, status, items, calls } = mount();
  sync({ surface: 'mail', availableSurfaces: ['web', 'mail'] });
  const disabledItems = () => items.map((item) => item.hasAttribute('disabled'));
  assert.deepEqual(disabledItems(), [false, false, true]);
  assert.equal(control.value, 'email');
  control.propose('tui');
  await Promise.resolve();
  assert.deepEqual(calls, []);

  select.open = true;
  sync({ surface: 'tui', preset: 'compact', availableSurfaces: ['web'], readOnly: true });
  assert.equal(control.hasAttribute('disabled'), true);
  assert.equal(select.hasAttribute('disabled'), true);
  assert.equal(select.open, false);
  assert.deepEqual([control.value, select.value], ['tui', 'compact']);
  assert.equal(status.textContent, 'Terminal preview is unavailable.');
  control.propose('web');
  select.propose('feature');
  await Promise.resolve();
  assert.deepEqual(calls, []);

  sync({ surface: 'mail', preset: 'feature', availableSurfaces: ['mail'], readOnly: true });
  assert.deepEqual([control.value, select.value], ['email', 'feature']);
  sync({ availableSurfaces: [] });
  assert.deepEqual(disabledItems(), [true, true, true]);
  assert.equal(control.hasAttribute('disabled'), true);
  assert.equal(select.hasAttribute('disabled'), true);
  assert.equal(status.textContent, 'No preview surfaces are available.');
  sync({ availableSurfaces: ['mail', 'tui'] });
  assert.deepEqual(disabledItems(), [true, false, false]);
  assert.equal(control.hasAttribute('disabled'), false);
  assert.equal(select.hasAttribute('disabled'), false);
  assert.equal(control.value, 'email');
  control.propose('tui');
  await Promise.resolve();
  assert.deepEqual(calls, [['surface', 'tui']]);
});

test('keeps the Email warning for sparse trees and incomplete siblings', () => {
  const { sync, status } = mount();
  const cards = { id: 'routes', type: 'cards' };
  const section = { id: 'story', blocks: [null, cards] };
  const doc = { sections: [undefined, {}, section, { id: 'pending', type: 'section' }] };
  const group = { id: 'group', type: 'group', blocks: [, undefined, cards] };
  const checkpoints = [{ sections: [{}, { blocks: [0, group] }] }, { chunks: [null, { nodes: [null] }] },
    { nodes: [null, {}] }];
  const data = freeze({ doc, checkpoints });
  const before = structuredClone(data);

  sync({ doc, surface: 'email' });
  assert.equal(status.textContent, 'Email preview. Standard layout. This preview shows Cards as read-only.');
  const writes = status.textWrites;
  sync({ doc: {}, section, surface: 'mail' });
  assert.equal(status.textWrites, writes);
  for (const checkpoint of checkpoints) {
    sync({ section, surface: 'mail', preview: Object.freeze({ sourceRev: 'rev-1', checkpoint }) });
    assert.equal(status.textWrites, writes);
  }
  assert.deepEqual(data, before);
  sync({ doc, surface: 'web' });
  assert.equal(status.textContent, 'Web preview. Standard layout.');
  sync({ doc: { sections: [{}] }, surface: 'tui' });
  assert.equal(status.textContent, 'Terminal preview. Standard layout.');
  sync(null);
  assert.equal(status.textContent, 'Web preview. Standard layout.');
});

const checkpoint = { blocks: [] };
const journal = createTasteJournal({ sourceRev: 'rev-1', surface: 'mail', checkpoint });

/** @param {unknown} candidate @param {string} [decision] */
function previewWith(candidate, decision = 'use-stage-2') {
  const taste = recordTasteIteration(journal, { basedOn: journal.head, id: 'layout', candidate,
    translation: { ok: true, violations: [] }, comparison: { decision } });
  return freeze({ sourceRev: journal.head.sourceRev, checkpoint, taste });
}

for (const saved of [checkpoint, null, { blocks: null }]) {
  test(`reports preview status with checkpoint ${JSON.stringify(saved)}`, () => {
    const { sync, status } = mount();
    const cards = { id: 'routes', type: 'cards' };
    const preview = { ...previewWith({ blocks: [null, cards] }), checkpoint: saved };
    const standard = 'Email preview. Standard layout.';
    function expect(change, message) {
      const input = freeze({ doc: { blocks: [cards] }, surface: 'mail', stage: 2, ...change });
      const before = structuredClone(input);
      sync(input);
      assert.equal(status.textContent, `${message} This preview shows Cards as read-only.`);
      assert.deepEqual(input, before);
      sync({ ...input, doc: undefined });
      assert.equal(status.textContent, message);
    }
    expect({ preview: { checkpoint: saved } }, `${standard} No styled layout is ready.`);
    expect({ stage: 1, preview }, standard);
    expect({ preview }, 'Email preview. Styled layout.');
    expect({ preview: { ...preview, sourceRev: 'rev-2' } }, `${standard} The styled layout is out of date.`);
    expect({ surface: 'tui', preview },
      'Terminal preview. Standard layout. The styled layout belongs to another preview.');
    const rejected = { ...previewWith(checkpoint, 'rollback-to-stage-1'), checkpoint: saved };
    expect({ preview: rejected }, `${standard} The styled layout did not pass review.`);
  });
}
