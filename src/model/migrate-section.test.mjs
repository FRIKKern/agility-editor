import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createM1Page } from './m1-page.js';
import { CURRENT_SPELLING, migrateSection, readStoredSection, StoredSectionError } from './migrate-section.js';
import { validateSection } from './place.js';

/** A section as Barkpark stores it: bare grid tokens and no relation list. */
const stored = () => ({
  type: 'section', id: 'pond', role: 'banner', _rev: '7',
  blocks: [
    { type: 'heading', id: 'pond-heading', level: 2, text: 'Pond' },
    { type: 'image', id: 'pond-image', src: 'https://example.com/pond.png', alt: 'A still pond' },
  ],
  layout: {
    mode: 'place', grid: { row: 'md', gap: 'sm' },
    frames: {
      wide: { cols: 12, ref: true, places: {
        'pond-heading': { area: [1, 1, 2, 7], z: 1 }, 'pond-image': { area: [1, 5, 4, 13], focal: [0.3, 0.6] } } },
      compact: { cols: 4, pin: { by: 'owner', reason: 'image first' }, places: {
        'pond-image': { area: [1, 1, 3, 5], focal: [0.5, 0.2] }, 'pond-heading': { area: [3, 1, 4, 5] } } },
    },
  },
});

/** @param {() => unknown} read @param {string} code @param {RegExp} message */
function refused(read, code, message) {
  assert.throws(read, (error) => {
    assert.ok(error instanceof StoredSectionError, `a StoredSectionError, not ${error}`);
    assert.equal(error.code, code);
    assert.match(error.message, message);
    return true;
  });
}

test('a Barkpark-stored section reads as seam 1, naming each step, and keeps everything else', () => {
  const raw = stored();
  const { section, from, steps } = migrateSection(raw);
  assert.equal(from, 'portabledoc-1');
  assert.deepEqual(steps, [
    'layout.grid.row: md -> token:row.m', 'layout.grid.gap: sm -> token:gap.s', 'layout.relations: left out -> []',
  ]);
  assert.deepEqual(validateSection(section), []);
  const expected = stored();
  expected.layout.grid = { row: 'token:row.m', gap: 'token:gap.s' };
  Object.assign(expected.layout, { relations: [] });
  assert.deepEqual(section, expected);
  assert.deepEqual(raw, stored(), 'the stored section is not changed');
  assert.notEqual(section.layout, raw.layout);
});

test('every bare name Barkpark reads maps to its token, and only those', () => {
  const cases = [['row', 'sm', 'token:row.s'], ['row', 'md', 'token:row.m'], ['row', 'lg', 'token:row.l'],
    ['gap', 'none', 'token:gap.none'], ['gap', 'sm', 'token:gap.s'], ['gap', 'md', 'token:gap.m'],
    ['gap', 'lg', 'token:gap.l']];
  for (const [key, bare, token] of cases) {
    const raw = stored();
    raw.layout.grid[key] = bare;
    assert.equal(migrateSection(raw).section.layout.grid[key], token, `${key} ${bare}`);
  }
  // Barkpark draws an unknown name as "md". Reading it as md here would be a guess, so it is refused instead.
  for (const [key, bare] of [['row', 'none'], ['row', 'xl'], ['gap', 'xs'], ['row', '48px'], ['gap', 'MD']]) {
    const raw = stored();
    raw.layout.grid[key] = bare;
    refused(() => migrateSection(raw), 'grid-token', new RegExp(`^section\\.layout\\.grid\\.${key}: `));
  }
});

test('the current spelling reads unchanged, twice, byte for byte', () => {
  const page = createM1Page();
  const once = migrateSection(page);
  assert.equal(once.from, CURRENT_SPELLING);
  assert.deepEqual(once.steps, []);
  assert.deepEqual(once.section, page);
  const twice = migrateSection(once.section);
  assert.deepEqual(twice, { section: once.section, from: 'seam-1', steps: [] });
  assert.equal(JSON.stringify(twice.section), JSON.stringify(once.section));
  assert.equal(JSON.stringify(migrateSection(stored()).section),
    JSON.stringify(migrateSection(migrateSection(stored()).section).section));
});

test('fields the seam may add later, and host keys, are kept as stored', () => {
  const raw = Object.assign(stored(), { field_revs: { title: '3' }, variant: 'inset' });
  Object.assign(raw.layout, { note: 'kept' });
  Object.assign(raw.layout.frames.wide.places['pond-image'], { crop: 'square' });
  const { section } = migrateSection(raw);
  assert.deepEqual(section.field_revs, { title: '3' });
  assert.equal(section._rev, '7');
  assert.equal(section.variant, 'inset');
  assert.equal(/** @type {any} */ (section.layout).note, 'kept');
  assert.equal(/** @type {any} */ (section.layout.frames.wide.places['pond-image']).crop, 'square');
});

test('a section newer than seam 1 v1 is refused with the seam finding, never dropped', () => {
  const mail = stored();
  Object.assign(mail.layout.frames, { mail: { cols: 1 } });
  refused(() => migrateSection(mail), 'frame-reserved', /^section\.layout\.frames\.mail: mail is a reserved frame/);
  const stack = stored();
  Object.assign(stack.layout, { relations: [{ rel: 'stack', blocks: ['pond-heading', 'pond-image'] }] });
  refused(() => migrateSection(stack), 'rel', /stack is not in the v1 vocabulary/);
  const grid = stored();
  grid.layout.mode = 'flow';
  refused(() => migrateSection(grid), 'mode', /^section\.layout\.mode: /);
  const relations = stored();
  Object.assign(relations.layout, { relations: null });
  refused(() => migrateSection(relations), 'relations', /^section\.layout\.relations: relations is a list/);
});

test('a refusal carries every finding, and the stored section is untouched', () => {
  const raw = stored();
  raw.layout.frames.compact.places['pond-image'].focal = [2, 0];
  raw.layout.frames.wide.ref = false;
  const before = JSON.stringify(raw);
  assert.throws(() => migrateSection(raw), (error) => {
    assert.ok(error instanceof StoredSectionError);
    assert.deepEqual(error.findings.map((f) => f.code), ['ref', 'focal']);
    assert.equal(error.path, 'section.layout.frames');
    return true;
  });
  assert.equal(JSON.stringify(raw), before);
});

test('corrupt data is refused as stored-data; getters never run, a throwing proxy trap becomes a refusal', () => {
  let ran = 0;
  const trap = () => { ran++; throw new Error('trap ran'); };
  const cycle = stored();
  Object.assign(cycle.blocks[0], { self: cycle });
  const getter = Object.defineProperty(stored(), 'id', { enumerable: true, get() { ran++; return 'pond'; } });
  const hidden = Object.defineProperty(stored(), 'note', { value: 'hidden' });
  const sparse = stored();
  delete sparse.layout.frames.wide.places['pond-image'].focal[0];
  const symbol = Object.assign(stored(), { [Symbol('x')]: 1 });
  /** @type {[unknown, RegExp][]} */
  const cases = [
    [cycle, /^section\.blocks\.0\.self: expected acyclic JSON data/],
    [getter, /^section: expected enumerable data properties/],
    [hidden, /^section: expected enumerable data properties/],
    [sparse, /focal: expected a dense list/],
    [symbol, /^section: expected string keys/],
    [Object.assign(stored(), { at: new Date(0) }), /^section\.at: expected acyclic JSON data/],
    [Object.assign(stored(), { at: () => {} }), /^section\.at: /],
    [Object.assign(stored(), { at: undefined }), /^section\.at: /],
    [Object.assign(stored(), { at: Number.NaN }), /^section\.at: /],
    [new Proxy(stored(), { getPrototypeOf: trap, ownKeys: trap, get: trap }), /^section: cannot be read as JSON data/],
  ];
  for (const [raw, message] of cases) refused(() => migrateSection(raw), 'stored-data', message);
  assert.equal(ran, 1, 'only the proxy trap ran, and its error became a refusal');
});

test('something that is not a section object is refused', () => {
  for (const raw of [null, 'section', 3, true]) refused(() => migrateSection(raw), 'section', /^section: /);
  refused(() => migrateSection([stored()]), 'section', /^section: a stored section is an object/);
  refused(() => migrateSection({ ...stored(), type: 'paragraph' }), 'section-type', /^section\.type: /);
});

test('the editor\'s reader gives the section, null for none, or the refusal\'s message; data never throws', () => {
  assert.deepEqual(readStoredSection(stored()), { section: migrateSection(stored()).section });
  assert.deepEqual(readStoredSection(null), { section: null });
  assert.deepEqual(readStoredSection(undefined), { section: null });
  const cycle = stored();
  Object.assign(cycle.layout, { self: cycle });
  assert.deepEqual(readStoredSection(cycle), { fault: 'section.layout.self: expected acyclic JSON data' });
  assert.deepEqual(readStoredSection('section'), { fault: 'section: a stored section is an object' });
  const deep = stored();
  /** @type {any} */ let tail = deep.blocks[0];
  for (let depth = 0; depth < 20000; depth++) tail = Object.assign(tail, { child: {} }).child;
  assert.deepEqual(readStoredSection(deep), { fault: 'section: cannot be read as JSON data' });
});
