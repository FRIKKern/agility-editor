import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getSpineElementSpec, supportsSurfaceCapability, validateSpineElementRegistration as validate,
} from './spine-registry.js';

function registration() {
  return {
    blockType: 'story-card',
    slots: [{ name: 'body', fieldTypes: ['portableDoc', 'text'] }, { name: 'title', fieldTypes: ['string'] }],
    surfaces: { tui: {}, mail: {}, web: {} },
  };
}

function assertFrozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.equal(Object.isFrozen(value), true);
  for (const child of Object.values(value)) assertFrozen(child);
}

test('registers the Tier-1 block types with canonical slot and field type rules', () => {
  const text = ['string', 'text'];
  const prose = [...text, 'portableDoc'];
  const scalar = [...text, 'boolean', 'number'];
  const card = { title: text, body: prose, media: ['image'], action: ['url'] };
  const media = { media: ['image'], caption: text };
  const action = { action: ['url'] };
  const expectations = {
    heading: { title: text }, paragraph: { body: prose }, text: { body: prose },
    body: { body: [...prose, 'boolean', 'number'] }, summary: { body: prose },
    'rich-text': { body: ['portableDoc'] }, quote: { body: prose }, callout: { title: text, body: prose },
    image: { media: ['image'] }, figure: media, media, video: media, audio: media, embed: media,
    badge: { badge: scalar }, action, button: action, link: action, cta: action,
    hero: card, card, cards: card, table: { caption: text }, list: {}, divider: {},
    'field-bound': { body: [...prose, 'boolean', 'number'], media: ['image'], action: ['url'] },
    section: {}, nav: {}, footer: {}, group: {},
  };
  for (const [type, slots] of Object.entries(expectations)) {
    const spec = getSpineElementSpec(type);
    assert.equal(spec.blockType, type);
    assert.deepEqual(Object.fromEntries(spec.slots.map(({ name, fieldTypes }) => [name, fieldTypes])), slots);
    assert.deepEqual(validate(spec), spec);
    assert.equal(getSpineElementSpec(type), spec);
    assertFrozen(spec);
  }
});

test('unknown block and capability queries are exact and never coerce inputs', () => {
  const unsafe = { toString() { assert.fail('Unexpected coercion'); } };
  for (const unknown of [undefined, null, 1, Symbol(), {}, unsafe, ['heading'], 'Heading', 'heading ', 'constructor',
    '__proto__', 'toString', 'unregistered']) {
    assert.equal(getSpineElementSpec(unknown), undefined);
    assert.equal(supportsSurfaceCapability(unknown, 'liveEditable'), false);
    assert.equal(supportsSurfaceCapability('web', unknown), false);
  }
  assert.equal(supportsSurfaceCapability('Web', 'liveEditable'), false);
  assert.equal(supportsSurfaceCapability('web', 'LiveEditable'), false);
});

test('Web is live while Email and TUI project bindings read-only', () => {
  const flags = {
    liveEditable: [true, false, false], readOnlyProjection: [false, true, true], fieldBinding: [true, true, true],
    nativeMedia: [true, false, false], staticImage: [false, true, false], mediaAltText: [false, true, true],
    nativeCta: [true, false, false], linkedCta: [false, true, false], textCta: [false, false, true],
    nativeTable: [true, false, false], stackedTable: [false, true, false], textTable: [false, false, true],
  };
  for (const [flag, expected] of Object.entries(flags)) {
    assert.deepEqual(['web', 'email', 'tui'].map((id) => supportsSurfaceCapability(id, flag)), expected, flag);
    assert.equal(supportsSurfaceCapability('mail', flag), expected[1], flag);
  }
});

test('publishes explicit media, CTA, and table lowerings in canonical surface order', () => {
  const cases = {
    heading: [{}, {}, {}],
    image: [{ media: 'native' }, { media: 'static-image' }, { media: 'alt-text' }],
    video: [{ media: 'native' }, { media: 'static-image' }, { media: 'alt-text' }],
    embed: [{ media: 'native' }, { media: 'alt-text' }, { media: 'alt-text' }],
    cta: [{ cta: 'native' }, { cta: 'link' }, { cta: 'text-link' }],
    card: [{ media: 'native', cta: 'native' }, { media: 'static-image', cta: 'link' },
      { media: 'alt-text', cta: 'text-link' }],
    table: [{ table: 'native' }, { table: 'stacked-table' }, { table: 'text-table' }],
  };
  for (const [blockType, [web, email, tui]] of Object.entries(cases)) {
    const { surfaces } = getSpineElementSpec(blockType);
    assert.deepEqual(surfaces, { web, email, tui });
    assert.deepEqual(Object.keys(surfaces), ['web', 'email', 'tui']);
  }
});

test('normalizes aliases, field types, slots, and projection keys into a detached result', () => {
  const fixture = registration();
  const input = { ...fixture, surfaces: { ...fixture.surfaces, mail: { cta: 'link', media: 'static-image' } } };
  const normalized = validate(input);
  const alternate = { ...input, slots: [...input.slots].reverse(),
    surfaces: { web: {}, email: { media: 'static-image', cta: 'link' }, tui: {} } };
  alternate.slots[1] = { ...alternate.slots[1], fieldTypes: ['text', 'portableDoc'] };
  assert.deepEqual(normalized, validate(alternate));
  assert.deepEqual(normalized, {
    blockType: 'story-card',
    slots: [{ name: 'title', fieldTypes: ['string'] }, { name: 'body', fieldTypes: ['text', 'portableDoc'] }],
    surfaces: { web: {}, email: { media: 'static-image', cta: 'link' }, tui: {} },
  });
  assert.deepEqual(Object.keys(normalized.surfaces), ['web', 'email', 'tui']);
  assert.deepEqual(Object.keys(normalized.surfaces.email), ['media', 'cta']);
  assertFrozen(normalized);
  assert.equal(getSpineElementSpec(input.blockType), undefined);
  input.slots[0].fieldTypes[0] = 'number';
  input.surfaces.mail.media = 'alt-text';
  assert.deepEqual(normalized.slots[1].fieldTypes, ['text', 'portableDoc']);
  assert.equal(normalized.surfaces.email.media, 'static-image');
  assert.throws(() => Object.defineProperty(normalized.surfaces.email, 'media', { value: 'alt-text' }), TypeError);
  assert.equal(Reflect.set(normalized.slots, 2, null), false);
  assert.equal(Reflect.set(normalized.slots[1].fieldTypes, 0, 'url'), false);
});

test('accepts null-prototype data records at every record position', () => {
  const plain = (value) => Object.assign(Object.create(null), value);
  const input = registration();
  const nullRecords = plain({ blockType: input.blockType, slots: input.slots.map(plain),
    surfaces: plain({ web: plain({}), mail: plain({}), tui: plain({}) }) });
  assert.deepEqual(validate(nullRecords), validate(input));
});

test('rejects structural and unknown slots with valid field types', () => {
  for (const name of ['items', 'blocks', 'children', 'rows', 'cells', 'layout']) {
    assert.throws(() => validate({ ...registration(), slots: [{ name, fieldTypes: ['text'] }] }),
      /slots\[0\]\.name: Structural slot/);
  }
  for (const name of ['slots.items', 'constructor', '__proto__', 'Title', '', false, null]) {
    assert.throws(() => validate({ ...registration(), slots: [{ name, fieldTypes: ['text'] }] }),
      /slots\[0\]\.name: Unknown slot/);
  }
});

test('rejects duplicate slot rules and empty, duplicate, or incompatible field types', () => {
  const input = registration();
  const title = { name: 'title', fieldTypes: ['string'] };
  assert.throws(() => validate({ ...input, slots: [title, title] }), /Duplicate slot/);
  for (const fieldTypes of [[], ['text', 'text'], ['url'], ['array'], ['Text'], [{ type: 'text' }],
    ['constructor'], [null], [false], [1], null, 'text', { 0: 'text', length: 1 }]) {
    const slots = [{ ...title, fieldTypes }];
    assert.throws(() => validate({ ...input, slots }), /slots\[0\]\.fieldTypes/);
  }
  assert.deepEqual(validate({ ...input, slots: [] }).slots, []);
});

test('rejects conflicting, missing, and unknown surface keys and unsupported lowerings', () => {
  const input = registration();
  for (const surfaces of [null, [], { web: {}, tui: {} },
    { ...input.surfaces, Email: {} }, { ...input.surfaces, print: {} }, { ...input.surfaces, [Symbol()]: {} },
    { ...input.surfaces, mail: null }, { ...input.surfaces, web: { media: 'alt-text' } },
    { ...input.surfaces, mail: { cta: 'native' } }, { ...input.surfaces, tui: { table: 'stacked-table' } },
    { ...input.surfaces, tui: { media: 'constructor' } }, { ...input.surfaces, tui: { items: 'text-table' } },
    { ...input.surfaces, tui: { media: undefined } }, { ...input.surfaces, tui: { cta: true } }]) {
    assert.throws(() => validate({ ...input, surfaces }), /surfaces/);
  }
  assert.throws(() => validate({ ...input, surfaces: { ...input.surfaces, email: {} } }),
    /surfaces\.email: Conflicting email and mail keys/);
});

test('rejects invalid record shapes, prototypes, and block types', () => {
  const input = registration();
  for (const entry of [null, undefined, [], 5, 'heading', () => input, Object.create(input), new Date(0),
    { ...input, slots: [Object.create(input.slots[0])] }, { ...input, surfaces: Object.create(input.surfaces) },
    { ...input, surfaces: { ...input.surfaces, mail: Object.create({}) } },
    { ...input, slots: [null] }, { ...input, slots: [[input.slots[0]]] }, { ...input, [Symbol()]: 1 }]) {
    assert.throws(() => validate(entry), TypeError);
  }
  for (const blockType of [null, 3, true, Symbol(), ['heading'], '', 'Hero', ' hero', 'hero\n',
    'card.body', 'hero--card', '__proto__', 'constructor', 'prototype']) {
    assert.throws(() => validate({ ...input, blockType }), /blockType/);
  }
});

test('rejects accessors and hidden data without reading them', () => {
  const input = registration();
  let calls = 0;
  function accessor(target, key) {
    return Object.defineProperty(target, key, { enumerable: true, configurable: true, get() { calls++; } });
  }
  for (const bad of [accessor({ ...input }, 'blockType'), accessor({ ...input }, 'slots'),
    { ...input, slots: accessor([...input.slots], '0') },
    { ...input, slots: [accessor({ ...input.slots[0] }, 'name')] },
    { ...input, slots: [accessor({ ...input.slots[0] }, 'fieldTypes')] },
    { ...input, slots: [{ name: 'title', fieldTypes: accessor(['text'], '0') }] },
    { ...input, surfaces: accessor({ ...input.surfaces }, 'mail') },
    { ...input, surfaces: { ...input.surfaces, tui: accessor({}, 'media') } },
    { ...input, surfaces: accessor({ ...input.surfaces }, 'email') }, accessor({ ...input }, 'extra'),
    Object.defineProperty({ ...input }, 'slots', { enumerable: false })]) {
    assert.throws(() => validate(bad), TypeError);
  }
  assert.equal(calls, 0);
});

test('rejects million-slot arrays before enumerating keys at either nesting level', () => {
  const huge = Array(1_000_000);
  const sparse = new Proxy(huge, { ownKeys() { assert.fail('Oversized array keys were enumerated'); } });
  const input = registration();
  for (const array of [huge, sparse]) {
    assert.throws(() => validate({ ...input, slots: array }), /dense array/);
    const slots = [{ name: 'body', fieldTypes: array }];
    assert.throws(() => validate({ ...input, slots }), /dense array/);
  }
});

test('rejects array subclasses, sparse slots, and holes masked by other properties', () => {
  class CustomArray extends Array {}
  const input = registration();
  const masked = Object.assign(Array(2), { 1: 'text', extra: 'string' });
  const hidden = Object.defineProperty(['text'], '0', { enumerable: false });
  for (const fieldTypes of [CustomArray.of('text'), Array(1), masked, hidden,
    Object.assign(['text'], { [Symbol()]: 1 }), Object.setPrototypeOf(['text'], null)]) {
    assert.throws(() => validate({ ...input, slots: [{ name: 'title', fieldTypes }] }),
      /slots\[0\]\.fieldTypes/);
  }
  for (const slots of [CustomArray.from(input.slots), Array(1), Object.assign(Array(1), { extra: input.slots[0] }),
    Object.assign([...input.slots], { extra: input.slots[0] })]) {
    assert.throws(() => validate({ ...input, slots }), /slots/);
  }
});
