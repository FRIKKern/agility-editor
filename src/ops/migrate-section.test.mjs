import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page, validateM1Page } from '../model/m1-page.js';
import { validateSection } from '../model/place.js';
import { CURRENT_SCHEMA_VERSION, migrateSection } from './migrate-section.js';

const wideOnly = () => ({
  id: 'intro', type: 'section', blocks: [{ id: 'heading', type: 'heading', heading: 'Welcome' }],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 24, ref: true, places: { heading: { area: [1, 1, 3, 25] } } } },
  },
});

function pinnedPair() {
  const section = createM1Page();
  section.layout.grid = { row: 'token:row.l', gap: 'token:gap.s' };
  section.layout.relations = [
    { rel: 'lead', block: 'h1' }, { rel: 'align', blocks: ['p1', 'img'], edge: 'top' },
  ];
  const { compact, wide } = section.layout.frames;
  compact.places.img.focal = [0, 1];
  wide.places.h1.z = 2;
  section.blocks.reverse();
  return section;
}

/** @param {any} value */
function freezeData(value) {
  if (value === null || typeof value !== 'object') return value;
  Object.values(value).forEach(freezeData);
  return Object.freeze(value);
}

const goldens = [
  { name: 'wide only', create: wideOnly },
  { name: 'pinned wide and compact', create: pinnedPair },
  { name: 'M1 draft', create: createM1Page },
];

for (const { name, create } of goldens) {
  test(`${name} migrates from every stored version`, () => {
    const expected = { ...create(), schemaVersion: 1 };
    for (const version of [undefined, 0, 1]) {
      const raw = create();
      if (version !== undefined) Object.assign(raw, { schemaVersion: version });
      if (version !== 1 && name === 'wide only') {
        delete raw.layout.relations;
        delete raw.layout.frames.wide.ref;
        if (version === 0) raw.layout.grid = /** @type {any} */ ({ row: 'token:row.m' });
        else delete raw.layout.grid;
      }
      const before = structuredClone(raw);
      const migrated = migrateSection(freezeData(raw));

      assert.equal(CURRENT_SCHEMA_VERSION, 1);
      assert.equal(migrated.fromVersion, version ?? 0);
      assert.equal(migrated.toVersion, 1);
      assert.equal(migrated.steps.length, version === 1 ? 0 : 1);
      assert.equal(validateSection(migrated.section).length, 0);
      assert.deepEqual(migrated.section, expected);
      assert.deepEqual(raw, before);
      assert.notEqual(migrated.section.blocks, raw.blocks);
      assert.notEqual(migrated.section.layout.frames, raw.layout.frames);
      assert.deepEqual(migrateSection(raw), migrated);
      assert.deepEqual(migrateSection(migrated.section), {
        section: migrated.section, fromVersion: 1, toVersion: 1, steps: [],
      });
      if (name === 'M1 draft') assert.deepEqual(validateM1Page(migrated.section), []);
    }
  });
}

test('an explicit undefined version and a derived compact frame migrate with a partial grid', () => {
  const raw = { ...wideOnly(), schemaVersion: undefined };
  Object.assign(raw.layout.grid, { row: undefined, gap: 'token:gap.l' });
  Object.assign(raw.layout.frames, { compact: { cols: 8 } });
  const { section, fromVersion } = migrateSection(raw);
  assert.equal(fromVersion, 0);
  assert.deepEqual(section.layout.grid, { row: 'token:row.m', gap: 'token:gap.l' });
  assert.deepEqual(section.layout.frames.compact, { cols: 8 });
  assert.deepEqual(validateSection(section), []);
});

test('an explicitly chosen compact reference wins over the v0 wide default', () => {
  const raw = { ...wideOnly(), schemaVersion: 0 };
  delete raw.layout.frames.wide.ref;
  Object.assign(raw.layout.frames, { compact: { cols: 8, ref: true } });
  assert.deepEqual(migrateSection(raw).section.layout.frames, raw.layout.frames);
});

test('refuses unsupported versions and incomplete v1 sections', () => {
  for (const schemaVersion of [-1, 0.5, 2, '0', '1', null]) {
    assert.throws(() => migrateSection({ ...wideOnly(), schemaVersion }), /schemaVersion: unsupported version/);
  }
  const raw = { ...wideOnly(), schemaVersion: 1 };
  delete raw.layout.relations;
  assert.throws(() => migrateSection(raw), /layout\.relations/);
  delete raw.layout.grid;
  assert.throws(() => migrateSection(raw), /layout\.grid/);
  assert.throws(() => migrateSection(null), /section: expected a plain record/);
  assert.throws(() => migrateSection({ ...raw, blocks: [null] }), /section\.blocks/);
});

test('refuses Seam 1 faults without changing the input', () => {
  const orphan = pinnedPair();
  orphan.blocks = orphan.blocks.filter(block => block.id !== 'img');
  const focal = pinnedPair();
  focal.layout.frames.compact.places.img.focal[1] = 1.1;
  const grid = wideOnly();
  grid.layout.grid.row = '48px';
  const refs = pinnedPair();
  refs.layout.frames.compact.ref = true;
  const cases = [
    { raw: orphan, message: /places\.img: img is not a child/ },
    { raw: focal, message: /compact\.places\.img\.focal/ },
    { raw: grid, message: /layout\.grid\.row/ },
    { raw: refs, message: /exactly one frame has ref: true/ },
  ];
  for (const { raw, message } of cases) {
    const before = structuredClone(raw);
    assert.throws(() => migrateSection(freezeData(raw)), message);
    assert.deepEqual(raw, before);
  }
});

test('refuses top-level and nested proxies before their traps run', () => {
  let calls = 0;
  const trap = () => { calls++; throw new Error('proxy trap ran'); };
  const handler = { getPrototypeOf: trap, ownKeys: trap, getOwnPropertyDescriptor: trap, get: trap };
  const raw = wideOnly();
  assert.throws(() => migrateSection(new Proxy(raw, handler)), /section: proxies/);
  assert.throws(() => migrateSection(new Proxy(raw, {})), /section: proxies/);
  raw.blocks = new Proxy(raw.blocks, handler);
  assert.throws(() => migrateSection(raw), /section\.blocks: proxies/);
  const revoked = Proxy.revocable(raw.layout, handler);
  revoked.revoke();
  assert.throws(() => migrateSection({ ...wideOnly(), layout: revoked.proxy }), /section\.layout: proxies/);
  assert.equal(calls, 0);
});

test('refuses getters, setters and hidden properties without reading them', () => {
  let reads = 0;
  const raw = wideOnly();
  Object.defineProperty(raw, 'schemaVersion', { enumerable: true, get() { reads++; return 0; } });
  assert.throws(() => migrateSection(raw), /schemaVersion: expected an enumerable data property/);
  const nested = wideOnly();
  Object.defineProperty(nested.layout.frames.wide.places.heading.area, '0', { set() { reads++; } });
  assert.throws(() => migrateSection(nested), /area\.0: expected an enumerable data property/);
  const hidden = Object.defineProperty(wideOnly(), 'note', { value: 'hidden' });
  assert.throws(() => migrateSection(hidden), /note: expected an enumerable data property/);
  assert.equal(reads, 0);
});

test('refuses cycles, sparse arrays and class instances', () => {
  const cycle = wideOnly();
  Object.assign(cycle.blocks[0], { content: [cycle] });
  assert.throws(() => migrateSection(cycle), /acyclic stored data/);
  const sparse = pinnedPair();
  const { focal } = sparse.layout.frames.compact.places.img;
  delete focal[0];
  assert.throws(() => migrateSection(sparse), /focal: expected a dense list/);
  Object.assign(focal, { extra: 0 });
  assert.throws(() => migrateSection(sparse), /focal: expected a dense list/);
  assert.throws(() => migrateSection({ ...wideOnly(), content: new Date(0) }), /plain record or list/);
});
