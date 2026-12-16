// What the reader refuses beyond seam 1's own findings: corrupt blocks, tokens v1 does not draw, prototype keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createM1Page } from './m1-page.js';
import { migrateSection, readStoredSection, StoredSectionError } from './migrate-section.js';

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

test('corrupt blocks are refused with a finding, never thrown past the reader', () => {
  /** @type {[unknown, string, string][]} */
  const cases = [
    [{}, 'blocks', 'section.blocks: blocks is a list'],
    [undefined, 'blocks', 'section.blocks: blocks is a list'],
    [[null], 'block', 'section.blocks.0: a block is an object with a string id and type'],
    [[123], 'block', 'section.blocks.0: a block is an object with a string id and type'],
    [[{ id: 'pond-heading' }], 'block', 'section.blocks.0: a block is an object with a string id and type'],
    [[{ type: 'heading', id: 7 }], 'block', 'section.blocks.0: a block is an object with a string id and type'],
  ];
  for (const [blocks, code, message] of cases) {
    const raw = stored();
    if (blocks === undefined) delete (/** @type {any} */ (raw)).blocks;
    else Object.assign(raw, { blocks });
    refused(() => migrateSection(raw), code, new RegExp(`^${message.replace(/\./g, '\\.')}$`));
    assert.deepEqual(readStoredSection(raw), { fault: message });
  }
});

test('a token seam 1 spells right but v1 does not draw, or a token for the other key, is refused', () => {
  const cases = [
    ['row', 'token:row.xl'], ['row', 'token:gap.m'], ['gap', 'token:row.s'], ['gap', 'token:gap.xl'],
    ['row', 'token:row.none'], ['row', 'token:row.md'],
  ];
  for (const [key, token] of cases) {
    const raw = stored();
    raw.layout.grid[key] = token;
    const message = new RegExp(`^section\\.layout\\.grid\\.${key}: ${token} is not a v1 ${key} token`);
    refused(() => migrateSection(raw), 'grid-token', message);
  }
  const both = stored();
  both.layout.grid = { row: 'token:gap.s', gap: 'token:row.l' };
  assert.throws(() => migrateSection(both), (/** @type {any} */ error) => {
    assert.deepEqual(error.findings.map((f) => f.path), ['layout.grid.row', 'layout.grid.gap']);
    return true;
  });
  assert.deepEqual(readStoredSection(both),
    { fault: 'section.layout.grid.row: token:gap.s is not a v1 row token (token:row.s, token:row.m, token:row.l)' });
});

test('prototype keys are refused at any depth, each with its path', () => {
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const text = JSON.stringify(stored());
    const root = JSON.parse(text.replace('"type":"section"', `"type":"section","${key}":{"polluted":true}`));
    refused(() => migrateSection(root), 'unsafe-key', new RegExp(`^section\\.${key}: ${key} is not allowed`));
    const nested = JSON.parse(text.replace('"z":1', `"z":1,"${key}":1`));
    refused(() => migrateSection(nested), 'unsafe-key',
      new RegExp(`^section\\.layout\\.frames\\.wide\\.places\\.pond-heading\\.${key}: `));
  }
  const all = JSON.parse(JSON.stringify(stored())
    .replace('"type":"section"', '"type":"section","prototype":1,"constructor":1,"__proto__":1'));
  assert.throws(() => migrateSection(all), (/** @type {any} */ error) => {
    assert.deepEqual(error.findings.map((f) => f.path), ['__proto__', 'constructor', 'prototype']);
    return true;
  });
  assert.equal(/** @type {any} */ ({}).polluted, undefined, 'nothing reached Object.prototype');
});

test('the editor\'s reader returns a fault, never throws, for any shape of corrupt payload', () => {
  const junk = [0, -1, 'x', true, [], [null], {}, { type: 'section' }, { type: 'section', blocks: {} },
    { type: 'section', blocks: [], layout: [] }, { type: 'section', blocks: [], layout: { mode: 'place' } },
    { type: 'section', blocks: [], layout: { mode: 'place', grid: [], frames: [], relations: {} } },
    { type: 'section', blocks: [], layout: { mode: 'place', grid: {}, frames: { wide: null }, relations: [null] } },
    { type: 'section', blocks: [], layout: { mode: 'place', grid: {}, frames: { wide: { places: [] } } } },
    { type: 'section', blocks: [], layout: { mode: 'place', grid: {}, frames: { wide: { places: { a: [] } } } } },
    { type: 'section', blocks: [], layout: { mode: 'place', grid: {}, frames: {}, relations: [{ rel: 'align' }] } }];
  for (const raw of junk) {
    const result = readStoredSection(raw);
    assert.equal(typeof result.fault, 'string', JSON.stringify(raw));
    assert.match(result.fault, /^section(\.[\w.-]+)?: /);
  }
});

test('a block id that names prototype machinery keeps its place, as test/m3-derived-default.test.mjs requires', () => {
  const text = JSON.stringify(stored())
    .replaceAll('"pond-heading"', '"__proto__"').replaceAll('"pond-image"', '"constructor"');
  const { section } = migrateSection(JSON.parse(text));
  const places = section.layout.frames.compact.places;
  assert.deepEqual(Object.getOwnPropertyDescriptor(places, '__proto__')?.value, { area: [3, 1, 4, 5] });
  assert.deepEqual(Object.keys(places).sort(), ['__proto__', 'constructor']);
  const orphan = JSON.parse(text.replace('"constructor":{"area":[1,1,3,5]', '"prototype":{"area":[1,1,3,5]'));
  refused(() => migrateSection(orphan), 'unsafe-key', /^section\.layout\.frames\.compact\.places\.prototype: /);
  const field = JSON.parse(text.replace('"alt":"A still pond"', '"alt":"A still pond","constructor":1'));
  refused(() => migrateSection(field), 'unsafe-key', /^section\.blocks\.1\.constructor: /);
});

test('a loaded section keeps the stored key order, so the standalone shell\'s JSON comparison sees no edit', () => {
  const page = Object.assign(createM1Page(), { _rev: '3', field_revs: { title: '1' } });
  const text = JSON.stringify(page);
  assert.deepEqual(Object.keys(page.layout.frames.compact.places), ['h1', 'p1', 'img', 'a1']);
  const { section } = /** @type {{ section: any }} */ (readStoredSection(JSON.parse(text)));
  assert.equal(JSON.stringify(section), text, 'byte for byte, places h1, p1, img, a1 and section fields as stored');
  assert.deepEqual(Object.keys(section), ['type', 'id', 'blocks', 'layout', '_rev', 'field_revs']);
  assert.deepEqual(Object.keys(section.layout.frames.compact.places), ['h1', 'p1', 'img', 'a1']);
  // Barkpark's spelling: only the two token values change, and the added relation list comes last.
  const bare = JSON.parse(text.replace('"token:row.m"', '"md"').replace('"token:gap.m"', '"md"'));
  delete bare.layout.relations;
  const read = /** @type {{ section: any }} */ (readStoredSection(bare)).section;
  assert.deepEqual(Object.keys(read.layout), ['mode', 'grid', 'frames', 'relations']);
  assert.equal(JSON.stringify(read.layout.frames), JSON.stringify(page.layout.frames));
  assert.equal(JSON.stringify(read.blocks), JSON.stringify(page.blocks));
});
