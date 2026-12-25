import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { acceptBatch } from './commit.js';
import { box, createM1Page, field, key, mount, status } from './text-edit-harness.mjs';

const path = 'h1.heading';
const tokens = (n) => ({ rev: `r${n}`, field_revs: { [path]: n } });
const page = () => mount({ contract: '0.2' }, { ...createM1Page(), _rev: 'r1', field_revs: { [path]: 1 } });
/** @type {import('../ops/patch-block.js').PatchBlockOp} */
const edit = { op: 'patch-block', id: 'h1', set: { heading: 'Hello' } };
const wire = (heading, ifRev) => ({ op: 'patch-block', section: 's1', id: 'h1', patch: { heading }, ifRev });

test('0.2 applies only accepted edits, undo and redo with independent field revision snapshots', async () => {
  const { el, details } = page();
  const calls = [], events = [];
  /** @type {(value: ReturnType<typeof tokens>) => void} */ let land;
  el.acceptor = (ops, fence) => {
    calls.push(structuredClone({ ops, fence }));
    ops[0].patch.heading = 'Changed by host';
    fence.ifFieldRev[path] = 999;
    return new Promise((resolve) => { land = resolve; });
  };
  const stack = el[STANDALONE_HISTORY]();
  assert.ok(el.focusBlock('h1'));
  assert.deepEqual(details('select'), [{ ids: ['h1'] }]);
  const steps = [
    { start: () => el.apply(edit), heading: 'Hello', history: null },
    { start: () => el.undo(), heading: 'Welcome', history: 'undo' },
    { start: () => el.redo(), heading: 'Hello', history: 'redo' },
  ];
  for (const [i, { start, heading, history }] of steps.entries()) {
    const { rev: ifRev, field_revs: ifFieldRev } = tokens(i + 1);
    const ops = [wire(heading, ifRev)];
    const before = el.section, snapshot = stack.snapshot(10);
    assert.equal(start(), true);
    assert.deepEqual(calls[i], { ops, fence: { ifRev, ifFieldRev } });
    assert.deepEqual(el.fieldRevs, ifFieldRev);
    assert.equal(el.rev, ifRev);
    assert.deepEqual(el.section, before);
    assert.deepEqual(stack.snapshot(10), snapshot);
    assert.deepEqual(details('ops'), events);
    assert.equal(el.apply(edit), false);
    const result = tokens(i + 2);
    land(result);
    await setImmediate();
    result.field_revs[path] = 888;
    el.fieldRevs[path] = 777;
    assert.equal(field(el, 'h1', 'heading'), heading);
    assert.deepEqual(el.fieldRevs, tokens(i + 2).field_revs);
    assert.equal(el.rev, result.rev);
    events.push({ ops, rev: result.rev, ...(history && { history }) });
    assert.deepEqual(details('ops'), events);
  }
  assert.deepEqual(details('error'), []);
});

test('0.2 refuses missing acceptance, malformed successes and non-2xx with revision tokens', async () => {
  const { el, details } = page();
  assert.equal(el.apply(edit), false);
  assert.equal(details('error')[0].code, 'no-acceptor');
  const bad = ['r2', { rev: 'r2' }, { rev: '', field_revs: {} }, { rev: 'r2', field_revs: [] },
    { ...tokens(2), status: 412, code: 'stale', message: 'Stale', path, current: 'New', retryable: false }];
  for (const result of bad) {
    el.accept = async () => result;
    assert.equal(el.apply(edit), true);
    await setImmediate();
    assert.equal(el.undo(), false);
    assert.equal(el.rev, 'r1');
    assert.deepEqual(el.fieldRevs, tokens(1).field_revs);
  }
  assert.equal(details('error').length, bad.length + 1);
  assert.deepEqual(details('error').at(-1), {
    code: 'stale', message: 'Stale', fields: [], rev: 'r2', path, current: 'New', retryable: false,
  });
  assert.deepEqual(details('ops'), []);
});

test('409 undo and 412 redo keep the stack, selection and local revision available for retry', async () => {
  const { el, details } = page();
  el.accept = async () => Response.json(tokens(2), { status: 201 });
  assert.ok(el.apply(edit));
  await setImmediate();
  for (const [side, status, next] of /** @type {const} */ ([['undo', 409, 3], ['redo', 412, 4]])) {
    const before = el.section, stack = el[STANDALONE_HISTORY]();
    const snapshot = stack.snapshot(10);
    const fault = { code: 'conflict', message: 'Changed', rev: 'remote', current: null, path, retryable: false };
    el.accept = async () => { throw Response.json(fault, { status }); };
    assert.ok(el[side]());
    el.select(['img']);
    await setImmediate();
    assert.deepEqual(el.selected, ['img']);
    assert.deepEqual(el.section, before);
    assert.equal(details('ops').length, next - 2);
    assert.deepEqual(details('error').at(-1), { ...fault, fields: [] });
    assert.deepEqual(stack.snapshot(10), snapshot);
    const fences = [];
    el.accept = async (_, fence) => { fences.push(fence); return tokens(next); };
    assert.ok(el[side]());
    await setImmediate();
    assert.deepEqual(fences, [{ ifRev: `r${next - 1}`, ifFieldRev: { [path]: next - 1 } }]);
    assert.equal(el.rev, `r${next}`);
  }
});

test('network failure keeps the draft for retry and emits the translated patch only on success', async () => {
  const { el, doc, details } = page();
  el.accept = async () => { throw new TypeError('Offline'); };
  el.focusBlock('h1');
  key(doc.activeElement, 'Enter');
  const draft = box(el, 'h1');
  draft.value = 'Kept locally';
  key(draft, 'Enter');
  assert.ok(!draft.readOnly, 'it takes letters while the app thinks');
  await setImmediate();
  assert.deepEqual(details('error'), [{
    code: 'rejected', message: 'Offline', fields: [], rev: null, current: null, path: null, retryable: true,
  }]);
  assert.deepEqual(details('ops'), []);
  assert.equal(field(el, 'h1', 'heading'), 'Welcome');
  assert.equal(box(el, 'h1'), draft);
  assert.ok(!draft.readOnly);
  assert.equal(draft.value, 'Kept locally');
  assert.match(status(el).textContent, /not saved/);
  el.accept = async () => tokens(2);
  key(draft, 'Enter');
  await setImmediate();
  assert.equal(field(el, 'h1', 'heading'), 'Kept locally');
  assert.deepEqual(details('ops'), [{ ops: [wire('Kept locally', 'r1')], rev: 'r2' }]);
});

// A text that waits for the answer stays, also in another frame. Where it is drawn away before the no, it opens again
// with its words: test/letters-together.test.mjs.
test('0.2 keeps the exact inline draft open through a frame change and rejection, ready for retry', async () => {
  const { el, doc, details } = page();
  const calls = [];
  /** @type {(error: Error) => void} */ let reject;
  el.acceptor = (ops) => {
    calls.push(ops);
    return new Promise((_, fail) => { reject = fail; });
  };
  el.focusBlock('h1');
  key(doc.activeElement, 'Enter');
  const original = box(el, 'h1'), raw = '  Still   editing  ';
  original.value = raw;
  original.setSelectionRange(5, 5);
  key(original, 'Enter');
  el.frame = 'compact';
  assert.equal(el.querySelector('[data-slot="agility-canvas"]').getAttribute('data-frame'), 'compact');
  assert.equal(box(el, 'h1'), original);
  assert.equal(original.isConnected, true);
  assert.equal(original.value, raw);
  assert.equal(doc.activeElement, original);
  reject(new Error('Conflict'));
  await setImmediate();
  assert.deepEqual(calls, [[wire('Still editing', 'r1')]]);
  assert.equal(details('error').length, 1);
  assert.deepEqual(details('ops'), []);
  assert.equal(el.rev, 'r1');
  assert.equal(field(el, 'h1', 'heading'), 'Welcome');
  assert.equal(el.undo(), false);
  assert.equal(box(el, 'h1'), original);
  assert.equal(original.value, raw);
  assert.deepEqual([original.selectionStart, original.selectionEnd], [5, 5]);
  assert.ok(!original.readOnly);
  assert.equal(doc.activeElement, original);
  assert.match(status(el).textContent, /words stay in the box/);
  el.acceptor = async () => tokens(2);
  key(original, 'Enter');
  await setImmediate();
  assert.equal(box(el, 'h1'), undefined);
  assert.equal(field(el, 'h1', 'heading'), 'Still editing');
  assert.deepEqual(details('ops'), [{ ops: [wire('Still editing', 'r1')], rev: 'r2' }]);
});

test('a refused draft follows its block across repaints without stealing focus or crossing sections', async () => {
  for (const replace of [false, true]) {
    const { el, doc, details } = page();
    el.acceptor = async () => { throw new Error('Conflict'); };
    el.focusBlock('h1');
    key(doc.activeElement, 'Enter');
    const draft = box(el, 'h1');
    draft.value = 'Local draft';
    key(draft, 'Enter');
    el.frame = 'compact';
    if (replace) el.section = createM1Page();
    else el.frame = 'wide';
    el.focusBlock('p1');
    const focused = doc.activeElement;
    await setImmediate();
    assert.equal(doc.activeElement, focused);
    assert.deepEqual(el.selected, ['p1']);
    assert.equal(box(el, 'h1')?.value, replace ? undefined : 'Local draft');
    assert.deepEqual(details('ops'), []);
  }
});

test('replacing the contract or section invalidates both revision tokens from an in-flight edit', async () => {
  for (const change of ['contract', 'section']) {
    const { el, details } = page();
    el.accept = async () => tokens(2);
    assert.ok(el.apply(edit));
    if (change === 'contract') el.contract = 'future';
    else el.section = createM1Page();
    await setImmediate();
    assert.equal(el.readOnly, change === 'contract');
    assert.equal(el.rev, change === 'contract' ? 'r1' : '0');
    assert.deepEqual(el.fieldRevs, {});
    assert.deepEqual(details('ops'), []);
    assert.equal(field(el, 'h1', 'heading'), 'Welcome');
  }
});

test('a rejection invokes onRejected exactly once, even when it carries a revision', async () => {
  const fault = { status: 422, code: 'field_revision_conflict', ...tokens(5) };
  for (const accept of [() => { throw fault; }, async () => { throw fault; }, async () => fault]) {
    const errors = [], accepted = [];
    acceptBatch(accept, [wire('Hello', 'r1')], 'r1', { ifFieldRev: {} },
      (rev) => accepted.push(rev), (err) => errors.push(err));
    await setImmediate();
    assert.deepEqual(errors, [fault]);
    assert.deepEqual(accepted, []);
  }
});

test('0.2 proof stays tied to the accepted revision through a conflict', async () => {
  const { el, details } = page();
  const proofs = [];
  el.addEventListener('bp-agility:proof', (event) => proofs.push(/** @type {CustomEvent} */ (event).detail));
  el.proofProvider = async ({ rev }) => ({ status: 'pass', rev });
  assert.deepEqual(await el.proof(), { status: 'pass', rev: 'r1' });
  assert.deepEqual(proofs, [{ bundle: { status: 'pass', rev: 'r1' } }]);
  el.accept = async () => Response.json({
    error: 'conflict', message: 'Changed', current: false, path, rev: 'r9',
  }, { status: 409 });
  assert.ok(el.apply(edit));
  assert.equal(el.isProofClean(), false);
  await setImmediate();
  assert.equal(el.isProofClean(), true);
  assert.deepEqual(details('error'), [{
    code: 'conflict', message: 'Changed', current: false, path, rev: 'r9', fields: [], retryable: false,
  }]);
  el.accept = async () => tokens(2);
  assert.ok(el.apply(edit));
  await setImmediate();
  assert.equal(el.isProofClean(), false);
});

test('unknown embed versions never boot the standalone draft and reset handlers', async (t) => {
  const { el } = mount({ contract: 'future' });
  const fetch = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected standalone request'));
  const querySelector = t.mock.fn(() => el);
  Object.assign(globalThis, { document: { querySelector } });
  try {
    await import('./standalone.js');
    assert.equal(querySelector.mock.callCount(), 1);
    assert.equal(fetch.mock.callCount(), 0);
  } finally { Reflect.deleteProperty(globalThis, 'document'); }
});

test('a field revision refresh supersedes an outstanding save and fences the next edit', async () => {
  const { el, details } = page();
  const seen = [];
  el.accept = async (_, fence) => { seen.push(fence); return tokens(seen.length + 1); };
  assert.ok(el.apply(edit));
  const fresh = { [path]: 10 };
  el.fieldRevs = fresh;
  fresh[path] = 11;
  assert.ok(el.apply(edit));
  await setImmediate();
  assert.deepEqual(seen, [
    { ifRev: 'r1', ifFieldRev: { [path]: 1 } }, { ifRev: 'r1', ifFieldRev: { [path]: 10 } },
  ]);
  assert.deepEqual(details('ops'), [{ ops: [wire('Hello', 'r1')], rev: 'r3' }]);
  assert.deepEqual(el.fieldRevs, tokens(3).field_revs);
});
