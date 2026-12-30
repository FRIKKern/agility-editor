import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { judge, loadSnapshot } from '../../judge/judge.mjs';
import { checkPublishWall } from '../../judge/lib/publish-wall.mjs';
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
const publish = 'Publish request';
const fixture = `${import.meta.dirname}/../../judge/mutations/clean/snapshot.json`;
const pass = { ...judge(loadSnapshot(fixture)), rev: 0 };
const judgeScope = { docId: pass.doc_id, rev: '0' };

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
