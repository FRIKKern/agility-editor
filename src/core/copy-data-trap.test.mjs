// copyData is the door untrusted data comes in by. A proxy trap may throw anything: a revoked proxy, on which
// `instanceof` itself throws, or a forged error whose prototype claims to be the reader's own refusal and whose every
// read throws. copyData throws a fresh TypeError in its place, so each reader built on it answers with a data
// finding, never a throw past it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gateProposal } from './agent-proposal.js';
import { admitComposition } from './composition-admission.js';
import { buildSurfaceExport } from './surface-export.js';
import { auditFluidImport } from '../ops/import-fe.js';
import { OpRefused } from '../ops/place.js';
import { copyData, IntentError } from '../model/intent.js';

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
/** @param {Function} Kind @returns {() => object} */
const forged = (Kind) => () => new Proxy({}, {
  getPrototypeOf: () => Kind.prototype, get() { throw new Error('read a forged refusal'); },
});
const THROWN = { 'a revoked proxy': revoked, 'a forged OpRefused': forged(OpRefused),
  'a forged IntentError': forged(IntentError) };
/** Data-looking records whose traps throw `thrown()`: ownKeys, getPrototypeOf, a descriptor, a list's length.
 * @param {() => unknown} thrown */
const hostile = (thrown) => [
  new Proxy({}, { getPrototypeOf: () => Object.prototype, ownKeys() { throw thrown(); } }),
  new Proxy({}, { getPrototypeOf() { throw thrown(); } }),
  new Proxy({ a: 1 }, { getOwnPropertyDescriptor() { throw thrown(); } }),
  new Proxy([], { get() { throw thrown(); } }),
];
/** @returns {[string, unknown][]} each hostile value at the root and nested */
const cases = () => Object.entries(THROWN).flatMap(([name, thrown]) => hostile(thrown).flatMap((proxy, i) => [
  /** @type {[string, unknown]} */ ([`${name} from trap ${i}`, proxy]),
  /** @type {[string, unknown]} */ ([`${name} from trap ${i}, nested`, { list: [proxy] }]),
]));

const section = { type: 'section', id: 's', blocks: [{ id: 'a', type: 'text' }], layout: {
  mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 12, ref: true } },
  relations: [] } };
const proposal = { actor: 'bot', docId: 'drafts.x', ops: [{ op: 'unrelate', index: 0 }] };

test('the hostile values really do break instanceof or a read, so the readers are tested against the edge case', () => {
  assert.throws(() => revoked() instanceof OpRefused, TypeError);
  assert.equal(forged(OpRefused)() instanceof OpRefused, true);
  assert.throws(() => forged(OpRefused)().findings, /read a forged refusal/);
  assert.equal(cases().length, 24);
});

test('copyData throws a fresh TypeError for each, never the thrown value', () => {
  const invalid = () => { throw new RangeError('not data'); };
  for (const [name, value] of cases())
    assert.throws(() => copyData(value, 'v', invalid), (/** @type {unknown} */ error) =>
      Object.getPrototypeOf(error) === TypeError.prototype &&
      /** @type {TypeError} */ (error).message === 'cannot be read as JSON data', name);
});

test('gateProposal refuses each, as the proposal or the section, with a data finding', () => {
  for (const [name, value] of cases())
    for (const gate of [gateProposal(section, value), gateProposal(value, proposal)]) {
      assert.equal(gate.ok, false, name);
      assert.equal(gate.ok === false && gate.reason, 'invalid-proposal', name);
    }
});

test('admitComposition and auditFluidImport refuse each with a finding', () => {
  for (const [name, value] of cases()) {
    const admission = admitComposition(value);
    assert.equal(admission.ok, false, name);
    assert.ok(!admission.ok && admission.findings.length, name);
    for (const audit of [auditFluidImport(value), auditFluidImport(section, value)])
      assert.ok(!audit.ok && audit.findings.length, name);
  }
});

test('buildSurfaceExport refuses each, as the section or the options, with a Web finding', () => {
  for (const [name, value] of cases()) {
    const asSection = buildSurfaceExport(value), asOptions = buildSurfaceExport(section, value);
    assert.equal(asSection.ok, false, name);
    assert.equal(asSection.web.snapshot, null, name);
    assert.ok(asSection.web.findings.length, name);
    // Its reader takes a list's length by descriptor, never by `get`: an empty list whose only trap is `get` is read
    // as the empty list it is, so as an option it is plain data, and the Web snapshot is built.
    const unmet = name.endsWith('trap 3, nested');
    assert.equal(asOptions.web.snapshot === null, !unmet, name);
    assert.equal(asOptions.web.findings.length > 0, !unmet, name);
  }
});

test('a list whose length coerces by throwing is refused before any arithmetic', () => {
  const length = { [Symbol.toPrimitive]() { throw revoked(); } };
  const list = () => new Proxy([], { get: (target, key) => key === 'length' ? length : Reflect.get(target, key) });
  // A throw is caught here, never inspected: the runner itself would read a thrown revoked proxy and fault.
  const caught = (/** @type {() => unknown} */ run) => { try { return run(); } catch (error) { return error; } };
  const refusal = new RangeError('not data');
  for (const value of [list(), { list: [list()] }]) {
    assert.equal(caught(() => copyData(value, 'v', () => { throw refusal; })), refusal);
    for (const gate of [gateProposal(section, value), gateProposal(value, proposal)])
      assert.equal(gate.ok === false && gate.reason, 'invalid-proposal');
    assert.equal(admitComposition(value).ok, false);
    assert.equal(auditFluidImport(value).ok, false);
    assert.equal(buildSurfaceExport(value).ok, false);
  }
});
