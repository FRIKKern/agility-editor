// A proxy trap may throw anything, including a revoked proxy, on which `instanceof` itself throws a TypeError, or a
// value whose prototype claims to be the reader's own error. The stored-data readers tell their own refusals apart by
// identity, so each of these is a clean data finding: never a fault of another kind, never a throw past the reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrateSection, readStoredSection, StoredSectionError } from './migrate-section.js';
import { readSite } from './site.js';
import { auditSiteStyles } from './site-styles.js';

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};
/** Passes `instanceof StoredSectionError`, but any read of it throws.
 * @returns {any} */
const forged = () => new Proxy({}, {
  getPrototypeOf: () => StoredSectionError.prototype, get() { throw new Error('read a forged refusal'); },
});
/** A real StoredSectionError, but one this reader never raised, made unreadable after the fact. */
const foreign = () => Object.defineProperty(new StoredSectionError([{ code: 'x', path: '', message: 'm' }]),
  'message', { get() { throw new Error('read a foreign refusal'); } });

/** Plain-looking records whose traps throw `thrown()`, once from ownKeys and once from getPrototypeOf.
 * @param {() => unknown} thrown */
const hostile = (thrown) => [
  new Proxy({}, { getPrototypeOf: () => Object.prototype, ownKeys() { throw thrown(); } }),
  new Proxy({}, { getPrototypeOf() { throw thrown(); } }),
];
const THROWN = { 'a revoked proxy': revoked, 'a forged refusal': forged, 'a foreign refusal': foreign };
/** @returns {[string, unknown][]} every hostile value, at the root and nested in a block */
const cases = () => Object.entries(THROWN).flatMap(([name, thrown]) => hostile(thrown).flatMap((proxy, i) => [
  /** @type {[string, unknown]} */ ([`${name} from trap ${i} at the root`, proxy]),
  /** @type {[string, unknown]} */ ([`${name} from trap ${i} in a block`,
    { type: 'section', id: 's', blocks: [proxy], layout: { mode: 'stack' } }]),
]));

test('the hostile values really do break instanceof, so the readers below are tested against the edge case', () => {
  assert.throws(() => revoked() instanceof StoredSectionError, TypeError);
  assert.equal(forged() instanceof StoredSectionError, true);
  assert.throws(() => forged().message, /read a forged refusal/);
  assert.throws(() => foreign().message, /read a foreign refusal/);
  assert.equal(cases().length, 12);
});

test('migrateSection refuses each with a stored-data finding, a fresh refusal and never the thrown value', () => {
  for (const [name, stored] of cases()) {
    /** @type {any} */ let caught;
    assert.throws(() => migrateSection(stored), (error) => (caught = error, true), name);
    assert.ok(caught instanceof StoredSectionError, name);
    assert.deepEqual(Object.keys(caught), ['name', 'code', 'path', 'findings'], name);
    assert.deepEqual([caught.code, caught.path, caught.message], ['stored-data', 'section',
      'section: cannot be read as JSON data'], name);
    assert.deepEqual(caught.findings, [{ code: 'stored-data', path: '', message: 'cannot be read as JSON data' }]);
  }
});

test('readStoredSection returns the same data fault for each, and never throws', () => {
  for (const [name, stored] of cases()) {
    assert.deepEqual(readStoredSection(stored), { fault: 'section: cannot be read as JSON data' }, name);
  }
  assert.deepEqual(readStoredSection(revoked()), { fault: 'section: cannot be read as JSON data' });
});

test('readSite turns each into a site-data finding at the root, never a throw', () => {
  for (const [name, thrown] of Object.entries(THROWN)) {
    for (const proxy of hostile(thrown)) {
      for (const value of [proxy, { type: 'site', id: 'site', pages: [proxy] }]) {
        assert.deepEqual(readSite(value), { site: null, findings: [
          { code: 'site-data', path: '', message: 'a site is JSON data: a site is JSON data' }] }, name);
      }
    }
  }
});

test('auditSiteStyles turns each into one invalid-site-styles finding, never a throw', () => {
  for (const [name, thrown] of Object.entries(THROWN)) {
    for (const proxy of hostile(thrown)) {
      assert.deepEqual(auditSiteStyles({ skins: proxy }), { ok: false, pairs: 0, passed: 0, data: null, findings: [
        { code: 'invalid-site-styles', path: 'site',
          message: 'site styles are plain JSON data (cannot be read as JSON data)' }] }, name);
    }
  }
  // At the root, and as a skins list that is an array proxy, the root and cap checks read it before the copy does.
  const unreadable = { ok: false, pairs: 0, passed: 0, data: null, findings: [{ code: 'invalid-site-styles',
    path: 'site', message: 'site styles are plain JSON data (cannot be read as JSON data)' }] };
  // A throw is caught here, never inspected: the runner itself would read a thrown revoked proxy and fault.
  const audit = (/** @type {unknown} */ value) => { try { return auditSiteStyles(value); } catch { return 'threw'; } };
  /** @param {() => unknown} thrown */
  const arrays = (thrown) => [
    new Proxy([{ pairs: [] }], { getOwnPropertyDescriptor() { throw thrown(); } }),
    new Proxy([{ pairs: [] }], { getOwnPropertyDescriptor: (t, k) => k === '0' ? (() => { throw thrown(); })()
      : Reflect.getOwnPropertyDescriptor(t, k) }),
  ];
  for (const [name, thrown] of Object.entries(THROWN)) {
    for (const proxy of [...hostile(thrown), revoked()]) {
      assert.deepEqual(audit(proxy), unreadable, `${name} at the root`);
    }
    for (const skins of [...arrays(thrown), revoked()]) {
      assert.deepEqual(audit({ skins }), unreadable, `${name} as an array proxy of skins`);
    }
  }
  // Every read is by descriptor, so a get trap never runs: an empty list behind one is refused as empty, not thrown.
  for (const thrown of Object.values(THROWN)) {
    assert.deepEqual(auditSiteStyles({ skins: new Proxy([], { get() { throw thrown(); } }) }).findings,
      [{ code: 'empty-list', path: 'skins', message: 'skins names at least one entry' }]);
  }
  // A list over the cap found before a later skin throws is refused whole too, with the one finding.
  const long = Array.from({ length: 10_001 }, () => ({ kind: 'ui' }));
  const later = new Proxy([{ pairs: long }, {}], { getOwnPropertyDescriptor: (t, k) => k === '1'
    ? (() => { throw revoked(); })() : Reflect.getOwnPropertyDescriptor(t, k) });
  assert.deepEqual(audit({ skins: later }), unreadable);
  // The copy's own refusals still say what they refused.
  const cyclic = { skins: [{ pairs: [] }] };
  cyclic.skins[0].self = cyclic;
  assert.match(auditSiteStyles(cyclic).findings[0].message, /^site styles are plain JSON data \(site\.skins.*acyclic/);
});

test('a refusal from an earlier read, changed by its caller and thrown again from a trap, is not trusted', () => {
  /** @returns {any} */
  const earlier = () => {
    /** @type {any} */ let caught;
    assert.throws(() => migrateSection({ type: 'section', id: 's', blocks: {} }), (error) => (caught = error, true));
    assert.equal(caught.message, 'section.blocks: blocks is a list');
    return caught;
  };
  const unreadable = Object.defineProperty(earlier(), 'message', { get() { throw new Error('read a replayed one'); } });
  const rewritten = Object.assign(earlier(), { message: 'rewritten', code: 'rewritten', findings: [] });
  for (const replayed of [unreadable, rewritten]) {
    const trap = () => new Proxy({}, { getPrototypeOf: () => Object.prototype, ownKeys() { throw replayed; } });
    assert.deepEqual(readStoredSection(trap()), { fault: 'section: cannot be read as JSON data' });
    assert.throws(() => migrateSection(trap()), (error) => {
      assert.ok(error instanceof StoredSectionError && error !== replayed);
      assert.deepEqual([error.code, error.message], ['stored-data', 'section: cannot be read as JSON data']);
      return true;
    });
  }
});
