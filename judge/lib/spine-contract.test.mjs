import { deepEqual, equal, ok } from 'node:assert/strict';
import test from 'node:test';
import { verifySpineContract } from './spine-contract.mjs';

const SURFACES = ['web', 'email', 'tui'];
const href = '/visit';
const alt = 'Map of the station';
const photo = { src: '/station.png', alt };
const rich = { blocks: [{ type: 'paragraph', text: 'Meet at the station.' }] };
const binding = (field, value, extra) => ({ binding: { field }, value, ...extra });
const cardSlots = ({ blocks }) => blocks[1].slots;

/** @returns {any} Tests corrupt evidence. */
function fixture() {
  const checkpoint = { doc_id: 'guide', rev: 7 };
  const source = { ...checkpoint, blocks: [
    { id: 'headline', type: 'heading', binding: { field: 'story.title', mode: 'text', fallback: 'Visit us' } },
    { id: 'details', type: 'cards', slots: {
      body: { binding: { field: 'story.details' } },
      caption: { binding: { field: 'story.title' } },
      action: { binding: { field: 'story.url' }, text: 'Visit', href: '/old-route' },
      media: { binding: { field: 'story.photo' }, alt: 'Old description' },
    } },
    { id: 'place', type: 'paragraph', text: 'Station' },
    { id: 'directions', type: 'button', href: '/directions' },
    { id: 'badge', type: 'badge', binding: { field: 'status.open' } },
    { id: 'count', type: 'paragraph', slots: { badge: { binding: { field: 'status.count' } } } },
  ] };
  const fields = [
    ['story.title', 'string', true], ['story.details', 'portableDoc'], ['story.url', 'url'],
    ['story.photo', 'image'], ['status.open', 'boolean'], ['status.count', 'number'],
  ].map(([name, type, required = false]) => ({ name, type, required }));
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
  return structuredClone({ source, schema: { fields }, doc, surfaces });
}

function assertFail(input, code, surface = null) {
  const result = verifySpineContract(input);
  equal(result.ok, false);
  equal(result.verdict, 'fail');
  ok(result.violations.some((row) => row.code === code && row.surface === surface),
    JSON.stringify(result.violations));
  return result;
}

const assertPass = (input) => deepEqual(verifySpineContract(input).violations, []);

function assertFrozen(value) {
  if (value === null || typeof value !== 'object') return;
  ok(Object.isFrozen(value));
  Object.values(value).forEach(assertFrozen);
}

test('verifies repeated fields and typed values', () => {
  const input = fixture(), before = structuredClone(input);
  const result = verifySpineContract(input);
  deepEqual(result, {
    ok: true,
    verdict: 'pass',
    violations: [],
    surfaces: Object.fromEntries(SURFACES.map((id) => [id, { ok: true, violations: [] }])),
    metrics: { blocks: 6, boundSlots: 7, passedSurfaces: 3 },
  });
  deepEqual(input, before);
  assertFrozen(result);
});

test('accepts null prototypes and the mail alias', () => {
  const input = fixture();
  const baseline = verifySpineContract(input);
  const { email: mail, tui, web } = input.surfaces;
  input.surfaces = Object.assign(Object.create(null), { tui, mail, web });
  input.doc.story = Object.assign(Object.create(null), input.doc.story);
  cardSlots(mail).media.value = { alt, src: photo.src };
  deepEqual(verifySpineContract(input), baseline);
  input.surfaces.email = { ...mail, checkpoint: { doc_id: 'guide', rev: 9 } };
  const result = assertFail(input, 'surface-alias-conflict', 'email');
  deepEqual(result.violations, [{ code: 'surface-alias-conflict', path: 'surfaces.email', surface: 'email' }]);
  assertFrozen(result);
});

test('resolves live, fallback, and authored values', () => {
  const input = fixture();
  const { doc, source, schema, surfaces } = input;
  const { action, caption } = cardSlots(source);
  delete schema.fields[0].required;
  doc.story.title = null;
  doc.story.url = null;
  source.blocks[0].heading = 'Authored heading';
  caption.text = 'Authored caption';
  action.binding.fallback = href;
  for (const { blocks } of Object.values(surfaces)) {
    blocks[0].slots.title.value = 'Visit us';
    blocks[1].slots.caption.value = caption.text;
  }
  assertPass(input);
  delete action.binding.fallback;
  action.href = href;
  assertPass(input);
  delete action.binding;
  for (const capture of Object.values(surfaces)) cardSlots(capture).action = { href };
  assertPass(input);
  surfaces.tui.blocks[0].slots.title.value = source.blocks[0].heading;
  assertFail(input, 'binding-value-mismatch', 'tui');
});

test('reads top-level slots and nested items', () => {
  const input = fixture();
  const [heading, ...rest] = input.source.blocks;
  const [card] = rest;
  card.caption = card.slots.caption;
  delete card.slots.caption;
  card.items = rest.splice(1, 1);
  input.source.blocks = [{ id: 'section', type: 'section', blocks: [heading, ...rest] }];
  assertPass(input);
  card.caption.binding.field = 'story.absent';
  assertFail(input, 'orphan-field');
});

test('finds shared drops and order changes', () => {
  const input = fixture();
  for (const { blocks } of Object.values(input.surfaces)) blocks.splice(2, 1);
  for (const surface of SURFACES) assertFail(input, 'missing-block', surface);
  const reordered = fixture();
  reordered.surfaces.email.blocks.reverse();
  assertFail(reordered, 'reading-order-mismatch', 'email');
});

/** @type {[string, (web: any, slots: any) => void][]} */
const edits = [
  ['revision-mismatch', (web) => { web.checkpoint = { doc_id: 'guide', rev: '7' }; }],
  ['revision-mismatch', (web) => { web.checkpoint = { doc_id: 'another', rev: 7 }; }],
  ['missing-block', (web) => { web.blocks[2].visible = false; }],
  ['unexpected-block', (web) => { web.blocks.push({ id: 'unknown' }); }],
  ['duplicate-block', (web) => { web.blocks.push(web.blocks[0]); }],
  ['missing-binding', (_, slots) => { delete slots.body; }],
  ['altered-binding', (_, slots) => { slots.body.binding.mode = null; }],
  ['altered-binding', (_, slots) => { slots.body.binding.field = 'story.title'; }],
  ['unexpected-binding', (_, slots) => { slots.title = binding('story.title', 'x'); }],
  ['orphan-field', (_, slots) => { slots.body.binding.field = 'absent'; }],
  ['binding-value-mismatch', (web) => { web.blocks[4].slots.badge.value = 'false'; }],
  ['binding-value-mismatch', (web) => { delete web.blocks[5].slots.badge.value; }],
  ['binding-value-mismatch', (_, slots) => {
    slots.body.value = { blocks: [{ type: 'paragraph', text: 'Other' }] };
  }],
  ['cta-link-mismatch', (web) => { delete web.blocks[3].slots.action; }],
  ['cta-link-mismatch', (_, slots) => { slots.action.href = '/other'; }],
  ['alt-mismatch', (_, slots) => { slots.media.alt = 'Other description'; }],
];

test('grades each projection independently', () => {
  const missing = fixture();
  delete missing.surfaces.web;
  equal(assertFail(missing, 'missing-projection', 'web').metrics.passedSurfaces, 2);
  for (const [code, edit] of edits) {
    const input = fixture(), { web } = input.surfaces;
    edit(web, cardSlots(web));
    equal(assertFail(input, code, 'web').metrics.passedSurfaces, 2);
  }
});

test('checks TUI alt and email fallback', () => {
  const input = fixture();
  const { email, tui } = input.surfaces;
  cardSlots(email).media = binding('story.photo', photo, { fallback: alt });
  assertPass(input);
  cardSlots(tui).media = binding('story.photo', photo, { alt });
  assertFail(input, 'alt-mismatch', 'tui');
});

test('checks CTA and alt, exempting decorative media', () => {
  const input = fixture();
  cardSlots(input.source).media.decorative = true;
  for (const capture of Object.values(input.surfaces)) cardSlots(capture).media = binding('story.photo', photo);
  assertPass(input);
  delete input.source.blocks[3].href;
  assertFail(input, 'missing-cta-link');
  const missingAlt = fixture();
  missingAlt.doc.story.photo = '/station.png';
  delete cardSlots(missingAlt.source).media.alt;
  assertFail(missingAlt, 'missing-alt');
});

test('rejects invalid fields and fallbacks', () => {
  const input = fixture();
  const { story } = input.doc, { fields } = input.schema, { binding: heading } = input.source.blocks[0];
  heading.fallback = 1;
  deepEqual(verifySpineContract(input).violations.map(({ code }) => code), ['binding-fallback']);
  delete heading.fallback;
  delete story.title;
  assertFail(input, 'binding-value');
  story.title = 42;
  assertFail(input, 'binding-value');
  fields.unshift(null);
  assertFail(input, 'invalid-field');
  fields.push(fields[1]);
  assertFail(input, 'duplicate-field');
  heading.field = 'story.constructor';
  assertFail(input, 'invalid-binding');
  equal(verifySpineContract({}).ok, false);
});

test('rejects accessors without reading them', () => {
  let calls = 0;
  const get = () => { calls++; throw new Error('getter ran'); };
  const accessor = (object, name) => Object.defineProperty(object, name, { enumerable: true, get });
  let input = fixture();
  accessor(input.doc.story, 'title');
  assertFail(input, 'invalid-evidence');
  input = fixture();
  accessor(cardSlots(input.surfaces.web).body.value.blocks, 0);
  assertFail(input, 'invalid-evidence', 'web');
  input = fixture();
  const { web } = input.surfaces;
  accessor(web.checkpoint, 'rev');
  accessor(web, 'blocks');
  const result = assertFail(input, 'revision-mismatch', 'web');
  deepEqual(result.surfaces.web.violations.map(({ code }) => code), ['revision-mismatch']);
  input = fixture();
  accessor(input.surfaces, 'mail');
  assertFail(input, 'surface-alias-conflict', 'email');
  equal(calls, 0);
});

test('rejects inherited data and proxies', () => {
  const input = fixture();
  input.surfaces = Object.create(input.surfaces);
  assertFail(input, 'missing-projection', 'web');
  const inherited = fixture();
  inherited.doc.story = Object.create(inherited.doc.story);
  assertFail(inherited, 'invalid-evidence');
  const proxied = fixture();
  let calls = 0;
  const trap = () => { calls++; throw new Error('trap ran'); };
  const handler = { getPrototypeOf: trap, getOwnPropertyDescriptor: trap };
  proxied.surfaces.web = new Proxy(proxied.surfaces.web, handler);
  assertFail(proxied, 'missing-projection', 'web');
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  equal(verifySpineContract(revoked.proxy).ok, false);
  equal(calls, 0);
});

test('rejects sparse and nonstandard arrays', () => {
  const input = fixture();
  const rows = input.surfaces.web.blocks;
  const last = rows[5];
  delete rows[5];
  assertFail(input, 'invalid-evidence', 'web');
  Object.setPrototypeOf(rows, Object.assign(Object.create(Array.prototype), { 5: last }));
  assertFail(input, 'invalid-evidence', 'web');
  const nested = fixture();
  class Sub extends Array {}
  const path = 'doc.story.details.blocks';
  for (const [blocks, at] of [
    [Array(1_000_000), path], [Object.assign(Array(1), { extra: 1 }), `${path}.0`], [new Sub(1, 2), path],
  ]) {
    nested.doc.story.details.blocks = blocks;
    equal(assertFail(nested, 'invalid-evidence').violations[0].path, at);
  }
  const iterated = fixture();
  let calls = 0;
  iterated.surfaces.web.blocks[Symbol.iterator] = () => { calls++; };
  assertFail(iterated, 'invalid-evidence', 'web');
  equal(calls, 0);
});
