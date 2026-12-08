import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { judge, loadSnapshot } from '../../judge/judge.mjs';
import { checkPublishWall } from '../../judge/lib/publish-wall.mjs';
import { assemblePublishProof } from '../ops/publish-proof.js';
import { createProofPanel } from './proof-panel.js';

class MockElement extends EventTarget {
  attributes = new Map();
  /** @type {MockElement[]} */ children = [];
  /** @type {Record<string, string>} */ dataset = {};
  text = '';
  title = '';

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
const fixture = new URL('../../judge/mutations/clean/snapshot.json', import.meta.url);
const pass = { ...judge(loadSnapshot(fileURLToPath(fixture))), rev: 0 };
const judgeScope = { docId: pass.doc_id, rev: '0' };
const section = { blocks: [
  { id: 'title', type: 'heading', heading: '  Route guide  ' },
  { id: 'trail-map', type: 'figure' },
] };

test('starts unchecked and disables actions while checking', () => {
  const { root, slot, status, assertControl, press, sync, calls } = mount();
  assert.equal(root.dataset.slot, 'agility-proof-panel');
  assert.equal(root.getAttribute('aria-label'), 'Page proof');
  assert.equal(slot('status').getAttribute('role'), 'status');
  assert.equal(status(), 'Unchecked');
  assertControl(check, true);
  press(check);
  press(publish);

  sync({ ...judgeScope, checking: true, bundle: pass });
  assert.equal(status(), 'Checking…');
  assertControl(check, false);
  assertControl(publish, false);
  press(check);
  press(publish);
  assert.deepEqual(calls, ['check']);

  sync({ ...judgeScope, bundle: pass });
  press(publish);
  assert.deepEqual(calls, ['check', 'publish']);
});

test('requires the current revision', () => {
  const panel = mount();
  for (const { status, ...state } of [
    { rev: '1', bundle: pass, status: 'Out of date' },
    { rev: '1', bundle: { rev: 0, eligible: false }, status: 'Out of date' },
    { bundle: pass, status: 'Blocked' },
  ]) {
    panel.sync(state);
    assert.equal(panel.status(), status);
    panel.assertControl(publish, false);
  }
});

test('judge bundle readiness agrees with the publish wall', () => {
  const panel = mount();
  const [law, ...rest] = pass.laws;
  const acceptedLaw = { ...law, status: 'accepted', accepted_by: 'Site owner' };
  const accepted = { ...pass, status: 'fail', laws: [acceptedLaw, ...rest] };
  const [diff, ...diffs] = pass.diffs;
  const cases = /** @type {const} */ ([
    ['passing proof', pass, true],
    ['one pixel', { ...pass, diffs: [{ ...diff, changed_px: 1 }, ...diffs] }, true],
    ['sparse pass', { rev: 0, status: 'pass' }, false],
    ['two pixels', { ...pass, diffs: [{ ...diff, changed_px: 2 }, ...diffs] }, false],
    ['missing pair', { ...pass, diffs }, false],
    ['duplicate pair', { ...pass, diffs: [...pass.diffs, diff] }, false],
    ['missing boxes', { ...pass, boxes: { ...pass.boxes, extra: {} } }, false],
    ['bad nested row', { ...pass, contrast: [{ fg: 'text' }] }, false],
    ['empty laws', { ...pass, laws: [] }, false],
    ['duplicate law', { ...pass, laws: [law, law] }, false],
    ['failed law', { ...pass, laws: [{ ...law, status: 'fail' }] }, false],
    ['no override', { ...pass, status: 'fail' }, false],
    ['human override', accepted, true],
    ['bot override', { ...pass, laws: [{ ...acceptedLaw, accepted_by: ' B\u200bot ' }] }, false],
    ['unattributed override', { ...pass, laws: [{ ...law, status: 'accepted' }] }, false],
  ]);
  for (const [label, bundle, allowed] of cases) {
    const request = { ...judgeScope, bundle };
    assert.equal(checkPublishWall(request).allowed, allowed, label);
    panel.sync(request);
    assert.equal(panel.status(), allowed ? 'Ready to publish' : 'Blocked', label);
    panel.assertControl(publish, allowed);
  }
  panel.sync({ ...judgeScope, docId: 'other', bundle: pass });
  panel.assertControl(publish, false);
  const request = { rev: 0, bundle: pass };
  assert.equal(checkPublishWall(request).code, 'revision-mismatch');
  panel.sync(request);
  panel.assertControl(publish, false);
});

test('reports maximum judge drift across distinct widths', () => {
  const { sync, slot } = mount();
  const parity = slot('parity');
  const diffs = [320, 480, 768, 1024, 1280].map((width) => ({ frame: 'wide', width, changed_px: 0 }));
  diffs.push({ frame: 'compact', width: 480, changed_px: 0.75 });
  sync({ rev: 0, bundle: { ...pass, diffs } });
  assert.equal(parity.textContent, 'Parity across 5 widths (max drift 0.75 px).');

  const partial = [diffs[0], { width: 480, changed_px: 2 }, { width: 0, changed_px: 50 }, { width: 768 }];
  sync({ bundle: { parity: { diffs: partial } } });
  assert.equal(parity.textContent, 'Parity across 2 of 5 widths (max drift 2 px).');

  sync({ bundle: { parity: { measuredWidths: 5, maxDriftPx: 0 } } });
  assert.equal(parity.textContent, 'Parity across 5 widths (max drift 0 px).');

  sync({ bundle: { parity: { maxDriftPx: 0.25 } } });
  assert.equal(parity.textContent, 'Parity: max drift 0.25 px.');

  sync();
  assert.equal(parity.hidden, true);
});

test('groups findings and offers BarkUI selection for present blocks', () => {
  const panel = mount();
  const bundle = {
    ...pass,
    findings: [
      { code: 'empty-heading', message: 'Give the heading a title.', blockId: 'title' },
      { code: 'caption', severity: 'warning', message: 'A caption could help.', blockId: 'trail-map' },
    ],
    laws: [
      { id: 'overlap', status: 'fail', measured: 2, threshold: 0 },
      { status: 'accepted' },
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
    'Accepted exception.',
  ]);
  assert.deepEqual(panel.controls().map((node) => node.getAttribute('aria-label')),
    ['Select Route guide', 'Select trail-map', check, publish]);
  panel.assertControl('Select Route guide', true);
  panel.press('Select Route guide');
  panel.press('Select trail-map');
  panel.press(publish);
  assert.deepEqual(panel.calls, ['title', 'trail-map']);

  const selection = panel.control('Select Route guide');
  panel.sync({ section, rev: 0, bundle: structuredClone(bundle), readOnly: true });
  assert.equal(panel.control('Select Route guide'), selection);

  panel.sync({ section: { blocks: [] }, rev: 0, bundle });
  assert.equal(panel.control('Select Route guide'), undefined);
  assert.equal(panel.control('Select trail-map'), undefined);
});

test('accepts snapshot warnings and blocks invalid parity', () => {
  const { sync, status, assertControl, control, press, calls, slot, findings } = mount();
  const parity = slot('parity');
  const scope = { docId: 'route', rev: 'current' };
  const checkpoint = { ...scope, status: 'pass' };
  const diffs = (changed_px) => pass.diffs.map((diff) => ({ ...diff, changed_px }));
  const proof = (diffs, email = checkpoint) => assemblePublishProof({
    ...scope, doc: { fields: {} }, schema: { type: 'page', fields: [] },
    stage1: { web: { ...checkpoint, diffs }, email, tui: checkpoint },
    stage2: { web: { status: 'pending' } },
  });
  sync({ ...scope, bundle: proof(diffs(1), null) });
  assert.equal(status(), 'Blocked');
  assert.deepEqual(findings('blockers'), ['proof-data — Expected a JSON data record']);
  press(publish);

  const ready = { ...scope, bundle: proof(diffs(1)) };
  sync(ready);
  assert.equal(status(), 'Ready to publish');
  assert.equal(parity.hidden, false);
  assert.equal(parity.textContent, 'Parity across 5 widths (max drift 1 px).');
  assert.equal(slot('blockers').hidden, true);
  assert.deepEqual(findings('warnings'), ['taste-pending — Use the Safe Checkpoint for this surface']);
  press(publish);

  sync({ ...ready, readOnly: true });
  assert.equal(status(), 'Proof passed (read-only)');
  const request = control(publish).children[0];
  assert.equal(request.title, 'Unavailable in read-only mode');
  assertControl(publish, false);
  press(publish);
  press(check);
  sync(ready);
  assert.equal(request.title, '');
  for (const change of [
    { bundle: { rev: scope.rev, eligible: true } },
    { docId: 'other' },
    { docId: undefined },
    { bundle: proof(diffs(1.01)) },
    { bundle: proof([...pass.diffs, { frame: 'compact', width: 375, changed_px: '1.01' }]) },
  ]) {
    sync({ ...ready, ...change });
    assertControl(publish, false);
    press(publish);
  }
  assert.equal(parity.textContent, 'Parity evidence is invalid.');
  assert.deepEqual(calls, ['publish', 'check']);
});

test('handles sparse state and disables unhandled actions', () => {
  const { sync, findings, slot, status, assertControl, press, control } = mount({});
  const bundle = { rev: 0, eligible: true, warnings: [null, { blockId: 'title' }], blockers: [{ status: 'fail' }] };
  sync({ section, bundle, rev: 0 });
  assert.deepEqual(findings('warnings'), ['Needs review.']);
  assert.deepEqual(findings('blockers'), ['Check failed.']);
  assert.equal(slot('parity').hidden, true);

  assert.equal(status(), 'Blocked');
  for (const label of [check, publish, 'Select Route guide']) {
    assertControl(label, false);
    press(label);
  }

  sync();
  assert.equal(status(), 'Unchecked');
  assert.equal(slot('warnings').hidden, true);
  assert.equal(control('Select Route guide'), undefined);
});
