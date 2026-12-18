import assert from 'node:assert/strict';
import test from 'node:test';
import { assemblePublishProof } from './publish-proof.js';

const docId = 'event-guide', rev = 'rev-7';
const verdict = (surface) => ({ docId, rev, surface, status: 'pass' });
const approval = (surface) => ({
  docId, rev, surface, status: 'approved',
  capture: { id: 'cap-1' }, audit: { captureId: 'cap-1', ok: true, issues: [] },
});
const fixture = () => ({
  docId, rev,
  doc: { id: docId, _rev: rev, fields: { heading: 'Entry guide' } },
  schema: { type: 'page', fields: [{ name: 'heading', type: 'text', title: 'Heading' }] },
  stage1: { web: verdict('web'), email: verdict('email'), tui: verdict('tui') },
});
const issue = (code, path, message) => ({ code, path, message });
const noData = (path) => issue('proof-data', path, 'Expected a JSON data record');
const noMap = issue('proof-surfaces', 'stage1', 'Expected a Tier-1 surface map');
const noDoc = issue('proof-data', 'doc', 'Expected a document record');
const values = Object.values, isFrozen = Object.isFrozen;

function frozen(value) {
  if (value === null || typeof value !== 'object') return true;
  return isFrozen(value) && values(value).every(frozen);
}

/** Installs each [target, key, descriptor], runs `run`, then puts every original descriptor back. */
function patched(patches, run) {
  const saved = patches.map(([target, key]) => [target, key, Object.getOwnPropertyDescriptor(target, key)]);
  try {
    for (const [target, key, descriptor] of patches) Object.defineProperty(target, key, descriptor);
    return run();
  } finally {
    for (const [target, key, descriptor] of saved.reverse()) {
      if (descriptor) Object.defineProperty(target, key, descriptor);
      else delete target[key];
    }
  }
}
const data = (value) => ({ value, writable: true, enumerable: false, configurable: true });
const throws = () => { throw new Error('hostile'); };
const hostile = (target, traps = ['getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor', 'get', 'has']) =>
  new Proxy(target, Object.fromEntries(traps.map((trap) => [trap, throws])));

test('built-ins replaced after load change neither the stage, the payload nor the freeze', () => {
  const input = { ...fixture(), stage2: { web: approval('web') } };
  const payload = assemblePublishProof(input).canonicalPayload;
  const result = patched([
    [Object, 'freeze', data((value) => value)],
    [Object, 'values', data(() => [])],
    [JSON, 'stringify', data(() => '"poisoned"')],
    [Reflect, 'apply', data(throws)],
  ], () => assemblePublishProof(input));
  assert.equal(result.stage, 2);
  assert.equal(result.canonicalPayload, payload);
  assert.deepEqual(result.blockers, []);
  assert.equal(frozen(result), true);
});

test('a polluted prototype supplies no Stage 2 entry, no toJSON and no index setter', () => {
  const ok = patched([
    [Object.prototype, 'web', data(approval('web'))],
    [Object.prototype, 'toJSON', data(() => 'polluted')],
    [Array.prototype, 'toJSON', data(() => 'polluted')],
  ], () => assemblePublishProof(fixture()));
  assert.equal(ok.stage, 1);
  assert.equal(ok.surfaces.web.overlay, null);
  assert.equal(JSON.parse(ok.canonicalPayload).surfaces.web.checkpoint.status, 'pass');
  assert.equal(JSON.parse(ok.canonicalPayload).doc.fields.heading, 'Entry guide');

  const { doc, ...input } = fixture();
  const blocked = patched([[Array.prototype, '0', { set: throws, configurable: true }]],
    () => assemblePublishProof(input));
  assert.deepEqual(blocked.blockers, [noDoc]);
  assert.equal(blocked.eligible, false);
});

test('a hostile or revoked proxy is refused as data, its throw never passed on', () => {
  const input = hostile({});
  assert.deepEqual(assemblePublishProof(input).blockers, [
    issue('proof-scope', 'docId', 'Expected the current document ID'),
    issue('proof-scope', 'rev', 'Expected the current revision'),
    noDoc, noData('schema'), noMap, noData('stage1.web'), noData('stage1.email'), noData('stage1.tui'),
  ]);

  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const result = assemblePublishProof({
    ...fixture(), doc: proxy, stage1: hostile({}, ['ownKeys']), stage2: { web: hostile({}) },
  });
  assert.deepEqual(result.blockers, [
    noDoc, noMap, noData('stage1.web'),
    issue('taste-status', 'stage2.web.status', 'Expected a pending, rejected or approved Taste review'),
    noData('stage1.email'), noData('stage1.tui'),
  ]);
  assert.equal(result.canonicalPayload, null);
});

test('a list is copied by its own canonical indices, never by its get trap', () => {
  for (const key of ['-1', '01', '0.5', '-0']) {
    let gets = 0;
    const list = new Proxy([1], { ownKeys: () => [key, 'length'], get: () => (gets += 1) });
    const input = fixture();
    input.doc.fields.list = list;
    const result = assemblePublishProof(input);
    assert.deepEqual(result.blockers, [issue('proof-data', 'doc.fields.list', 'expected a dense list')], key);
    assert.equal(gets, 0, key);
  }
});

test('an approval is kept only when its copy still says approved', () => {
  let reads = 0;
  const review = new Proxy(approval('web'), {
    getOwnPropertyDescriptor(target, key) {
      const entry = Reflect.getOwnPropertyDescriptor(target, key);
      if (key === 'status' && entry) entry.value = (reads += 1) === 1 ? 'approved' : 'rejected';
      return entry;
    },
  });
  const result = assemblePublishProof({ ...fixture(), stage2: { web: review } });
  assert.deepEqual(result.blockers, [
    issue('taste-status', 'stage2.web.status', 'Expected a pending, rejected or approved Taste review'),
  ]);
  assert.equal(result.stage, null);
});

test('an Email entry under both names is refused even when the key list hides one', () => {
  const stage2 = new Proxy({ email: approval('email'), mail: { status: 'rejected' } }, { ownKeys: () => ['email'] });
  const result = assemblePublishProof({ ...fixture(), stage2 });
  assert.deepEqual(result.blockers, [
    issue('proof-surface', 'stage2.email', 'Supply one Email entry per stage'),
    issue('taste-status', 'stage2.email.status', 'Expected a pending, rejected or approved Taste review'),
  ]);
});

test('a planted toJSON cannot add to the schema copy the payload is written from', () => {
  const input = fixture(), payload = assemblePublishProof(input).canonicalPayload;
  const result = patched([[Object.prototype, 'toJSON', data(function plant() {
    Reflect.set(this, 'extra', hostile({}));
    return this;
  })]], () => assemblePublishProof(input));
  assert.deepEqual(result.blockers, []);
  assert.equal(result.canonicalPayload, payload);
  assert.equal(Object.hasOwn(result.surfaces.web.checkpoint, 'extra'), false);
});
