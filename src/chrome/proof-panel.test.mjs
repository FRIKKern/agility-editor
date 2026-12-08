import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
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
      ok(host, label);
      equal(host.textContent, label);
      equal(host.hasAttribute('disabled'), !enabled, label);
      equal(host.children[0].dataset.slot, 'button');
      equal(host.children[0].hasAttribute('data-disabled'), !enabled, label);
    },
  };
}

const check = 'Check page';
const publish = 'Publish request';
const selectTitle = 'Select Route guide';
const fixture = `${import.meta.dirname}/../../judge/mutations/clean/snapshot.json`;
const pass = { ...judge(loadSnapshot(fixture)), rev: 0 };
const judgeScope = { docId: pass.doc_id, rev: '0' };
const section = { blocks: [
  { id: 'title', type: 'heading', heading: '  Route guide  ' },
  { id: 'trail-map', type: 'figure' },
] };

test('starts unchecked and disables actions while checking', () => {
  const { root, slot, status, assertControl, press, sync, calls } = mount();
  equal(root.dataset.slot, 'agility-proof-panel');
  equal(root.getAttribute('aria-label'), 'Page proof');
  equal(slot('status').getAttribute('role'), 'status');
  equal(status(), 'Unchecked');
  assertControl(check, true);
  press(check);
  press(publish);

  sync({ ...judgeScope, checking: true, bundle: pass });
  equal(status(), 'Checking…');
  assertControl(check, false);
  assertControl(publish, false);
  press(check);
  press(publish);
  deepEqual(calls, ['check']);

  sync({ ...judgeScope, bundle: pass });
  press(publish);
  deepEqual(calls, ['check', 'publish']);
});

test('requires the current revision', () => {
  const panel = mount();
  for (const { status, ...state } of [
    { rev: '1', bundle: pass, status: 'Out of date' },
    { rev: '1', bundle: { rev: 0, eligible: false }, status: 'Out of date' },
    { bundle: pass, status: 'Blocked' },
  ]) {
    panel.sync(state);
    equal(panel.status(), status);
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
    equal(checkPublishWall(request).allowed, allowed, label);
    panel.sync(request);
    equal(panel.status(), allowed ? 'Ready to publish' : 'Blocked', label);
    panel.assertControl(publish, allowed);
  }
  panel.sync({ ...judgeScope, docId: 'other', bundle: pass });
  panel.assertControl(publish, false);
  const request = { rev: 0, bundle: pass };
  equal(checkPublishWall(request).code, 'revision-mismatch');
  panel.sync(request);
  panel.assertControl(publish, false);
});

test('reports Judge drift and rejects malformed rows', () => {
  const { sync, slot, status, assertControl, press, calls } = mount();
  const parity = slot('parity');
  const diffs = [...pass.diffs, { ...pass.diffs[0], changed_px: 0.75 }];
  sync({ ...judgeScope, bundle: { ...pass, diffs } });
  equal(parity.textContent, 'Parity across 5 widths (max drift 0.75 px).');
  const compact = { frame: 'compact', width: 375 };
  const malformed = ['1.01', NaN, Infinity, null].map((changed_px) => ({ ...compact, changed_px }));
  for (const row of [...malformed, compact, {}, null]) {
    sync({ ...judgeScope, bundle: { ...pass, diffs: [...pass.diffs, row] } });
    equal(parity.textContent, 'Parity evidence is invalid.');
    equal(status(), 'Blocked');
    assertControl(publish, false);
    press(publish);
    deepEqual(calls, []);
  }

  const partial = [diffs[0], { width: 480, changed_px: 2 }, { width: 0, changed_px: 50 }, { width: 768 }];
  sync({ bundle: { parity: { diffs: partial } } });
  equal(parity.textContent, 'Parity across 2 of 5 widths (max drift 2 px).');

  sync({ bundle: { parity: { measuredWidths: 5, maxDriftPx: 0 } } });
  equal(parity.textContent, 'Parity across 5 widths (max drift 0 px).');

  sync({ bundle: { parity: { maxDriftPx: 0.25 } } });
  equal(parity.textContent, 'Parity: max drift 0.25 px.');

  sync();
  equal(parity.hidden, true);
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
  equal(panel.status(), 'Blocked');
  panel.assertControl(publish, false);
  equal(panel.slot('blockers').hidden, false);
  equal(panel.slot('warnings').hidden, false);
  deepEqual(panel.findings('blockers'), [
    'empty-heading — Give the heading a title.',
    'overlap — Check failed (measured 2, limit 0).',
  ]);
  deepEqual(panel.findings('warnings'), [
    'check-link — Verify the link destination.',
    'caption — A caption could help.',
    'Accepted exception.',
  ]);
  deepEqual(panel.controls().map((node) => node.getAttribute('aria-label')),
    [selectTitle, 'Select trail-map', check, publish]);
  panel.assertControl(selectTitle, true);
  panel.press(selectTitle);
  panel.press('Select trail-map');
  panel.press(publish);
  deepEqual(panel.calls, ['title', 'trail-map']);

  const selection = panel.control(selectTitle);
  panel.sync({ section, rev: 0, bundle: structuredClone(bundle), readOnly: true });
  equal(panel.control(selectTitle), selection);

  panel.sync({ section: { blocks: [] }, rev: 0, bundle });
  equal(panel.control(selectTitle), undefined);
  equal(panel.control('Select trail-map'), undefined);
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
  equal(status(), 'Blocked');
  deepEqual(findings('blockers'), ['proof-data — Expected a JSON data record']);
  press(publish);

  const ready = { ...scope, bundle: proof(diffs(1)) };
  sync(ready);
  equal(status(), 'Ready to publish');
  equal(parity.hidden, false);
  equal(parity.textContent, 'Parity across 5 widths (max drift 1 px).');
  equal(slot('blockers').hidden, true);
  deepEqual(findings('warnings'), ['taste-pending — Use the Safe Checkpoint for this surface']);
  press(publish);

  sync({ ...ready, readOnly: true });
  equal(status(), 'Proof passed (read-only)');
  const request = control(publish).children[0];
  equal(request.title, 'Unavailable in read-only mode');
  assertControl(publish, false);
  press(publish);
  press(check);
  sync(ready);
  equal(request.title, '');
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
  equal(parity.textContent, 'Parity evidence is invalid.');
  deepEqual(calls, ['publish', 'check']);
});

test('handles sparse state and disables unhandled actions', () => {
  const { sync, findings, slot, status, assertControl, press, control } = mount({});
  const bundle = { rev: 0, eligible: true, warnings: [null, { blockId: 'title' }], blockers: [{ status: 'fail' }] };
  sync({ section, bundle, rev: 0 });
  deepEqual(findings('warnings'), ['Needs review.']);
  deepEqual(findings('blockers'), ['Check failed.']);
  equal(slot('parity').hidden, true);

  equal(status(), 'Blocked');
  for (const label of [check, publish, selectTitle]) {
    assertControl(label, false);
    press(label);
  }

  sync();
  equal(status(), 'Unchecked');
  equal(slot('warnings').hidden, true);
  equal(control('Select Route guide'), undefined);
});
