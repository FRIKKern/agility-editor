import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';
import { BpAgility, elements, mount } from './embed-harness.mjs';

/** @returns {import('../ops/place.js').PlaceOp} */
function move(id = 'h1', area = [1, 3, 4, 13]) { return { op: 'place', frame: 'wide', id, area }; }
const areaOf = (el, id = 'h1') => el.section.layout.frames.wide.places[id].area;

function deferredAccept() {
  /** @type {(result: {rev: string}) => void} */ let resolve;
  /** @type {(error: Error) => void} */ let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function assertError(errors, code) {
  assert.deepEqual(errors, [{ code, message: errors[0]?.message }]);
  assert.match(errors[0].message, /\S/);
}

test('registers bp-agility and reflects the 0.1 host attributes and defaults', () => {
  assert.equal(elements.get('bp-agility'), BpAgility);
  const { el, details } = mount();
  assert.equal(el.docId, '');
  assert.equal(el.getAttribute('dataset'), null);
  assert.equal(el.frame, 'wide');
  assert.equal(el.skin, 'neutral');
  assert.equal(el.scheme, 'system');
  assert.equal(el.contract, '0.1');
  assert.equal(el.readOnly, false);
  assert.equal(el.getAttribute('data-skin'), 'neutral');
  assert.equal(el.getAttribute('data-color-scheme'), 'system');
  assert.equal(el.hasAttribute('data-readonly'), false);
  assert.deepEqual(details('ready'), [{ contract: '0.1' }]);

  el.docId = 'page-home';
  el.setAttribute('dataset', 'production');
  el.setAttribute('frame', 'compact');
  el.setAttribute('skin', 'ember');
  el.setAttribute('scheme', 'dark');
  el.setAttribute('readonly', '');
  assert.equal(el.getAttribute('doc-id'), 'page-home');
  assert.equal(el.getAttribute('dataset'), 'production');
  assert.equal(el.frame, 'compact');
  assert.equal(el.getAttribute('data-skin'), 'ember');
  assert.equal(el.getAttribute('data-color-scheme'), 'dark');
  assert.equal(el.readOnly, true);
  assert.equal(el.hasAttribute('data-readonly'), true);
  el.removeAttribute('skin');
  el.removeAttribute('scheme');
  el.removeAttribute('readonly');
  assert.equal(el.getAttribute('data-skin'), 'neutral');
  assert.equal(el.getAttribute('data-color-scheme'), 'system');
  assert.equal(el.hasAttribute('data-readonly'), false);
});

test('standalone M1 page supports focus, apply, undo and redo', () => {
  const { el, doc, details } = mount();
  const op = move();
  const initial = areaOf(el);
  assert.equal(el.focusBlock('h1'), true);
  assert.equal(doc.activeElement?.getAttribute('data-block-id'), 'h1');
  assert.equal(el.focusBlock('missing'), false);
  assert.deepEqual(details('select'), [{ ids: ['h1'] }]);

  assert.equal(el.apply([op]), true);
  assert.deepEqual(areaOf(el), op.area);
  assert.deepEqual(details('ops'), [{ ops: [{ ...op, section: 's1', ifRev: '0' }], rev: '1' }]);
  el.readOnly = true;
  assert.equal(el.undo(), false);
  el.readOnly = false;
  assert.equal(el.undo(), true);
  assert.deepEqual(areaOf(el), initial);
  el.readOnly = true;
  assert.equal(el.redo(), false);
  el.readOnly = false;
  assert.equal(el.redo(), true);
  assert.deepEqual(areaOf(el), op.area);
  assert.deepEqual(details('ops').map(({ ops, rev }) => [ops[0].ifRev, rev]), [['0', '1'], ['1', '2'], ['2', '3']]);
  assert.equal(el.rev, '3');
  assert.deepEqual(details('error'), []);
});

test('apply(ops, label?): the label names the undo step, and without it the step is "Edit"', () => {
  const { el } = mount();
  assert.equal(el.apply([move()], 'Moved a block'), true);
  assert.equal(el.undo(), true);
  assert.equal(el.redoTitle(), 'Redo Moved a block');
  assert.equal(el.redo(), true);
  assert.equal(el.apply(move('h1', [1, 2, 4, 12])), true);
  assert.equal(el.undo(), true);
  assert.equal(el.redoTitle(), 'Redo Edit');
});

test('a stale batch is refused whole: a remove of a missing block does not pass as Patch\'s no-op', () => {
  const { el, details } = mount();
  const before = el.section;
  assert.equal(el.apply([move(), { op: 'remove-block', id: 'gone' }]), false);
  assertError(details('error'), 'block');
  assert.deepEqual(details('ops'), []);
  assert.deepEqual(el.section, before, 'the move riding the same batch is not applied either');
});

test('append-block is refused: Patch puts it at the page\'s top level, outside the section', () => {
  const { el, details } = mount();
  const before = el.section;
  assert.equal(el.apply([{ op: 'append-block', block: { id: 'x1', type: 'divider' } }]), false);
  assertError(details('error'), 'append-block');
  assert.match(details('error')[0].message, /top level/);
  assert.deepEqual(el.section, before);
});

for (const binding of ['doc-id', 'dataset']) {
  test(`${binding} alone requires an acceptor`, () => {
    const { el, details } = mount({ [binding]: 'bound' }, { ...createM1Page(), _rev: 'server-1' });
    const before = el.section;
    assert.equal(el.apply([move()]), false);
    assertError(details('error'), 'no-acceptor');
    assert.deepEqual(details('ops'), []);
    assert.deepEqual(el.section, before);
    assert.equal(el.rev, 'server-1');
    assert.equal(el.undo(), false);
  });
}

test('readonly blocks edits even with an acceptor', () => {
  const { el, details } = mount({ 'doc-id': 'page-home', readonly: '' });
  let calls = 0;
  el.accept = () => { calls += 1; return { rev: 'server-2' }; };
  const before = el.section;
  assert.equal(el.apply([move()]), false);
  assert.equal(calls, 0);
  assertError(details('error'), 'readonly');
  assert.deepEqual(details('ops'), []);
  assert.deepEqual(el.section, before);
  assert.equal(el.rev, '0');
});

test('bound batches wait for acceptance, clone ops and preserve the host contract through undo and redo', async () => {
  const attrs = { 'doc-id': 'page-home', dataset: 'production', contract: '0.1' };
  const { el, details } = mount(attrs, { ...createM1Page(), _rev: 'server-1' });
  const before = el.section;
  const batch = [move(), move('p1', [4, 3, 7, 13])];
  const expected = batch.map((op) => ({ ...structuredClone(op), section: 's1', ifRev: 'server-1' }));
  let request = deferredAccept();
  let submitted = [], fence = '';
  el.accept = (ops, ifRev) => { submitted = ops; fence = ifRev; return request.promise; };

  assert.deepEqual(details('ready'), [{ contract: '0.1' }]);
  assert.equal(el.apply(batch), true);
  assert.deepEqual(submitted, expected);
  assert.equal(fence, 'server-1');
  assert.deepEqual(details('ops'), []);
  assert.deepEqual(el.section, before);
  assert.equal(el.rev, 'server-1');
  assert.equal(Object.hasOwn(batch[0], 'ifRev'), false);
  batch[0].area[1] = 4;
  batch.pop();
  submitted[0].area[1] = 5;
  request.resolve({ rev: 'server-2' });
  await setImmediate();

  const accepted = details('ops');
  assert.deepEqual(accepted, [{ ops: expected, rev: 'server-2' }]);
  assert.equal(el.rev, 'server-2');
  assert.equal(el.getAttribute('contract'), '0.1');
  accepted[0].ops[0].area[1] = 6;
  const after = el.section;
  assert.deepEqual(areaOf(el), expected[0].area);
  assert.deepEqual(areaOf(el, 'p1'), expected[1].area);

  const history = /** @type {const} */ ([
    ['undo', 'server-2', 'server-3', after, before],
    ['redo', 'server-3', 'server-4', before, after],
  ]);
  for (const [method, prior, next, pending, settled] of history) {
    const count = details('ops').length;
    request = deferredAccept();
    assert.equal(el[method](), true);
    assert.equal(fence, prior);
    assert.deepEqual(submitted.map((op) => op.ifRev), [prior, prior]);
    assert.equal(details('ops').length, count);
    assert.equal(el.rev, prior);
    assert.deepEqual(el.section, pending);
    request.resolve({ rev: next });
    await setImmediate();
    assert.deepEqual(details('ops').slice(count), [{ ops: submitted, rev: next, history: method }]);
    assert.equal(el.rev, next);
    assert.deepEqual(el.section, settled);
    assert.equal(el.getAttribute('contract'), '0.1');
  }
  assert.deepEqual(details('ready'), [{ contract: '0.1' }]);
  assert.deepEqual(details('error'), []);
});

for (const [attr, staleAccepts] of Object.entries({ 'doc-id': true, dataset: false })) {
  test(`changing ${attr} invalidates a pending undo and permits a fresh request`, async () => {
    const { el, details } = mount({ 'doc-id': 'page-home', dataset: 'production' });
    const before = el.section;
    el.accept = () => ({ rev: 'server-1' });
    assert.equal(el.apply(move()), true);
    const edited = el.section;
    const stale = deferredAccept(), fresh = deferredAccept();
    el.accept = () => stale.promise;
    assert.equal(el.undo(), true);

    el.setAttribute(attr, 'replacement');
    el.accept = () => fresh.promise;
    assert.equal(el.undo(), true);
    if (staleAccepts) stale.resolve({ rev: 'stale' });
    else stale.reject(new Error('Stale request'));
    await setImmediate();
    assert.equal(el.rev, 'server-1');
    assert.deepEqual(el.section, edited);
    assert.equal(details('ops').length, 1);
    assert.deepEqual(details('error'), []);

    fresh.resolve({ rev: 'server-2' });
    await setImmediate();
    assert.equal(el.rev, 'server-2');
    assert.deepEqual(el.section, before);
    assert.deepEqual(details('ops').map(({ rev }) => rev), ['server-1', 'server-2']);
    assert.deepEqual(details('error'), []);
  });
}

test('0.2 preserves the local placement and fences on a 422 field_revision_conflict', async () => {
  const path = 's1.layout.frames.wide.places.h1';
  const current = { area: [3, 4, 6, 14], z: 2 };
  const conflict = {
    code: 'field_revision_conflict', message: 'Placement changed',
    fields: [{ path, current }], rev: 'server-3', retryable: false,
  };
  const { el, details } = mount({ contract: '0.2' }, { ...createM1Page(), _rev: 'server-1' });
  el.fieldRevs = { [path]: 'field-1' };
  const before = el.section;
  const calls = [];
  el.accept = async (ops, fence) => {
    calls.push({ ops, fence });
    throw { status: 422, ...conflict };
  };
  assert.deepEqual(details('ready'), [{ contract: '0.2' }]);
  assert.equal(el.apply(move()), true);
  await setImmediate();
  assert.deepEqual(calls, [{
    ops: [{ ...move(), section: 's1', ifRev: 'server-1' }],
    fence: { ifRev: 'server-1', ifFieldRev: { [path]: 'field-1' } },
  }]);
  assert.deepEqual(details('error'), [{ ...conflict, path, current }]);
  assert.deepEqual(details('ops'), []);
  assert.deepEqual(el.section, before);
  assert.equal(el.rev, 'server-1');
  assert.deepEqual(el.fieldRevs, { [path]: 'field-1' });
  assert.equal(el.undo(), false);
  assert.equal(el.redo(), false);
});

for (const contract of ['0.0', '0.3', '', ' 0.1']) {
  test(`unknown contract "${contract}" fails read-only without announcing ready`, () => {
    const { el, details } = mount({ contract });
    let calls = 0;
    el.accept = () => { calls++; return 'bad'; };
    assert.equal(el.readOnly, true);
    el.readOnly = false;
    assert.equal(el.hasAttribute('data-readonly'), true);
    assert.equal(details('error')[0].code, 'unsupported-contract');
    assert.deepEqual(details('ready'), []);
    assert.equal(el.apply(move()), false);
    assert.equal(el.undo(), false);
    assert.equal(el.redo(), false);
    assert.equal(calls, 0);
    assert.deepEqual(details('ops'), []);
    el.contract = '0.2';
    assert.equal(el.readOnly, false);
    assert.deepEqual(details('ready'), [{ contract: '0.2' }]);
  });
}
