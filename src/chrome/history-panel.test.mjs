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
  assert.equal(host.hasAttribute('disabled'), value, host.getAttribute('aria-label'));
  assert.equal(host.children[0].hasAttribute('data-disabled'), value, host.getAttribute('aria-label'));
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
  return {
    panel, sync: result.sync, calls, button,
    toolbar: panel.children.find((el) => el.tag === 'ui-toolbar'),
    timeline: panel.children.find((el) => el.tag === 'ol'),
    empty: panel.children.find((el) => el.textContent === 'No edits yet.'),
    preview: panel.children.find((el) => el.getAttribute('role') === 'status'),
    undo: button('Undo'), redo: button('Redo'), restore: button('Restore revision'),
  };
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

test('renders a named BarkUI toolbar and a clear initial and reset empty state', () => {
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
    assert.deepEqual(p.timeline.children, []);
    assert.equal(p.preview.textContent, '');
    for (const control of [p.undo, p.redo, p.restore]) {
      expectDisabled(control, true);
      press(control);
    }
    assert.deepEqual(p.calls, []);
    assert.equal(p.undo.children[0].title, 'Undo');
    assert.equal(p.redo.children[0].title, 'Redo');
  };
  expectEmpty();
  p.sync(state);
  press(p.button('Added section · Human'));
  p.sync();
  expectEmpty();
});

test('shows chronological relationships, actors, and one current marker across both stacks', () => {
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

test('uses stack order for actionable titles and guards Undo and Redo while locked', () => {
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
  assert.deepEqual(p.calls, ['undo', 'redo']);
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

test('accepts attributed revision steps and displays the edit label and agent name', () => {
  const p = mount();
  const before = { _rev: 'original', text: 'Draft' };
  const after = { _rev: 'edited', text: 'Ready' };
  const agent = createAgentSync(before);
  assert.deepEqual(agent.record({
    rev: after._rev, prevRev: before._rev, actor: 'copy-agent', label: 'Updated heading',
    before, after, fields: ['text'],
  }), { ok: true });
  p.sync({ undoSteps: agent.steps(), currentRev: agent.rev });
  assert.equal(p.timeline.children[0].textContent, 'Updated heading · Agent copy-agent · Current revision');
  assert.equal(p.undo.children[0].title, agent.title());
  expectDisabled(p.restore, true);
});

test('previews singular and plural losses, excludes redo, and submits only on confirmation', () => {
  const p = mount();
  p.sync(state);
  expectDisabled(p.restore, true);
  press(p.restore);
  press(p.button('Aligned cards · Agent layout-agent'));
  assert.equal(p.preview.textContent, 'Restore “Aligned cards”? This will revert 1 newer edit.');
  expectDisabled(p.restore, false);
  assert.deepEqual(p.calls, []);
  press(p.restore);
  press(p.restore);
  assert.deepEqual(p.calls, [{ targetRev: 'r2', stepIndex: 1, revertedCount: 1 }]);
  assert.equal(p.preview.textContent, '');
  expectDisabled(p.restore, true);

  press(p.button('Added section · Human'));
  assert.equal(p.preview.textContent, 'Restore “Added section”? This will revert 2 newer edits.');
  p.sync({ ...state, undoSteps: state.undoSteps.map((step) => ({ ...step })) });
  expectDisabled(p.restore, false);
  press(p.restore);
  assert.deepEqual(p.calls.at(-1), { targetRev: 'r1', stepIndex: 2, revertedCount: 2 });
});

test('keeps the preview readable while writes are locked and requires a revision fence', () => {
  const p = mount();
  for (const lock of [{ busy: true }, { readOnly: true }, { currentRev: '' }]) {
    p.sync({ ...state, ...lock });
    press(p.button('Added section · Human'));
    assert.match(p.preview.textContent, /2 newer edits/);
    expectDisabled(p.restore, true);
    press(p.restore);
    assert.deepEqual(p.calls, []);
  }
  const optional = mount({});
  optional.sync(state);
  press(optional.button('Added section · Human'));
  for (const control of [optional.undo, optional.redo, optional.restore]) {
    expectDisabled(control, true);
    assert.doesNotThrow(() => press(control));
  }
});

test('invalidates a preview on revision or stack changes and ignores detached rows', () => {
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

test('follows an explicit current revision and marks the base when all edits are undone', () => {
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

test('handles missing and sparse fields and preserves original indices', () => {
  const p = mount();
  const label = '<em>Literal heading</em>';
  const undoSteps = [latest, null, { label: ' ', actor: ' ' }, , { ...oldest, label }];
  p.sync({ currentRev: latest.rev, undoSteps, redoSteps: [null, , undefined] });
  assert.deepEqual(p.timeline.children.map((row) => row.textContent), [
    'Moved block · Human · Current revision', 'Edit · Unknown actor', `${label} · Human`,
  ]);
  assert.equal(p.button('Edit · Unknown actor'), undefined);
  expectDisabled(p.redo, true);
  press(p.button(`${label} · Human`));
  assert.match(p.preview.textContent, /2 newer edits/);
  press(p.restore);
  assert.deepEqual(p.calls, [{ targetRev: 'r1', stepIndex: 4, revertedCount: 2 }]);
});
