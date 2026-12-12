import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { createAgentSync } from '../core/agent-sync.js';
import { openChrome } from './chrome-test.mjs';
import { createHistoryPanel } from './history-panel.js';

class Element extends EventTarget {
  attributes = new Map();
  /** @type {Element[]} */ children = [];
  dataset = {};
  hidden = false;
  title = '';
  text = '';

  constructor(tag) {
    super();
    this.tag = tag;
  }

  setAttribute(key, value) { this.attributes.set(key, String(value)); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  hasAttribute(key) { return this.attributes.has(key); }
  toggleAttribute(key, enabled) {
    if (enabled) this.setAttribute(key, '');
    else this.attributes.delete(key);
  }

  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) {
    this.text = value;
    this.replaceChildren();
  }

  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  contains(node) { return this === node || this.children.some((child) => child.contains(node)); }
}

/** @param {Element} node @returns {Element[]} */
const descendants = (node) => [node, ...node.children.flatMap(descendants)];
/** @param {...Element} hosts */
function press(...hosts) {
  for (const host of hosts) host.children[0].dispatchEvent(new Event('click'));
}
/** @param {Element} row */
const current = (row) => row.getAttribute('aria-current');
/** @param {Element} host @param {boolean} value */
function expectDisabled(host, value) {
  equal(host.hasAttribute('disabled'), value);
  equal(host.children[0].hasAttribute('data-disabled'), value);
}

/** @param {...Element} controls */
function pressDisabled(...controls) {
  for (const control of controls) {
    expectDisabled(control, true);
    press(control);
  }
}

const doc = /** @type {Document} */ (/** @type {unknown} */ ({ createElement: (tag) => new Element(tag) }));

/** @param {Parameters<typeof createHistoryPanel>[1]} [options] */
function mount(options) {
  const calls = [];
  const result = createHistoryPanel(doc, options ?? {
    onUndo: () => calls.push('undo'),
    onRedo: () => calls.push('redo'),
    onRestore: (request) => calls.push(request),
  });
  const panel = /** @type {Element} */ (/** @type {unknown} */ (result.panel));
  const [toolbar, empty, timeline, preview, restore] = panel.children;
  const button = (name) => descendants(timeline).find((el) => el.getAttribute('aria-label') === name);
  const [undo, redo] = toolbar.children;
  return { panel, sync: result.sync, calls, button, toolbar, timeline, empty, preview, undo, redo, restore };
}

const latest = { rev: 'r3', label: 'Moved block', actor: 'person' };
const middle = { rev: 'r2', label: 'Aligned cards', actor: 'layout-agent' };
const oldest = { rev: 'r1', label: 'Added section', actor: 'person' };
const future = { rev: 'r4', label: 'Renamed section', actor: 'person' };
const oldestLabel = 'Added section';
const state = { undoSteps: [latest, middle, oldest], redoSteps: [future], currentRev: latest.rev };
const request = (targetRev, stepIndex, revertedCount) => ({ targetRev, stepIndex, revertedCount });

test('renders a named toolbar and resets to empty', () => {
  const p = mount();
  equal(p.panel.dataset.slot, 'agility-history-panel');
  equal(p.panel.getAttribute('aria-label'), 'History');
  equal(p.toolbar.getAttribute('aria-label'), 'History actions');
  equal(p.toolbar.dataset.slot, 'toolbar');
  equal(p.toolbar.tag, 'ui-toolbar');
  deepEqual(p.toolbar.children.map(({ tag, children, attributes }) => [
    tag, attributes.get('aria-label'), children[0].dataset.slot,
  ]), ['Undo', 'Redo'].map((label) => ['ui-toolbar-button', label, 'toolbar-button']));
  const expectEmpty = () => {
    equal(p.empty.textContent, 'No edits yet.');
    equal(p.empty.hidden, false);
    equal(p.timeline.hidden, true);
    equal(p.preview.textContent, '');
    pressDisabled(p.undo, p.redo, p.restore);
    deepEqual(p.calls, []);
  };
  expectEmpty();
  p.sync(state);
  press(p.button(oldestLabel));
  p.sync();
  expectEmpty();
});

test('BarkUI roves focus between Undo and disabled Redo', { skip: !findChrome() }, async (t) => {
  const { toolbar, sync } = mount();
  sync({ undoSteps: [latest] });
  const { evaluate, send } = await openChrome(t, ['toolbar']);
  const tree = JSON.stringify(toolbar, (_, value) => value instanceof Map ? [...value] : value);
  await evaluate(`customElements.whenDefined('ui-toolbar-button').then(() => {
    function render({ tag, attributes, dataset, text, children }) {
      const el = Object.assign(document.createElement(tag), { textContent: text });
      Object.assign(el.dataset, dataset);
      for (const [name, value] of attributes) el.setAttribute(name, value);
      el.append(...children.map(render));
      return el;
    }
    document.querySelector('main').append(render(${tree}));
  })`);
  const key = (key) => send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code: key });
  await key('Tab');
  equal(await evaluate('document.activeElement.textContent'), 'Undo');
  await key('ArrowRight');
  deepEqual(await evaluate(`[
    document.activeElement.textContent, document.activeElement.ariaDisabled,
    ...Array.from(document.querySelectorAll('[data-slot=toolbar-button]'), el => el.tabIndex)
  ]`), ['Redo', 'true', -1, 0]);
});

test('shows order, actors, and one current step', () => {
  const p = mount();
  const fartherRedo = { rev: 'r5', label: 'Moved section', actor: 'layout-agent' };
  p.sync({ ...state, redoSteps: [future, fartherRedo] });
  equal(p.empty.hidden, true);
  equal(p.timeline.hidden, false);
  deepEqual(p.timeline.children.map((row) => row.textContent), [
    'Moved section · Agent layout-agent · Undone',
    'Renamed section · Undone',
    'Moved block · Current revision',
    'Aligned cards · Agent layout-agent',
    oldestLabel,
  ]);
  deepEqual(p.timeline.children.map(current), [null, null, 'step', null, null]);
  const elements = descendants(p.panel);
  for (const part of elements.filter((el) => el.tag.startsWith('ui-'))) {
    ok(part.getAttribute('aria-label'));
    if (part.tag === 'ui-button') equal(part.children[0].dataset.slot, 'button');
  }
});

test('names the Undo and Redo actions and respects locks', () => {
  const p = mount();
  for (const lock of [{}, { busy: true }, { readOnly: true }]) {
    p.sync({ ...state, ...lock });
    equal(p.undo.children[0].title, 'Undo: move block');
    equal(p.redo.children[0].title, 'Redo: rename section');
    for (const control of [p.undo, p.redo]) expectDisabled(control, Boolean(lock.busy || lock.readOnly));
    press(p.undo, p.redo);
  }
  deepEqual(p.calls, ['undo', 'redo']);
});

test('confirms a fenced agent restore after a human edit', () => {
  const before = { _rev: 'original', text: 'Draft' };
  const after = { _rev: 'edited', text: 'Ready' };
  const human = { _rev: 'human', text: 'Published', note: 'Keep me' };
  const agent = createAgentSync(before);
  const record = (before, after, actor) => deepEqual(agent.record({
    rev: after._rev, prevRev: before._rev, actor, label: 'Updated heading', before, after, fields: ['text'],
  }), { ok: true });
  record(before, after, 'copy-agent');
  const p = mount();
  const label = 'Updated heading · Agent copy-agent';
  p.sync({ undoSteps: agent.steps(), currentRev: agent.rev });
  equal(p.timeline.children[0].textContent, `${label} · Current revision`);

  record(after, human, 'person');
  const offer = agent.previewUndo();
  ok('restoreOffer' in offer);
  const { restoreOffer } = offer;
  const view = { undoSteps: agent.steps(), currentRev: agent.rev, restoreOffer };
  p.sync(view);
  deepEqual(p.timeline.children.map(current), ['step', null]);
  equal(p.undo.children[0].title, 'Undo: copy-agent');
  press(p.button(label));
  match(p.preview.textContent, /before “Updated heading”.*revert 1 recorded edit\. Your changes that will be lost/);
  deepEqual(p.preview.children[1].children.map((item) => item.textContent), [
    'text changes from "Published" to "Draft"', 'note changes from "Keep me" to (absent)',
  ]);
  p.sync({ ...view, currentRev: 'newer' });
  equal(p.button(label), undefined);
  equal(p.preview.textContent, '');
  expectDisabled(p.restore, true);
  p.sync(view);
  press(p.button(label), p.restore);
  deepEqual(p.calls, [{ ...request(before._rev, 0, 1), losses: restoreOffer.lostHumanEdits }]);
  deepEqual(agent.applyRestore({ ...p.calls[0], ifRev: view.currentRev, rev: 'restored' }), { ok: true });
  deepEqual(agent.snapshot, { ...before, _rev: 'restored' });
});

test('counts newer edits and tracks picks with identical labels', () => {
  const p = mount();
  const view = { ...state, undoSteps: [latest, middle, { ...middle, rev: oldest.rev }] };
  p.sync(view);
  const [first, second] = p.timeline.children.slice(-2).map((row) => row.children[0]);
  const expectSelected = (...selected) => [first, second].forEach(({ children: [slot] }, i) => {
    equal(slot.getAttribute('aria-pressed'), String(selected[i]));
    equal(slot.hasAttribute('data-selected'), selected[i]);
  });
  expectSelected(false, false);
  equal(p.restore.children[0].title, 'Select an earlier revision to restore');
  expectDisabled(p.restore, true);
  press(first);
  expectSelected(true, false);
  match(p.preview.textContent, /1 newer edit\./);
  expectDisabled(p.restore, false);
  deepEqual(p.calls, []);
  press(p.restore, p.restore);
  deepEqual(p.calls, [request('r2', 1, 1)]);
  equal(p.preview.textContent, '');
  expectSelected(false, false);
  press(first, second);
  expectSelected(false, true);
  match(p.preview.textContent, /2 newer edits\./);
  p.sync({ ...view, undoSteps: view.undoSteps.map((step) => ({ ...step })) });
  expectDisabled(p.restore, false);
  press(p.restore);
  deepEqual(p.calls.at(-1), request('r1', 2, 2));
});

test('blocks restore controls without a writable revision or callback', () => {
  for (const lock of [{ busy: true }, { readOnly: true }, { currentRev: '' }, null]) {
    const p = mount(lock ? undefined : { onUndo() {} }); // no Restore callback
    p.sync(state);
    p.sync({ ...state, ...lock });
    pressDisabled(p.button(oldestLabel), p.restore);
    equal(p.preview.textContent, '');
    deepEqual(p.calls, []);
  }
});

test('clears stale previews and ignores detached rows', () => {
  const p = mount();
  for (const change of [{ currentRev: 'fresh-head' }, { undoSteps: [latest, oldest] }]) {
    p.sync(state);
    const original = p.button(oldestLabel);
    press(original);
    p.sync({ ...state, ...change });
    equal(p.preview.textContent, '');
    press(original);
    pressDisabled(p.restore);
  }
  deepEqual(p.calls, []);
  press(p.button(oldestLabel), p.restore);
  deepEqual(p.calls, [request('r1', 1, 1)]);
});

test('marks the explicit current revision and the base', () => {
  const p = mount();
  p.sync({ ...state, currentRev: middle.rev });
  match(p.timeline.children.find((row) => current(row) === 'step').textContent, /Aligned cards/);
  equal(p.button('Moved block'), undefined);
  press(p.button(oldestLabel), p.restore);
  deepEqual(p.calls, [request('r1', 2, 1)]);

  p.sync({ redoSteps: [oldest, middle, latest], currentRev: 'base' });
  equal(current(p.timeline.children.at(-1)), 'step');
  equal(p.empty.hidden, true);
  expectDisabled(p.undo, true);
  expectDisabled(p.redo, false);
  expectDisabled(p.restore, true);
});

test('handles sparse fields and preserves original indices', () => {
  const p = mount();
  const label = '<em>Literal heading</em>';
  const undoSteps = [latest, null, { label: ' ', actor: ' ' }, , { ...oldest, label }];
  p.sync({ currentRev: latest.rev, undoSteps, redoSteps: [null, , undefined] });
  deepEqual(p.timeline.children.map((row) => row.textContent), [
    'Moved block · Current revision', 'Edit', label,
  ]);
  equal(p.button('Edit'), undefined);
  expectDisabled(p.redo, true);
  press(p.button(label));
  match(p.preview.textContent, /2 newer edits/);
  press(p.restore);
  deepEqual(p.calls, [request('r1', 4, 2)]);
});
