import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import * as manifest from './surface-manifest.js';
import { digest } from './surface-manifest-data.js';

// What the manifest finds on a prototype the page planted: never a member the caller left out, and never a toJSON
// or a replaced Hash member. Caller data of any shape, as a host may pass it.
const buildSurfaceManifest = /** @type {(input: unknown, options?: unknown) =>
  ReturnType<typeof manifest.buildSurfaceManifest>} */ (manifest.buildSurfaceManifest);
const fingerprintSurfaceSnapshot = /** @type {(doc: unknown, schema?: unknown) =>
  ReturnType<typeof manifest.fingerprintSurfaceSnapshot>} */ (manifest.fingerprintSurfaceSnapshot);

const doc = { _rev: '1', fields: { title: 'Kites' }, blocks: [{ type: 'heading', id: 'title', text: 'Kites' }] };
const schema = { type: 'page', fields: [{ name: 'title', type: 'string', title: 'Title' }] };
const base = fingerprintSurfaceSnapshot(doc, schema);

/** Runs `get` with `members` planted on `target`, removed again before any assertion. @param {object} target
 * @param {Record<string, unknown>} members @param {() => unknown} get */
function planted(target, members, get) {
  const before = new Map(Object.keys(members).map((key) => [key, Object.getOwnPropertyDescriptor(target, key)]));
  for (const key of Object.keys(members)) Object.defineProperty(target, key, { value: members[key], configurable: true,
    writable: true, enumerable: false });
  try {
    return get();
  } finally {
    for (const [key, entry] of before) {
      if (entry) Object.defineProperty(target, key, entry);
      else Reflect.deleteProperty(target, key);
    }
  }
}

test('a planted toJSON never runs and never changes a fingerprint', () => {
  let ran = 0;
  const toJSON = () => (ran++, 'planted');
  const got = planted(Object.prototype, { toJSON }, () => planted(Array.prototype, { toJSON },
    () => fingerprintSurfaceSnapshot(doc, schema)));
  assert.deepEqual(got, base);
  assert.equal(ran, 0);
});

test('Hash members replaced after load change nothing', () => {
  const HASH = Object.getPrototypeOf(createHash('sha256'));
  const got = planted(HASH, { update() { return this; }, digest: () => 'planted' },
    () => fingerprintSurfaceSnapshot(doc, schema));
  assert.deepEqual(got, base);
});

test('evidence, checkpoints and stamps the caller left out are never found on Object.prototype', () => {
  const sourceFingerprint = base.sourceFingerprint, artifactFingerprint = 'sha256:' + 'a'.repeat(64);
  const checkpoint = { sourceFingerprint, artifactFingerprint, parity: { surface: 'web', ok: true }, fields: [] };
  const taste = { ok: false };
  const bare = { schema };
  const empty = { schema, evidence: { web: {}, email: {}, tui: {} } };
  const clean = [buildSurfaceManifest(doc, bare), buildSurfaceManifest(doc, empty), buildSurfaceManifest(doc)];
  const got = planted(Object.prototype, { evidence: { web: { checkpoint } }, checkpoint, taste },
    () => [buildSurfaceManifest(doc, bare), buildSurfaceManifest(doc, empty), buildSurfaceManifest(doc)]);
  assert.deepEqual(got, clean);
  assert.deepEqual(clean[0].surfaces.web.blockers, ['artifact-missing']);
  assert.equal(clean[1].surfaces.email.stage2.status, 'pending');
});

/** Evidence that passes for every surface by its checkpoint, with an Email candidate that lacks coverage. */
function shipped() {
  const { sourceFingerprint } = fingerprintSurfaceSnapshot(bound, boundSchema);
  /** @param {string} surface @param {string} digit @param {unknown[]} fields */
  const artifact = (surface, digit, fields) => ({ sourceFingerprint, artifactFingerprint: 'sha256:' + digit.repeat(64),
    parity: { surface, ok: true, issues: [] }, fields });
  const refs = [{ blockId: 'title', field: 'title' }];
  return { schema: boundSchema, evidence: { web: { checkpoint: artifact('web', 'a', refs) },
    email: { checkpoint: artifact('mail', 'b', refs), candidate: artifact('email', 'c', []) },
    tui: { checkpoint: artifact('tui', 'd', refs) } } };
}
const bound = { fields: { title: 'Kites' }, blocks: [{ type: 'heading', id: 'title', binding: { field: 'title' } }] };
const boundSchema = { type: 'page', fields: [{ name: 'title', type: 'string', title: 'Title', required: true }] };

test('a Taste review the caller left out is never found on Object.prototype by the build plan', () => {
  const clean = buildSurfaceManifest(bound, shipped());
  const got = planted(Object.prototype, { taste: { ok: true, violations: [] } },
    () => buildSurfaceManifest(bound, shipped()));
  assert.equal(clean.ready, true);
  assert.deepEqual(got, clean);
});

test('evidence given as a list reads as empty, and a planted checkpoint getter never runs', () => {
  const options = { ...shipped() };
  options.evidence = { ...options.evidence, email: /** @type {never} */ ([]) };
  const clean = buildSurfaceManifest(bound, options);
  let ran = 0;
  const getter = { get() { ran++; return shipped().evidence.email.checkpoint; }, configurable: true };
  Object.defineProperty(Object.prototype, 'checkpoint', getter);
  /** @type {unknown} */ let got;
  try {
    got = buildSurfaceManifest(bound, options);
  } finally {
    Reflect.deleteProperty(Object.prototype, 'checkpoint');
  }
  assert.equal(ran, 0);
  assert.equal(clean.ready, false);
  assert.deepEqual(got, clean);
});

test('the digest writes the JSON text JSON.stringify writes, skipped members included', () => {
  /** @param {unknown} value */
  const json = (value) => 'sha256:' + createHash('sha256').update(JSON.stringify(value)).digest('hex');
  assert.equal(digest({ a: undefined }), digest({}));
  for (const value of [{ a: undefined, b: 1 }, [undefined, 2], { 2: 'x', b: [true, null, -0, 'é'] }, 'text', null]) {
    assert.equal(digest(value), json(value));
  }
});
