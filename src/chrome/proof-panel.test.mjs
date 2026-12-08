import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assemblePublishProof } from '../ops/publish-proof.js';
import { createProofPanel } from './proof-panel.js';

class MockElement extends EventTarget {
  attributes = new Map();
  /** @type {MockElement[]} */ children = [];
  /** @type {Record<string, string>} */ dataset = {};
  text = '';

  constructor(tagName) {
    super();
    this.tagName = tagName;
  }

  setAttribute(name, value) { this.attributes.set(name, value); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  toggleAttribute(name, enabled) {
    if (enabled) this.setAttribute(name, '');
    else this.attributes.delete(name);
  }

  get hidden() { return this.hasAttribute('hidden'); }
  set hidden(value) { this.toggleAttribute('hidden', value); }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) {
    this.text = value;
    this.children = [];
  }

  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  /** @returns {MockElement[]} */
  descendants() { return this.children.flatMap((child) => [child, ...child.descendants()]); }
}

/** @param {Parameters<typeof createProofPanel>[1]} [options] */
function mount(options) {
  const calls = [];
  const doc = { createElement: (tag) => new MockElement(tag) };
  const { panel, sync } = createProofPanel(/** @type {Document} */ (/** @type {unknown} */ (doc)), options ?? {
    onCheck: () => calls.push('check'),
    onPublishRequest: () => calls.push('publish'),
    onSelectBlock: (id) => calls.push(id),
  });
  const root = /** @type {MockElement} */ (/** @type {unknown} */ (panel));
  const slot = (name) => root.children.find((node) => node.dataset.slot === `agility-proof-${name}`);
  const controls = () => root.descendants().filter((node) => node.tagName === 'ui-button');
  const control = (label) => controls().find((node) => node.getAttribute('aria-label') === label);
  return {
    root, sync, calls, slot, controls, control,
    press: (label) => control(label).children[0].dispatchEvent(new Event('click')),
    status: () => slot('status').textContent,
    findings: (name) => slot(name).children[1].children.map((row) => row.children[0].textContent),
    assertControl(label, enabled) {
      const host = control(label);
      assert.ok(host, label);
      assert.equal(host.textContent, label);
      assert.equal(host.hasAttribute('disabled'), !enabled, label);
      assert.equal(host.children[0].dataset.slot, 'button');
      assert.equal(host.children[0].hasAttribute('data-disabled'), !enabled, label);
    },
  };
}

const check = 'Check page';
const publish = 'Publish request';
const pass = { rev: 0, status: 'pass' };
const section = { blocks: [
  { id: 'title', type: 'heading', heading: '  Route guide  ' },
  { id: 'trail-map', type: 'figure' },
] };

test('starts unchecked and disables actions during a check even before evidence arrives', () => {
  const panel = mount();
  assert.equal(panel.root.dataset.slot, 'agility-proof-panel');
  assert.equal(panel.root.getAttribute('aria-label'), 'Page proof');
  assert.equal(panel.slot('status').getAttribute('role'), 'status');
  assert.equal(panel.status(), 'Unchecked');
  assert.equal(panel.slot('parity').hidden, true);
  assert.equal(panel.slot('blockers').hidden, true);
  assert.equal(panel.slot('warnings').hidden, true);
  panel.assertControl(check, true);
  panel.assertControl(publish, false);
  panel.press(check);
  panel.press(publish);

  panel.sync({ checking: true });
  assert.equal(panel.status(), 'Checking...');
  panel.assertControl(check, false);
  panel.assertControl(publish, false);
  panel.press(check);

  panel.sync({ checking: true, rev: '0', bundle: pass });
  assert.equal(panel.status(), 'Checking...');
  panel.assertControl(publish, false);
  panel.press(publish);
  assert.deepEqual(panel.calls, ['check']);

  panel.sync({ rev: '0', bundle: pass });
  assert.equal(panel.status(), 'Ready to publish');
  panel.assertControl(check, true);
  panel.assertControl(publish, true);
  panel.press(publish);
  assert.deepEqual(panel.calls, ['check', 'publish']);
});

test('requires matching revisions and honors failed verdicts', () => {
  const panel = mount();
  const cases = [
    { rev: '1', bundle: pass, status: 'Out of date' },
    { rev: '1', bundle: { rev: 0, eligible: false }, status: 'Out of date' },
    { rev: '0', bundle: { rev: 0, status: 'fail' }, status: 'Blocked' },
    { rev: 0, bundle: { ...pass, eligible: false }, status: 'Blocked' },
    { rev: 0, bundle: { rev: 0, status: 'fail', eligible: true }, status: 'Blocked' },
    { rev: 0, bundle: { status: 'pass' }, status: 'Blocked' },
    { bundle: pass, status: 'Blocked' },
  ];
  for (const { status, ...state } of cases) {
    panel.sync(state);
    assert.equal(panel.status(), status);
    panel.assertControl(check, true);
    panel.assertControl(publish, false);
    panel.press(publish);
  }
  assert.deepEqual(panel.calls, []);
});

test('reports the maximum judge drift across distinct measured widths', () => {
  const panel = mount();
  const diffs = [320, 480, 768, 1024, 1280].map((width) => ({ frame: 'wide', width, changed_px: 0 }));
  diffs.push({ frame: 'compact', width: 480, changed_px: 0.75 });
  panel.sync({ rev: 0, bundle: { ...pass, diffs } });
  assert.equal(panel.slot('parity').hidden, false);
  assert.equal(panel.slot('parity').textContent, 'Parity across 5 widths (max drift 0.75 px).');

  const partial = [diffs[0], { width: 480, changed_px: 2 }, { width: 0, changed_px: 50 }, { width: 768 }];
  panel.sync({ rev: 0, bundle: { rev: 0, status: 'fail', parity: { diffs: partial } } });
  assert.equal(panel.status(), 'Blocked');
  assert.equal(panel.slot('parity').textContent, 'Parity across 2 of 5 widths (max drift 2 px).');

  panel.sync({ bundle: { ...pass, parity: { measuredWidths: 5, maxDriftPx: 0 } }, rev: 0 });
  assert.equal(panel.slot('parity').textContent, 'Parity across 5 widths (max drift 0 px).');

  panel.sync({ bundle: { ...pass, parity: { maxDriftPx: 0.25 } }, rev: 0 });
  assert.equal(panel.slot('parity').textContent, 'Parity (max drift 0.25 px).');

  panel.sync({ bundle: pass, rev: 0 });
  assert.equal(panel.slot('parity').hidden, true);
  assert.equal(panel.slot('parity').textContent, '');
});

test('groups judge findings and laws and provides BarkUI actions for present blocks', () => {
  const panel = mount();
  const bundle = {
    ...pass,
    findings: [
      { code: 'empty-heading', message: 'Give the heading a title.', blockId: 'title' },
      { code: 'caption', severity: 'warning', message: 'A caption could help.', blockId: 'trail-map' },
    ],
    laws: [
      { id: 'overlap', status: 'fail', measured: 2, threshold: 0 },
      { id: 'incomplete', status: 'pass' },
      { id: 'reading-order', status: 'accepted' },
    ],
    warnings: [{ code: 'check-link', message: 'Verify the link destination.', blockId: 'missing' }],
  };
  panel.sync({ section, rev: 0, bundle });
  assert.equal(panel.status(), 'Blocked');
  panel.assertControl(publish, false);
  assert.equal(panel.slot('blockers').hidden, false);
  assert.equal(panel.slot('warnings').hidden, false);
  assert.deepEqual(panel.findings('blockers'), [
    'empty-heading — Give the heading a title.',
    'overlap — Check failed (measured 2, limit 0).',
  ]);
  assert.deepEqual(panel.findings('warnings'), [
    'check-link — Verify the link destination.',
    'caption — A caption could help.',
    'reading-order — This check has an accepted exception.',
  ]);
  assert.deepEqual(panel.controls().map((node) => node.getAttribute('aria-label')),
    ['Select Route guide', 'Select trail-map', check, publish]);
  panel.assertControl('Select Route guide', true);
  panel.assertControl('Select trail-map', true);
  panel.press('Select Route guide');
  panel.press('Select trail-map');
  panel.press(publish);
  assert.deepEqual(panel.calls, ['title', 'trail-map']);

  const selection = panel.control('Select Route guide');
  panel.sync({ section, rev: 0, bundle: structuredClone(bundle), readOnly: true });
  assert.equal(panel.control('Select Route guide'), selection);
  panel.assertControl('Select Route guide', true);

  panel.sync({ section: { blocks: [] }, rev: 0, bundle });
  assert.equal(panel.control('Select Route guide'), undefined);
  assert.equal(panel.control('Select trail-map'), undefined);
  assert.equal(panel.findings('blockers').length, 2);
});

test('shows real publish-proof snapshots and leaves publish available for warnings alone', () => {
  const panel = mount();
  const scope = { docId: 'route', rev: 'current' };
  const checkpoint = { ...scope, status: 'pass' };
  const input = {
    ...scope, doc: { fields: {} }, schema: { type: 'page', fields: [] },
    stage1: { web: checkpoint, email: checkpoint, tui: checkpoint },
    stage2: { web: { status: 'pending' } },
  };
  const ineligible = assemblePublishProof({ ...input, stage1: { ...input.stage1, email: null } });
  panel.sync({ rev: scope.rev, bundle: ineligible });
  assert.equal(panel.status(), 'Blocked');
  assert.deepEqual(panel.findings('blockers'), ['proof-data — Expected a JSON data record']);
  assert.deepEqual(panel.findings('warnings'), ['taste-pending — Use the Safe Checkpoint for this surface']);
  panel.assertControl(publish, false);

  const eligible = assemblePublishProof(input);
  panel.sync({ rev: scope.rev, bundle: eligible });
  assert.equal(panel.status(), 'Ready to publish');
  assert.equal(panel.slot('blockers').hidden, true);
  assert.deepEqual(panel.findings('blockers'), []);
  assert.equal(panel.slot('warnings').hidden, false);
  panel.assertControl(publish, true);
  panel.press(publish);

  panel.sync({ rev: scope.rev, bundle: eligible, readOnly: true });
  assert.equal(panel.status(), 'Ready to publish');
  panel.assertControl(check, true);
  panel.assertControl(publish, false);
  panel.press(publish);
  panel.press(check);
  assert.deepEqual(panel.calls, ['publish', 'check']);
});

test('a positive verdict still requires zero blockers, regardless of the proof shape', () => {
  const panel = mount();
  const blocker = { code: 'missing-alt', message: 'Describe the image.' };
  panel.sync({ rev: 0, bundle: { ...pass, laws: [{ id: 'missing-alt', status: 'fail' }] } });
  assert.equal(panel.status(), 'Blocked');
  assert.deepEqual(panel.findings('blockers'), ['missing-alt — This check failed.']);
  panel.assertControl(publish, false);
  panel.sync({ rev: 0, bundle: { rev: 0, eligible: true, blockers: [blocker] } });
  assert.equal(panel.status(), 'Blocked');
  panel.assertControl(publish, false);

  panel.sync({ rev: 0, bundle: { ...pass, findings: [{ ...blocker, severity: 'warning' }] } });
  assert.equal(panel.status(), 'Ready to publish');
  assert.deepEqual(panel.findings('warnings'), ['missing-alt — Describe the image.']);
  panel.assertControl(publish, true);
});

test('handles sparse state and disables unhandled actions', () => {
  const panel = mount({});
  panel.sync({ section: {}, bundle: { rev: 0, warnings: [null, {}], parity: {} } });
  assert.equal(panel.status(), 'Blocked');
  assert.deepEqual(panel.findings('warnings'), ['proof-finding — This finding needs review.']);
  assert.equal(panel.slot('parity').hidden, true);

  const bundle = { ...pass, warnings: [{ code: 'review', blockId: 'title' }] };
  panel.sync({ section, bundle, rev: 0 });
  assert.equal(panel.status(), 'Ready to publish');
  for (const label of [check, publish, 'Select Route guide']) {
    panel.assertControl(label, false);
    panel.press(label);
  }

  panel.sync();
  assert.equal(panel.status(), 'Unchecked');
  assert.deepEqual(panel.findings('warnings'), []);
  assert.equal(panel.slot('warnings').hidden, true);
  assert.equal(panel.control('Select Route guide'), undefined);
});
