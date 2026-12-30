// M5: every stored version of every golden migrates. Each section in every page of goldens/place/ and
// goldens/layout-verbs/ is stored in both spellings it exists in (Barkpark's "portabledoc-1", and this editor's
// "seam-1"), and each is read through src/model/migrate-section.js, the reader <bp-agility> loads every section with.
// The migrated page must hold seam 1, keep every id, place, focal point, pin and relation, and still take the
// golden's op to the golden's own result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { migrateSection } from '../src/model/migrate-section.js';
import { readingOrder, validateSection } from '../src/model/place.js';
import { applyOp, OpRefused } from '../src/ops/place.js';
import { applyTurnInto } from '../src/ops/turn-into.js';

const SETS = ['place', 'layout-verbs'];
const GOLDENS = SETS.flatMap((set) => {
  const dir = new URL(`../goldens/${set}/`, import.meta.url);
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((file) => ({ name: `${set}/${file}`, ...JSON.parse(readFileSync(new URL(file, dir), 'utf8')) }));
});

// Barkpark's spelling of seam 1's grid tokens, for writing a seam-1 golden back the way Barkpark stores it.
const BARE = new Map([['token:row.s', 'sm'], ['token:row.m', 'md'], ['token:row.l', 'lg'], ['token:gap.none', 'none'],
  ['token:gap.s', 'sm'], ['token:gap.m', 'md'], ['token:gap.l', 'lg']]);

/** @param {any} section */
const isPlaced = (section) => section?.type === 'section' && section.layout?.mode === 'place';

/** The section the way Barkpark stores it: bare grid tokens, an empty relation list left out. @param {any} section */
function asBarkpark(section) {
  const out = structuredClone(section);
  const { layout } = out;
  for (const key of ['row', 'gap']) {
    assert.ok(BARE.has(layout.grid[key]) || !layout.grid[key].startsWith('token:'), `${layout.grid[key]} spells bare`);
    layout.grid[key] = BARE.get(layout.grid[key]) ?? layout.grid[key];
  }
  if (Array.isArray(layout.relations) && !layout.relations.length) delete layout.relations;
  return out;
}

/** Every stored spelling of one golden section, with the seam-1 section each must read as. @param {any} stored */
function storedVersions(stored) {
  const current = migrateSection(stored).section;
  return [
    { spelling: 'as stored', stored },
    { spelling: 'portabledoc-1', stored: asBarkpark(current) },
    { spelling: 'seam-1', stored: current },
  ].map((version) => ({ ...version, current }));
}

/** @param {any} value */
function deepFreeze(value) {
  if (value !== null && typeof value === 'object') Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

/** What a migration may not lose, by block id and frame. @param {any} section */
function kept(section) {
  const frames = Object.entries(section.layout.frames).map(([name, f]) => ({
    name, cols: f.cols, ref: f.ref, pin: f.pin, places: f.places,
    focal: Object.fromEntries(Object.entries(f.places ?? {}).filter(([, p]) => p.focal)
      .map(([id, p]) => [id, p.focal])),
  }));
  return { id: section.id, order: readingOrder(section), blocks: section.blocks, variant: section.variant,
    role: section.role, frames, relations: section.layout.relations ?? [] };
}

/** The page with each placed section migrated. @param {any} page */
const migratePage = (page) => ({
  ...page, blocks: page.blocks.map((block) => isPlaced(block) ? migrateSection(block).section : block),
});

/** @param {any} section @param {any} op */
const run = (section, op) =>
  (op.op === 'turn-into' || op.op === 'replace-block' ? applyTurnInto : applyOp)(section, op);

/** The section a golden's op acts on. Barkpark's turn-into names a child, not the section.
 * @param {any} page @param {any} op */
const target = (page, op) => page.blocks.find((b) => isPlaced(b) && (op.section === undefined
  ? b.blocks.some((child) => child.id === op.id) : b.id === op.section));

test('the migration suite reads all 22 goldens, both Barkpark and Agility spellings, and an empty set fails', () => {
  assert.ok(GOLDENS.length > 0, 'no goldens found');
  assert.equal(GOLDENS.length, 22);
  const sections = GOLDENS.flatMap((g) => [g.before, g.after].filter(Boolean))
    .flatMap((page) => page.blocks.filter(isPlaced));
  assert.equal(sections.length, 39);
  const spellings = sections.map((s) => migrateSection(s).from);
  assert.equal(spellings.filter((s) => s === 'portabledoc-1').length, 10, 'Barkpark pages are stored bare');
  assert.equal(spellings.filter((s) => s === 'seam-1').length, 29);
});

test('every stored version of every golden section migrates to seam 1 and keeps its layout', () => {
  for (const { name, ...golden } of GOLDENS) {
    for (const page of [golden.before, golden.after].filter(Boolean)) {
      assert.equal(page.version, 1, 'goldens are PortableDoc pages of version 1');
      const placed = page.blocks.filter(isPlaced);
      assert.ok(placed.length > 0, 'the page holds a placed section');
      for (const original of placed) {
        for (const { spelling: how, stored, current } of storedVersions(original)) {
          const spelling = `${name}, ${how}`;
          const before = JSON.stringify(stored);
          const { section, steps } = migrateSection(deepFreeze(structuredClone(stored)));
          assert.equal(JSON.stringify(stored), before, `${spelling}: the stored section is not changed`);
          assert.deepEqual(validateSection(section), [], `${spelling}: holds seam 1`);
          assert.deepEqual(section, current, `${spelling}: reads as the same seam-1 section`);
          assert.deepEqual(kept(section), kept(original), `${spelling}: ids, order, places, focal, pins, relations`);
          assert.equal(steps.length > 0, !isDeepStrictEqual(stored, current), `${spelling}: a step for each change`);
          const again = migrateSection(section);
          assert.deepEqual(again, { section, from: 'seam-1', steps: [] }, `${spelling}: idempotent`);
          assert.equal(JSON.stringify(again.section), JSON.stringify(section), `${spelling}: byte-identical twice`);
        }
      }
    }
  }
});

test('each migrated page still takes its golden\'s op to the golden\'s result', () => {
  const rest = (page) => ({ ...page, blocks: page.blocks.filter((b) => !isPlaced(b)) });
  for (const golden of GOLDENS) {
    const before = migratePage(golden.before);
    assert.deepEqual(rest(before), rest(golden.before), `${golden.name}: nothing outside a placed section changes`);
    const input = target(before, golden.op);
    if (golden.refused) {
      assert.throws(() => run(input, golden.op), (error) => {
        assert.ok(error instanceof OpRefused);
        assert.equal(error.code, golden.refused.code);
        return true;
      });
      continue;
    }
    const after = migratePage(golden.after);
    const result = run(input, golden.op);
    assert.deepEqual(result.section, target(after, golden.op), golden.name);
    assert.deepEqual(validateSection(result.section), [], golden.name);
    assert.deepEqual(run(result.section, result.inverse).section, input, `${golden.name}: its inverse round-trips`);
  }
});
