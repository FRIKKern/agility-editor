import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAgentSync } from '../core/agent-sync.js';
import { createStack } from '../history/stack.js';
import { createHistoryPanel } from './history-panel.js';

/** A small DOM fixture for the element, attribute and click behavior used by chrome. */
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
    this.children = [];
  }

  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  contains(node) { return this === node || this.children.some((child) => child.contains(node)); }
}

/** @param {Element} node @returns {Element[]} */
const descendants = (node) => [node, ...node.children.flatMap(descendants)];
/** @param {Element} host */
const press = (host) => host.children[0].dispatchEvent(new Event('click'));
/** @param {Element} host @param {boolean} value */
function expectDisabled(host, value) {
  assert.equal(host.hasAttribute('disabled'), value);
  assert.equal(host.children[0].hasAttribute('data-disabled'), value);
}

const doc = /** @type {Document} */ (/** @type {unknown} */ ({
  createElement: (tag) => new Element(tag),
}));

/** @param {Parameters<typeof createHistoryPanel>[1]} [options] */
function mount(options) {
  const calls = [];
  const result = createHistoryPanel(doc, options ?? {
    onUndo: () => calls.push('undo'),
    onRedo: () => calls.push('redo'),
    onRestore: (request) => calls.push(request),
  });
  const panel = /** @type {Element} */ (/** @type {unknown} */ (result.panel));
  const button = (name) => descendants(panel).find((el) => el.tag === 'ui-button'
    && el.getAttribute('aria-label') === name);
  const [toolbar, empty, timeline, preview, restore] = panel.children;
  const [undo, redo] = toolbar.children;
  return { panel, sync: result.sync, calls, button, toolbar, timeline, empty, preview, undo, redo, restore };
}

const latest = Object.freeze({ rev: 'r3', label: 'Moved block', actor: 'person' });
const middle = Object.freeze({ rev: 'r2', label: 'Aligned cards', actor: 'layout-agent' });
const oldest = Object.freeze({ rev: 'r1', label: 'Added section', actor: 'person' });
const future = Object.freeze({ rev: 'r4', label: 'Renamed section', actor: 'person' });
const state = Object.freeze({
  undoSteps: Object.freeze([latest, middle, oldest]),
  redoSteps: Object.freeze([future]),
  currentRev: latest.rev,
});

test('renders a named toolbar and resets to empty', () => {
  const p = mount();
  assert.equal(p.panel.dataset.slot, 'agility-history-panel');
  assert.equal(p.panel.getAttribute('aria-label'), 'History');
  assert.equal(p.toolbar.getAttribute('aria-label'), 'History actions');
  assert.equal(p.toolbar.dataset.slot, 'toolbar');
  assert.deepEqual(p.toolbar.children, [p.undo, p.redo]);
  const expectEmpty = () => {
    assert.equal(p.empty.textContent, 'No edits yet.');
    assert.equal(p.empty.hidden, false);
    assert.equal(p.timeline.hidden, true);
    assert.equal(p.preview.textContent, '');
    for (const control of [p.undo, p.redo, p.restore]) {
      expectDisabled(control, true);
      press(control);
    }
    assert.deepEqual(p.calls, []);
  };
  expectEmpty();
  p.sync(state);
  press(p.button('Added section · Human'));
  p.sync();
  expectEmpty();
});

test('shows order, actors, and one current step', () => {
  const p = mount();
  const fartherRedo = { rev: 'r5', label: 'Moved section', actor: 'layout-agent' };
  p.sync({ ...state, redoSteps: [future, fartherRedo] });
  assert.equal(p.empty.hidden, true);
  assert.equal(p.timeline.hidden, false);
  assert.deepEqual(p.timeline.children.map((row) => row.textContent), [
    'Moved section · Agent layout-agent · Undone',
    'Renamed section · Human · Undone',
    'Moved block · Human · Current revision',
    'Aligned cards · Agent layout-agent',
    'Added section · Human',
  ]);
  assert.deepEqual(p.timeline.children.map((row) => row.getAttribute('aria-current')), [
    null, null, 'step', null, null,
  ]);
  const elements = descendants(p.panel);
  assert.ok(elements.every((el) => !['button', 'select', 'textarea', 'input'].includes(el.tag)));
  assert.ok(elements.every((el) => el.getAttribute('role') !== 'button'));
  for (const part of elements.filter((el) => el.tag.startsWith('ui-'))) {
    assert.ok(part.getAttribute('aria-label'));
    if (part.tag === 'ui-button') assert.equal(part.children[0].dataset.slot, 'button');
  }
});

test('names the Undo and Redo actions and respects locks', () => {
  const p = mount();
  const history = createStack({ apply: (section, op) => ({ section: op, inverse: section }) });
  let section = history.gesture('original', 'Added heading', ['heading']).section;
  section = history.gesture(section, 'Moved heading', ['moved']).section;
  history.undo(section);
  const steps = { undoSteps: history.steps(), redoSteps: history.steps('redo') };
  p.sync(steps);
  for (const control of [p.undo, p.redo]) {
    expectDisabled(control, false);
    press(control);
  }
  for (const lock of [{ busy: true }, { readOnly: true }]) {
    p.sync({ ...steps, ...lock });
    assert.equal(p.undo.children[0].title, history.title());
    assert.equal(p.redo.children[0].title, history.title('redo'));
    for (const control of [p.undo, p.redo]) {
      expectDisabled(control, true);
      press(control);
    }
  }
  assert.deepEqual(p.calls, ['undo', 'redo']);
});

test('confirms a fenced agent restore after a human edit', () => {
  const before = { _rev: 'original', text: 'Draft' };
  const after = { _rev: 'edited', text: 'Ready' };
  const human = { _rev: 'human', text: 'Published', note: 'Keep me' };
  const agent = createAgentSync(before);
  const record = (before, after, actor) => assert.deepEqual(agent.record({
    rev: after._rev, prevRev: before._rev, actor, label: 'Updated heading', before, after, fields: ['text'],
  }), { ok: true });
  record(before, after, 'copy-agent');
  const p = mount();
  const label = 'Updated heading · Agent copy-agent';
  p.sync({ undoSteps: agent.steps(), currentRev: agent.rev });
  assert.equal(p.timeline.children[0].textContent, `${label} · Current revision`);

  record(after, human, 'person');
  const offer = agent.previewUndo();
  assert.ok('restoreOffer' in offer);
  const { restoreOffer } = offer;
  const view = { undoSteps: agent.steps(), currentRev: agent.rev, restoreOffer };
  p.sync(view);
  assert.deepEqual(p.timeline.children.map((row) => row.getAttribute('aria-current')), ['step', null]);
  assert.equal(p.undo.children[0].title, agent.title());
  press(p.button(label));
  assert.match(p.preview.textContent, /before “Updated heading”.*revert 1 recorded edit/);
  assert.deepEqual(p.preview.children[1].children.map((item) => item.textContent), [
    'text changes from "Published" to "Draft"', 'note changes from "Keep me" to (absent)',
  ]);
  p.sync({ ...view, currentRev: 'newer' });
  assert.equal(p.button(label), undefined);
  assert.equal(p.preview.textContent, '');
  expectDisabled(p.restore, true);
  p.sync(view);
  press(p.button(label));
  press(p.restore);
  assert.deepEqual(p.calls, [{ targetRev: before._rev, stepIndex: 0, revertedCount: 1,
    losses: restoreOffer.lostHumanEdits }]);
  assert.deepEqual(agent.applyRestore({ ...p.calls[0], ifRev: view.currentRev, rev: 'restored' }), { ok: true });
  assert.deepEqual(agent.snapshot, { ...before, _rev: 'restored' });
});

test('counts newer edits and tracks picks with identical labels', () => {
  const p = mount();
  const view = { ...state, undoSteps: [latest, middle, { ...middle, rev: oldest.rev }] };
  p.sync(view);
  const [first, second] = p.timeline.children.slice(-2).map((row) => row.children[0]);
  const selected = () => [first, second].map((pick) => [
    pick.children[0].getAttribute('aria-pressed'), pick.children[0].hasAttribute('data-selected'),
  ]);
  assert.deepEqual(selected(), [['false', false], ['false', false]]);
  assert.equal(p.restore.children[0].title, 'Select an earlier revision to restore');
  expectDisabled(p.restore, true);
  press(first);
  assert.deepEqual(selected(), [['true', true], ['false', false]]);
  assert.match(p.preview.textContent, /1 newer edit\./);
  expectDisabled(p.restore, false);
  assert.deepEqual(p.calls, []);
  press(p.restore);
  press(p.restore);
  assert.deepEqual(p.calls, [{ targetRev: 'r2', stepIndex: 1, revertedCount: 1 }]);
  assert.equal(p.preview.textContent, '');
  assert.deepEqual(selected(), [['false', false], ['false', false]]);

  press(first);
  press(second);
  assert.deepEqual(selected(), [['false', false], ['true', true]]);
  assert.match(p.preview.textContent, /2 newer edits\./);
  p.sync({ ...view, undoSteps: view.undoSteps.map((step) => ({ ...step })) });
  expectDisabled(p.restore, false);
  press(p.restore);
  assert.deepEqual(p.calls.at(-1), { targetRev: 'r1', stepIndex: 2, revertedCount: 2 });
});

test('blocks restore controls without a writable revision or callback', () => {
  for (const lock of [{ busy: true }, { readOnly: true }, { currentRev: '' }, null]) {
    const p = mount(lock ? undefined : {});
    p.sync(state);
    p.sync({ ...state, ...lock });
    for (const control of [p.button('Added section · Human'), p.restore]) {
      expectDisabled(control, true);
      press(control);
    }
    assert.equal(p.preview.textContent, '');
    assert.deepEqual(p.calls, []);
  }
});

test('clears stale previews and ignores detached rows', () => {
  const p = mount();
  p.sync(state);
  const original = p.button('Added section · Human');
  press(original);
  p.sync({ ...state, currentRev: 'fresh-head' });
  assert.equal(p.preview.textContent, '');
  press(original);
  expectDisabled(p.restore, true);

  p.sync(state);
  press(p.button('Added section · Human'));
  p.sync({ ...state, undoSteps: [latest, oldest] });
  assert.equal(p.preview.textContent, '');
  expectDisabled(p.restore, true);
  press(p.restore);
  assert.deepEqual(p.calls, []);
  press(p.button('Added section · Human'));
  press(p.restore);
  assert.deepEqual(p.calls, [{ targetRev: 'r1', stepIndex: 1, revertedCount: 1 }]);
});

test('marks the explicit current revision and the base', () => {
  const p = mount();
  p.sync({ ...state, currentRev: middle.rev });
  assert.match(p.timeline.children.find((row) => row.getAttribute('aria-current') === 'step').textContent,
    /Aligned cards/);
  assert.equal(p.button('Moved block · Human'), undefined);
  press(p.button('Added section · Human'));
  press(p.restore);
  assert.deepEqual(p.calls, [{ targetRev: 'r1', stepIndex: 2, revertedCount: 1 }]);

  p.sync({ redoSteps: [oldest, middle, latest], currentRev: 'base' });
  assert.equal(p.timeline.children.at(-1).getAttribute('aria-current'), 'step');
  assert.equal(p.empty.hidden, true);
  expectDisabled(p.undo, true);
  expectDisabled(p.redo, false);
  expectDisabled(p.restore, true);
});

test('handles sparse fields and preserves original indices', () => {
  const p = mount();
  const label = '<em>Literal heading</em>';
  const undoSteps = [latest, null, { label: ' ', actor: ' ' }, , { ...oldest, label }];
  p.sync({ currentRev: latest.rev, undoSteps, redoSteps: [null, , undefined] });
  assert.deepEqual(p.timeline.children.map((row) => row.textContent), [
    'Moved block · Human · Current revision', 'Edit', `${label} · Human`,
  ]);
  assert.equal(p.button('Edit'), undefined);
  expectDisabled(p.redo, true);
  press(p.button(`${label} · Human`));
  assert.match(p.preview.textContent, /2 newer edits/);
  press(p.restore);
  assert.deepEqual(p.calls, [{ targetRev: 'r1', stepIndex: 4, revertedCount: 2 }]);
});
