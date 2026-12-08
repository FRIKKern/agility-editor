import assert from 'node:assert/strict';
import test from 'node:test';
import { verifySpineContract } from './spine-contract.mjs';

const SURFACES = ['web', 'email', 'tui'];
const href = '/visit';
const alt = 'Map of the station';
const photo = { src: '/station.png', alt };
const rich = { blocks: [{ type: 'paragraph', text: 'Meet at the station.' }] };
const binding = (field, value, extra) => ({ binding: { field }, value, ...extra });

/** @returns {any} Evidence is deliberately corrupted in the tests. */
function fixture() {
  const checkpoint = { doc_id: 'guide', rev: 7 };
  const source = { ...checkpoint, blocks: [
    { id: 'headline', type: 'heading', binding: { field: 'story.title', mode: 'text', fallback: 'Visit us' } },
    { id: 'details', type: 'cards', slots: {
      body: { binding: { field: 'story.details' } },
      caption: { binding: { field: 'story.title' } },
      action: { binding: { field: 'story.url' }, href: '/old-route' },
      media: { binding: { field: 'story.photo' }, alt: 'Old description' },
    } },
    { id: 'place', type: 'paragraph', text: 'Station' },
    { id: 'directions', type: 'button', href: '/directions' },
    { id: 'badge', type: 'badge', binding: { field: 'status.open' } },
    { id: 'count', type: 'paragraph', slots: { badge: { binding: { field: 'status.count' } } } },
  ] };
  const schema = { fields: [
    { name: 'story.title', type: 'string', required: true },
    { name: 'story.details', type: 'portableDoc' },
    { name: 'story.url', type: 'url' },
    { name: 'story.photo', type: 'image' },
    { name: 'status.open', type: 'boolean' },
    { name: 'status.count', type: 'number' },
  ] };
  const doc = { story: { title: 'Station guide', details: rich, url: href, photo }, status: { open: false, count: 0 } };
  const surfaces = Object.fromEntries(SURFACES.map((surface) => [surface, {
    checkpoint,
    blocks: [
      { id: 'headline', slots: { title: binding('story.title', doc.story.title) } },
      { id: 'details', slots: {
        body: binding('story.details', rich),
        caption: binding('story.title', doc.story.title),
        action: binding('story.url', href, { href }),
        media: binding('story.photo', photo, surface === 'tui' ? { fallback: alt } : { alt }),
      } },
      { id: 'place' },
      { id: 'directions', slots: { action: { href: '/directions' } } },
      { id: 'badge', slots: { badge: binding('status.open', false) } },
      { id: 'count', slots: { badge: binding('status.count', 0) } },
    ],
  }]));
  return structuredClone({ source, schema, doc, surfaces });
}

function assertFailure(input, code, surface = null) {
  const result = verifySpineContract(input);
  assert.equal(result.ok, false);
  assert.equal(result.verdict, 'fail');
  assert.ok(result.violations.some((row) => row.code === code && row.surface === surface),
    JSON.stringify(result.violations));
  return result;
}

function assertFrozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  Object.values(value).forEach(assertFrozen);
}

test('verifies repeated fields and typed slot values', () => {
  const input = fixture(), before = structuredClone(input);
  const result = verifySpineContract(input);
  assert.deepEqual(result, {
    ok: true,
    verdict: 'pass',
    violations: [],
    surfaces: Object.fromEntries(SURFACES.map((id) => [id, { ok: true, violations: [] }])),
    metrics: { blocks: 6, boundSlots: 7, passedSurfaces: 3 },
  });
  assert.deepEqual(input, before);
  assertFrozen(result);
});

test('accepts null-prototype records and normalizes the mail alias', () => {
  const input = fixture();
  const baseline = verifySpineContract(input);
  const { email: mail, tui, web } = input.surfaces;
  input.surfaces = Object.assign(Object.create(null), { tui, mail, web });
  input.doc.story = Object.assign(Object.create(null), input.doc.story);
  mail.blocks[1].slots.media.value = { alt, src: photo.src };
  assert.deepEqual(verifySpineContract(input), baseline);
  input.surfaces.email = { ...mail, checkpoint: { doc_id: 'guide', rev: 9 } };
  const result = assertFailure(input, 'surface-alias-conflict', 'email');
  assert.deepEqual(result.violations, [
    { code: 'surface-alias-conflict', path: 'surfaces.email', surface: 'email' },
  ]);
  assertFrozen(result);
});

test('uses the live value, then binding fallback, then authored content', () => {
  const input = fixture();
  delete input.schema.fields[0].required;
  input.doc.story.title = null;
  input.source.blocks[0].heading = 'Authored heading';
  input.source.blocks[1].slots.caption.text = 'Authored caption';
  for (const { blocks } of Object.values(input.surfaces)) {
    blocks[0].slots.title.value = 'Visit us';
    blocks[1].slots.caption.value = 'Authored caption';
  }
  assert.equal(verifySpineContract(input).ok, true);
  input.surfaces.tui.blocks[0].slots.title.value = 'Authored heading';
  assertFailure(input, 'binding-value-mismatch', 'tui');
});

test('reads top-level slots and nested items', () => {
  const input = fixture();
  const [heading, ...rest] = input.source.blocks;
  const caption = rest[0].slots.caption;
  delete rest[0].slots.caption;
  Object.assign(rest[0], { caption, items: [rest.splice(1, 1)[0]] });
  input.source.blocks = [{ id: 'section', type: 'section', blocks: [heading, ...rest] }];
  assert.equal(verifySpineContract(input).ok, true);
  rest[0].caption.binding.field = 'story.absent';
  assertFailure(input, 'orphan-field');
});

test('finds shared drops and order changes', () => {
  const input = fixture();
  for (const { blocks } of Object.values(input.surfaces)) blocks.splice(2, 1);
  for (const surface of SURFACES) assertFailure(input, 'missing-block', surface);
  const reordered = fixture();
  reordered.surfaces.email.blocks.reverse();
  assertFailure(reordered, 'reading-order-mismatch', 'email');
});

/** @type {[string, (input: ReturnType<typeof fixture>) => void][]} */
const edits = [
  ['missing-projection', ({ surfaces }) => { delete surfaces.web; }],
  ['revision-mismatch', ({ surfaces }) => { surfaces.web.checkpoint = { doc_id: 'guide', rev: '7' }; }],
  ['revision-mismatch', ({ surfaces }) => { surfaces.web.checkpoint = { doc_id: 'another', rev: 7 }; }],
  ['missing-block', ({ surfaces }) => { surfaces.web.blocks[2].visible = false; }],
  ['unexpected-block', ({ surfaces }) => { surfaces.web.blocks.push({ id: 'unknown' }); }],
  ['duplicate-block', ({ surfaces }) => { surfaces.web.blocks.push(surfaces.web.blocks[0]); }],
  ['missing-binding', ({ surfaces }) => { delete surfaces.web.blocks[1].slots.body; }],
  ['altered-binding', ({ surfaces }) => { surfaces.web.blocks[1].slots.body.binding.mode = null; }],
  ['altered-binding', ({ surfaces }) => { surfaces.web.blocks[1].slots.body.binding.field = 'story.title'; }],
  ['unexpected-binding', ({ surfaces }) => { surfaces.web.blocks[1].slots.title = binding('story.title', 'x'); }],
  ['orphan-field', ({ surfaces }) => { surfaces.web.blocks[1].slots.body.binding.field = 'absent'; }],
  ['binding-value-mismatch', ({ surfaces }) => { surfaces.web.blocks[4].slots.badge.value = 'false'; }],
  ['binding-value-mismatch', ({ surfaces }) => { delete surfaces.web.blocks[5].slots.badge.value; }],
  ['binding-value-mismatch', ({ surfaces }) => {
    surfaces.web.blocks[1].slots.body.value = { blocks: [{ type: 'paragraph', text: 'Different content' }] };
  }],
  ['cta-link-mismatch', ({ surfaces }) => { delete surfaces.web.blocks[3].slots.action; }],
  ['cta-link-mismatch', ({ surfaces }) => { surfaces.web.blocks[1].slots.action.href = '/other'; }],
  ['alt-mismatch', ({ surfaces }) => { surfaces.web.blocks[1].slots.media.alt = 'Other description'; }],
];

test('grades each projection independently', () => {
  for (const [code, edit] of edits) {
    const input = fixture();
    edit(input);
    assert.equal(assertFailure(input, code, 'web').metrics.passedSurfaces, 2);
  }
});

test('requires displayed TUI alt and accepts Email fallback', () => {
  const input = fixture();
  const { email, tui } = input.surfaces;
  const emailMedia = email.blocks[1].slots.media;
  emailMedia.fallback = emailMedia.alt;
  delete emailMedia.alt;
  assert.equal(verifySpineContract(input).ok, true);
  tui.blocks[1].slots.media.alt = alt;
  delete tui.blocks[1].slots.media.fallback;
  assertFailure(input, 'alt-mismatch', 'tui');
});

test('audits authored CTA and alt with a decorative media exemption', () => {
  const input = fixture();
  input.source.blocks[1].slots.media.decorative = true;
  for (const { blocks } of Object.values(input.surfaces)) {
    delete blocks[1].slots.media.alt;
    delete blocks[1].slots.media.fallback;
  }
  assert.equal(verifySpineContract(input).ok, true);
  delete input.source.blocks[3].href;
  assertFailure(input, 'missing-cta-link');
  const missingAlt = fixture();
  missingAlt.doc.story.photo = '/station.png';
  delete missingAlt.source.blocks[1].slots.media.alt;
  assertFailure(missingAlt, 'missing-alt');
});

test('rejects invalid canonical fields', () => {
  const input = fixture();
  delete input.doc.story.title;
  assertFailure(input, 'binding-value');
  input.doc.story.title = 42;
  assertFailure(input, 'binding-value');
  input.schema.fields.unshift(null);
  assertFailure(input, 'invalid-field');
  input.schema.fields.push(input.schema.fields[1]);
  assertFailure(input, 'duplicate-field');
  input.source.blocks[0].binding.field = 'story.constructor';
  assertFailure(input, 'invalid-binding');
  assert.equal(verifySpineContract({}).ok, false);
});

test('rejects accessors without invoking them', () => {
  let calls = 0;
  const accessor = (object, name) => Object.defineProperty(object, name, {
    enumerable: true, get() { calls++; throw new Error('getter ran'); },
  });
  const input = fixture();
  accessor(input.doc.story, 'title');
  assertFailure(input, 'invalid-evidence');
  const projection = fixture();
  accessor(projection.surfaces.web.blocks[1].slots.body.value.blocks, 0);
  assertFailure(projection, 'invalid-evidence', 'web');
  const stale = fixture();
  accessor(stale.surfaces.web.checkpoint, 'rev');
  accessor(stale.surfaces.web, 'blocks');
  assert.deepEqual(assertFailure(stale, 'revision-mismatch', 'web').surfaces.web.violations.map(({ code }) => code),
    ['revision-mismatch']);
  const conflict = fixture();
  accessor(conflict.surfaces, 'mail');
  assertFailure(conflict, 'surface-alias-conflict', 'email');
  assert.equal(calls, 0);
});

test('rejects inherited data and proxies', () => {
  const input = fixture();
  input.surfaces = Object.create(input.surfaces);
  assertFailure(input, 'missing-projection', 'web');
  const inherited = fixture();
  inherited.doc.story = Object.create(inherited.doc.story);
  assertFailure(inherited, 'invalid-evidence');
  const proxied = fixture();
  let calls = 0;
  proxied.surfaces.web = new Proxy(proxied.surfaces.web, {
    getPrototypeOf() { calls++; throw new Error('trap ran'); },
    getOwnPropertyDescriptor() { calls++; throw new Error('trap ran'); },
  });
  assertFailure(proxied, 'missing-projection', 'web');
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  assert.equal(verifySpineContract(revoked.proxy).ok, false);
  assert.equal(calls, 0);
});

test('rejects holes, inherited array indices and custom iteration', () => {
  const input = fixture();
  const rows = input.surfaces.web.blocks;
  const last = rows[5];
  delete rows[5];
  assertFailure(input, 'invalid-evidence', 'web');
  Object.setPrototypeOf(rows, Object.assign(Object.create(Array.prototype), { 5: last }));
  assertFailure(input, 'invalid-evidence', 'web');
  const nested = fixture();
  delete nested.doc.story.details.blocks[0];
  assertFailure(nested, 'invalid-evidence');
  const iterated = fixture();
  let calls = 0;
  iterated.surfaces.web.blocks[Symbol.iterator] = () => { calls++; };
  assertFailure(iterated, 'invalid-evidence', 'web');
  assert.equal(calls, 0);
});
