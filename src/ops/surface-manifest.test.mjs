import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSurfaceManifest, fingerprintSurfaceSnapshot } from './surface-manifest.js';

/** @typedef {import('./surface-manifest.js').ManifestOptions} Options */

const doc = {
  _rev: '7',
  fields: { intro: { title: 'First edition', image: { src: '/live.png', alt: 'A kite in flight' } }, visible: false },
  blocks: [{ type: 'section', id: 'intro', blocks: [
    { type: 'heading', id: 'title', binding: { field: 'intro.title' } },
    { type: 'figure', id: 'cover', binding: { field: 'intro.image' }, src: '/old.png', alt: 'An older cover' },
    { type: 'image', id: 'detail', child: { type: 'image', src: '/detail.png', alt: 'A kite spool' } },
    { type: 'cards', id: 'cards', items: [{ slots: { media: { alt: 'A map of the park' } } }] },
  ] }],
};

/** @type {Options['schema']} */
const schema = { type: 'page', fields: [
  { name: 'intro.title', type: 'string', title: 'Title', required: true },
  { name: 'intro.image', type: 'image', title: 'Cover' },
  { name: 'visible', type: 'boolean', title: 'Visible' },
] };
const refs = [{ blockId: 'title', field: 'intro.title' }, { blockId: 'cover', field: 'intro.image' }];
const id = (digit) => 'sha256:' + digit.repeat(64);

/** @returns {Options} */
function evidenceFor(source = doc, fields = schema) {
  const { sourceFingerprint } = fingerprintSurfaceSnapshot(source, fields);
  const artifact = (surface, digit) => ({ sourceFingerprint, artifactFingerprint: id(digit),
    parity: { surface, ok: true, issues: [] }, fields: structuredClone(refs) });
  const checkpoint = artifact('mail', 'b');
  const candidate = artifact('email', 'c');
  return { schema: fields, evidence: {
    web: { checkpoint: artifact('web', 'a') },
    email: { checkpoint, candidate, taste: {
      surface: 'email', sourceFingerprint, ok: true, violations: [], stamp: 'review-42',
      checkpointFingerprint: checkpoint.artifactFingerprint, artifactFingerprint: candidate.artifactFingerprint,
    } },
    tui: { checkpoint: artifact('tui', 'd') },
  } };
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reverseKeys(item)]));
}

test('publishes the canonical Web, approved Email candidate and safe TUI checkpoint', () => {
  const manifest = buildSurfaceManifest(doc, evidenceFor());
  assert.equal(manifest.ready, true);
  assert.equal(manifest.version, 1);
  assert.deepEqual(Object.keys(manifest.surfaces), ['web', 'email', 'tui']);
  const { web, email, tui } = manifest.surfaces;
  assert.deepEqual(web.artifact, { stage: 1, fingerprint: id('a') });
  assert.deepEqual(email.artifact, { stage: 2, fingerprint: id('c') });
  assert.deepEqual(tui.artifact, { stage: 1, fingerprint: id('d') });
  assert.deepEqual(email.stage1, { status: 'ready', artifactFingerprint: id('b') });
  assert.deepEqual(email.stage2, { status: 'approved', stamp: 'review-42', artifactFingerprint: id('c') });
  assert.deepEqual(JSON.parse(JSON.stringify(manifest)), manifest);
});

test('records live bound media, nested media and an alt-only card in reading order', () => {
  const { media } = buildSurfaceManifest(doc, evidenceFor());
  assert.deepEqual(media.map(({ blockId, mediaType, src, alt }) => [blockId, mediaType, src, alt]), [
    ['cover', 'figure', '/live.png', 'A kite in flight'], ['detail', 'image', '/detail.png', 'A kite spool'],
    ['cards', 'image', null, 'A map of the park'],
  ]);
  assert.equal(media[2].path, 'doc.blocks[0].blocks[3].items[0].slots.media');
});

test('fingerprints sorted data and emits identical bytes after reordering object keys and coverage refs', () => {
  const options = evidenceFor();
  const reordered = reverseKeys(options);
  reordered.evidence.email.candidate.fields.reverse();
  const source = reverseKeys(doc);
  assert.deepEqual(fingerprintSurfaceSnapshot(source, reordered.schema), fingerprintSurfaceSnapshot(doc, schema));
  const serialize = (input, opts) => JSON.stringify(buildSurfaceManifest(input, opts));
  assert.equal(serialize(source, reordered), serialize(doc, options));
});

test('records different fingerprints for field values and schemas, and tracks source order and revision', () => {
  const original = fingerprintSurfaceSnapshot(doc, schema);
  assert.match(original.fieldFingerprint, /^sha256:[0-9a-f]{64}$/);
  for (const variant of [
    fingerprintSurfaceSnapshot({ ...doc, fields: { ...doc.fields, visible: true } }, schema),
    fingerprintSurfaceSnapshot(doc, { ...schema, fields: schema.fields.toReversed() }),
  ]) {
    assert.notEqual(variant.fieldFingerprint, original.fieldFingerprint);
    assert.notEqual(variant.sourceFingerprint, original.sourceFingerprint);
  }
  const moved = structuredClone(doc);
  moved.blocks[0].blocks.reverse();
  for (const variant of [{ ...doc, _rev: '8' }, moved]) {
    const next = fingerprintSurfaceSnapshot(variant, schema);
    assert.equal(next.fieldFingerprint, original.fieldFingerprint);
    assert.notEqual(next.sourceFingerprint, original.sourceFingerprint);
  }
});

test('copies input data and keeps a manifest stable after source and evidence edits', () => {
  const input = structuredClone(doc);
  const options = evidenceFor(input, structuredClone(schema));
  const manifest = buildSurfaceManifest(input, options);
  assert.deepEqual(input, doc);
  const before = JSON.stringify(manifest);
  input.fields.intro.image.alt = 'Updated description';
  options.evidence.email.taste.stamp = 'review-next';
  options.schema.fields.reverse();
  assert.equal(JSON.stringify(manifest), before);
  const next = buildSurfaceManifest(input, options);
  assert.equal(next.ready, false);
  for (const surface of Object.values(next.surfaces)) assert.ok(surface.blockers.includes('source-stale'));
});

test('requires all three checkpoints even for documents with no field bindings or media', () => {
  const input = { blocks: [{ type: 'paragraph', id: 'copy', text: 'A short update' }] };
  const empty = buildSurfaceManifest(input);
  assert.equal(empty.ready, false);
  assert.ok(Object.values(empty.surfaces).every(({ stage1 }) => stage1.status === 'missing'));
  const { sourceFingerprint } = fingerprintSurfaceSnapshot(input);
  const checkpoint = { sourceFingerprint, artifactFingerprint: id('a'), parity: { surface: 'web', ok: true } };
  const options = { evidence: { web: { checkpoint },
    email: { checkpoint: { ...checkpoint, parity: { surface: 'email', ok: true } } },
    tui: { checkpoint: { ...checkpoint, parity: { surface: 'tui', ok: true }, fields: [] } },
  } };
  const missingCoverage = buildSurfaceManifest(input, options);
  assert.deepEqual(missingCoverage.surfaces.email.blockers, ['field-coverage']);
  options.evidence.email.checkpoint['fields'] = [];
  assert.equal(buildSurfaceManifest(input, options).ready, true);
});

test('requires the Web checkpoint and an Email checkpoint alongside an approved candidate', () => {
  const options = evidenceFor();
  delete options.evidence.email.checkpoint;
  const first = buildSurfaceManifest(doc, options);
  assert.equal(first.ready, false);
  assert.equal(first.surfaces.email.stage2.status, 'invalid');
  assert.equal(first.surfaces.tui.ready, true);
  options.evidence.email = evidenceFor().evidence.email;
  delete options.evidence.web;
  const second = buildSurfaceManifest(doc, options);
  assert.deepEqual(second.surfaces.web.blockers, ['artifact-missing']);
  for (const surface of ['email', 'tui']) assert.deepEqual(second.surfaces[surface].blockers, ['web-checkpoint']);
  assert.equal(second.ready, false);
});

test('uses the safe checkpoint after rejected, missing or mismatched Taste approval', () => {
  const { taste } = evidenceFor().evidence.email;
  const cases = [
    [undefined, 'pending'],
    [{ ok: false }, 'rejected'],
    [{ ...taste, artifactFingerprint: id('e') }, 'invalid'],
    [{ ...taste, checkpointFingerprint: id('e') }, 'invalid'],
    [{ ...taste, sourceFingerprint: id('e') }, 'invalid'],
    [{ ...taste, surface: 'tui' }, 'invalid'],
    [{ ...taste, stamp: '  ' }, 'invalid'],
    [{ ...taste, violations: [{ code: 'copy', path: 'doc.blocks', message: 'Copy changed' }] }, 'invalid'],
  ];
  for (const [review, status] of cases) {
    const options = evidenceFor();
    if (review === undefined) delete options.evidence.email.taste;
    else options.evidence.email.taste = /** @type {typeof taste} */ (review);
    const { ready, surfaces } = buildSurfaceManifest(doc, options);
    assert.equal(ready, true);
    assert.deepEqual(surfaces.email.stage2, { status, stamp: null, artifactFingerprint: null });
    assert.deepEqual(surfaces.email.artifact, { stage: 1, fingerprint: id('b') });
  }
});

test('checks exact source, artifact digest, surface, parity and coverage on checkpoints', () => {
  const checkpoint = evidenceFor().evidence.tui.checkpoint;
  for (const [changes, blocker] of /** @type {[Partial<typeof checkpoint>, string][]} */ ([
    [{ sourceFingerprint: id('f') }, 'source-stale'],
    [{ artifactFingerprint: 'draft-7' }, 'artifact-invalid'],
    [{ parity: { ok: true } }, 'parity-surface'],
    [{ parity: { ok: true, surface: 'email' } }, 'parity-surface'],
    [{ parity: { ok: false, surface: 'tui' } }, 'parity-failed'],
    [{ parity: { ok: true, surface: 'tui', issues: [{ code: 'order', path: 'blocks', message: 'Order changed' }] } },
      'parity-failed'],
    [{ fields: refs.slice(0, 1) }, 'field-missing'],
  ])) {
    const options = evidenceFor();
    options.evidence.tui.checkpoint = { ...checkpoint, ...changes };
    const { ready, surfaces } = buildSurfaceManifest(doc, options);
    assert.equal(ready, false);
    assert.equal(surfaces.tui.stage1.status, 'blocked');
    assert.ok(surfaces.tui.blockers.includes(blocker));
  }
});

test('requires current parity and field coverage after valid Taste approval', () => {
  for (const [changes, blockers] of [
    [{ sourceFingerprint: id('f') }, ['source-stale']],
    [{ parity: { surface: 'email', ok: false } }, ['parity-failed']],
    [{ fields: [{ blockId: 'title', field: 'intro.image' }] }, ['field-missing', 'field-unexpected']],
  ]) {
    const options = evidenceFor();
    Object.assign(options.evidence.email.candidate, changes);
    const { ready, surfaces } = buildSurfaceManifest(doc, options);
    assert.equal(ready, false);
    assert.equal(surfaces.email.stage1.status, 'ready');
    assert.equal(surfaces.email.stage2.status, 'approved');
    assert.equal(surfaces.email.artifact, null);
    assert.deepEqual(surfaces.email.blockers, blockers);
  }
});

test('blocks unreadable media alternatives and invalid canonical field data despite passing reports', () => {
  const input = structuredClone(doc);
  input.fields.intro.title = null;
  input.blocks[0].blocks[2].child.alt = '\u200b\u001b ';
  const manifest = buildSurfaceManifest(input, evidenceFor(input));
  assert.equal(manifest.ready, false);
  assert.deepEqual(manifest.findings.map(({ code, path }) => [code, path]), [
    ['field-required', 'values.intro.title'], ['media-alt', 'doc.blocks[0].blocks[2]'],
  ]);
  assert.ok(Object.values(manifest.surfaces).every(({ blockers }) => blockers.includes('source-invalid')));
});

test('refuses invalid snapshot inputs without reading accessors or coercing values', () => {
  let called = 0;
  const getter = { ...doc, get fields() { called++; return doc.fields; } };
  const circular = { ...doc, fields: {} };
  circular.fields['loop'] = circular;
  for (const input of [getter, circular, { ...doc, fields: [] }, { ...doc, fields: { value: Infinity } }]) {
    assert.throws(() => fingerprintSurfaceSnapshot(input, schema), TypeError);
    const manifest = buildSurfaceManifest(input, evidenceFor());
    assert.equal(manifest.ready, false);
    assert.ok(Object.values(manifest.surfaces).every(({ artifact }) => artifact === null));
  }
  const options = evidenceFor();
  Object.defineProperty(options.evidence.tui, 'checkpoint', { get() { called++; return {}; }, enumerable: true });
  assert.equal(buildSurfaceManifest(doc, options).ready, false);
  assert.equal(called, 0);
});
