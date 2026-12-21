// M5.1's proof, short of the owner's sign-off: the 30 type contracts are well formed and documented, every turn-into
// between any two of them states its whole loss ledger (judge/lib/m5-contracts.mjs), and the seven PortableDoc catalog
// types draw safe, semantic markup through page-render.js (judge/lib/m5-catalog.mjs). The criterion itself stays
// unmet in docs/roadmap.json until the owner signs every ledger; the proof fails if it is marked met before then.
// Plant faults in memory for literal comparisons and in a throwaway copy of src/ for the integration checks.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { auditContracts, auditLedgers, documentedTypes } from './lib/m5-contracts.mjs';
import { compareContracts } from './lib/m5-expectations.mjs';
import literals from './cases/m5-contracts.json' with { type: 'json' };
import { auditSignoff } from './lib/m5-signoff.mjs';
import { auditCatalog, CASES, CATALOG } from './lib/m5-catalog.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DOC = readFileSync(join(ROOT, 'docs/TYPE-CONTRACTS.md'), 'utf8');
const ROADMAP = JSON.parse(readFileSync(join(ROOT, 'docs/roadmap.json'), 'utf8'));
const CRITERION = 'Contracts exist for the 30 most-used types with signed loss ledgers';
// A floor: a new contract only adds. 30 × 30 ordered pairs, each with one or two maps.
const FLOOR = { types: 30, pairs: 900, conversions: 1700, ledgers: 69 };

/** The editor's modules under a src/ directory. @param {string} root */
async function editor(root) {
  const load = (/** @type {string} */ path) => import(pathToFileURL(join(root, 'src', path)).href);
  const mods = await Promise.all(['model/type-contracts.js', 'model/contracts.js', 'model/loss-ledger.js',
    'ops/turn-into.js', 'model/block-roles.js', 'canvas/page-render.js', 'canvas/page-render-catalog.js'].map(load));
  return /** @type {any} */ (Object.assign({}, ...mods));
}

/** M5.1's row in the roadmap. */
function criterion() {
  const row = ROADMAP.milestones.find((/** @type {any} */ m) => m.id === 'M5')
    ?.criteria.find((/** @type {any} */ c) => c.text === CRITERION);
  assert.ok(row, 'the roadmap names M5.1');
  return row;
}

/** Every audit, run on one src/ tree. @param {any} src @param {boolean} met */
function audits(src, met) {
  /** @param {() => { failures: string[] }} run */
  const safely = (run) => {
    try {
      return run();
    } catch (error) {
      return { failures: [`threw ${error?.message}`] };
    }
  };
  return { contracts: safely(() => auditContracts(src, DOC)), ledgers: safely(() => auditLedgers(src)),
    signoff: safely(() => auditSignoff(src, met)),
    catalog: safely(() => auditCatalog(src.blockHtml, src.CATALOG_TYPES, DOC)) };
}

/** An audit proves something only if it read something and found nothing. @param {{ failures: string[] }} result
 * @param {number} read @param {number} floor */
function proven(result, read, floor) {
  assert.ok(read > 0, 'nothing was read: an empty corpus fails');
  assert.ok(read >= floor, `${read} read, under the floor of ${floor}`);
  assert.deepEqual(result.failures, []);
}

const SRC = await editor(ROOT);

test('30 contracts match their literals and the types docs/TYPE-CONTRACTS.md names', () => {
  assert.deepEqual(documentedTypes(DOC).map((list) => list.length), [21, 2, 7]);
  const result = auditContracts(SRC, DOC);
  proven(result, result.types, FLOOR.types);
});

test('renaming form.submit to send fails the contract audit even with a valid frozen registry', () => {
  const registry = SRC.TYPE_CONTRACTS;
  const fields = Object.freeze(['kind', 'title', 'questions', 'send']);
  const form = Object.freeze({ ...registry.form, fields });
  const TYPE_CONTRACTS = Object.freeze({ ...registry, form });
  const result = auditContracts({ ...SRC, TYPE_CONTRACTS,
    getTypeContract: (type) => type === 'form' ? form : SRC.getTypeContract(type) }, DOC);
  assert.equal(result.failures.length, 1);
  assert.match(result.failures[0], /^form: expected .*"submit".*got .*"send"/);
});

test('each contract comparison notices edits on either side, including every dropped field', () => {
  const registry = SRC.TYPE_CONTRACTS;
  for (const [type, tuple] of Object.entries(literals)) {
    const actual = registry[type];
    const role = tuple[0] === 'body' ? 'media' : 'body';
    const changed = { ...literals, [type]: [role, ...tuple.slice(1)] };
    const mismatch = new RegExp(`^${type}: expected`);
    assert.match(compareContracts(registry, changed).join(), mismatch);
    for (const key of ['fields', 'bindingModes', 'targets']) {
      const list = actual[key];
      for (let i = 0; i < Math.max(1, list.length); i++) {
        const value = list.length ? list.toSpliced(i, 1) : ['extra'];
        const plant = { ...registry, [type]: { ...actual, [key]: value } };
        assert.match(compareContracts(plant).join(), mismatch, `${type}.${key}[${i}]`);
      }
    }
  }
});

test('empty contracts and a copy of live output cannot serve as expectations', () => {
  assert.match(compareContracts({}).join(), /contract types differ/);
  assert.match(compareContracts({}, {}).join(), /expected 30 literal contracts/);
  const registry = SRC.TYPE_CONTRACTS;
  const failures = compareContracts(registry, structuredClone(registry));
  assert.equal(failures.filter((f) => f.endsWith('expected a literal tuple')).length, 30);
});

test('every turn-into between two contract types discloses every drop, and its op and inverse agree', () => {
  const result = auditLedgers(SRC);
  proven(result, result.conversions, FLOOR.conversions);
  assert.ok(result.pairs >= FLOOR.pairs, `${result.pairs} pairs`);
});

test('the doc\'s example: heading into paragraph keeps the heading as text and drops only its level', () => {
  const { drops, ledger } = SRC.previewTurnInto({ id: 'h', type: 'heading', heading: 'Welcome', level: 2 },
    'paragraph', { heading: 'text' });
  assert.deepEqual(drops, ['level']);
  assert.deepEqual(ledger.mapped, [{ from: 'heading', to: 'text' }]);
  assert.deepEqual(ledger.declared.dropped, ['heading', 'label', 'level']);
});

test('each type ledger is its targets\' ledgers, no code signs for the owner, and M5.1 waits for the sign-off', () => {
  const met = criterion().met;
  const result = auditSignoff(SRC, met);
  proven(result, result.ledgers, FLOOR.ledgers);
  assert.equal(result.total, FLOOR.types);
  // The bar still open: the owner signs each ledger. Until then 0 of 30 are signed and the criterion is unmet.
  assert.equal(result.signed, 0, 'a ledger is signed; record the owner\'s sign-off before reading it as met');
  assert.equal(met, false);
});

test('M5.1 marked met with an unsigned ledger fails the proof', () => {
  assert.match(auditSignoff(SRC, true).failures.join('\n'), /M5\.1 is marked met with 0 of 30 signed/);
});

test('the seven catalog types draw semantic markup through page-render.js, every stored word kept as text', () => {
  assert.deepEqual(CASES.map((c) => c.type).sort(), CATALOG);
  const result = auditCatalog(SRC.blockHtml, SRC.CATALOG_TYPES, DOC);
  proven(result, result.drawn, CATALOG.length);
});

test('an empty corpus fails the proof', () => {
  const none = { ...SRC, TYPE_CONTRACTS: {} };
  assert.throws(() => proven(auditLedgers(none), auditLedgers(none).conversions, 1), /empty corpus fails/);
  assert.throws(() => proven(auditContracts(none, DOC), auditContracts(none, DOC).types, 1), /empty corpus fails/);
});

// Each fault is planted in a throwaway copy of src/ (the tree itself is never written) and must fail its audit.
const PLANTS = [
  { name: 'a contract goes missing', audit: 'contracts', edits: [['model/type-contracts.js',
    "contract('video', 'media', ['src', 'poster', 'captions', 'loop'], ['media'], ['embed', 'figure']),", '']] },
  { name: 'a contract claims a role no block has', audit: 'contracts', edits: [['model/type-contracts.js',
    'contract(\'toc\', \'nav\',', 'contract(\'toc\', \'menu\',']] },
  { name: 'the plan drops a field without saying so', audit: 'ledgers', edits: [['model/contracts.js',
    'drops: losses(block, kept).sort() };',
    "drops: losses(block, kept).sort().filter((p) => p !== 'legacyNote') };"]] },
  { name: 'the preview\'s ledger leaves out a drop', audit: 'ledgers', edits: [['model/loss-ledger.js',
    'dropped: Object.freeze([...drops]),', 'dropped: Object.freeze(drops.slice(1)),']] },
  { name: 'the op accepts drops it was not told', audit: 'ledgers', edits: [['ops/turn-into.js',
    'throw new OpRefused(\'drops\', \'turn-into needs the exact sorted loss ledger\');', 'void 0;']] },
  { name: 'code signs a ledger for the owner', audit: 'signoff', edits: [['model/loss-ledger.js',
    "Object.freeze({ status: 'unsigned', signer: 'owner' })",
    "Object.freeze({ status: 'signed', signer: 'owner' })"]] },
  { name: 'an eyebrow draws its words unescaped', audit: 'catalog',
    failure: 'eyebrow: stored words became an element', variants: [
      ['style="${EYEBROW}">${opts.escape(text)}</p>', 'style="${EYEBROW}">${text}</p>'],
      ['part.text ? say(part.text)',
        `part.text ? (mark.endsWith('data-slot="agility-eyebrow"') ? part.text : say(part.text))`],
    ] },
  { name: 'every tab opens at once', audit: 'catalog',
    failure: 'tabs: the first tab is not the open one', variants: [
      ["`${group}${i ? '' : ' open'}`", '`${group} open`'],
      ['tabs ? !count : data.open === true', 'tabs || data.open === true'],
    ] },
];

// Inline markup and the shared catalog tree express the same decisions differently. Count all original
// sites across both files before replacing, so a missing plant or a partial edit fails even during a move.
/** @param {string} dir @param {string[][]} variants */
function plantCatalog(dir, variants) {
  let expected = 0, applied = 0;
  for (const file of ['page-render-catalog.js', 'catalog-parts.js']) {
    const path = join(dir, 'src/canvas', file);
    if (!existsSync(path)) continue;
    const source = readFileSync(path, 'utf8');
    let changed = source;
    for (const [find, replace] of variants) {
      expected += source.split(find).length - 1;
      changed = changed.replaceAll(find, () => {
        applied++;
        return replace;
      });
    }
    if (changed !== source) writeFileSync(path, changed);
  }
  assert.ok(expected > 0, 'no catalog plant site found in either renderer file');
  assert.equal(applied, expected, 'every catalog plant site must be edited');
}

/** @type {string[]} */ const copies = [];
after(() => copies.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** A copy of src/ with the fault planted. @param {(typeof PLANTS)[number]} plant */
function planted(plant) {
  const dir = mkdtempSync(join(tmpdir(), 'm5-block-contracts-'));
  copies.push(dir);
  cpSync(join(ROOT, 'src'), join(dir, 'src'), { recursive: true, filter: (f) => !f.endsWith('.test.mjs') });
  writeFileSync(join(dir, 'package.json'), readFileSync(join(ROOT, 'package.json')));
  if (plant.variants) {
    plantCatalog(dir, plant.variants);
    return dir;
  }
  for (const [file, find, replace] of plant.edits) {
    const path = join(dir, 'src', file), text = readFileSync(path, 'utf8');
    assert.equal(text.split(find).length, 2, `the plant's text is in ${file} once: ${find}`);
    writeFileSync(path, text.replace(find, () => replace));
  }
  return dir;
}

for (const plant of PLANTS) {
  test(`planted fault fails the proof: ${plant.name}`, async () => {
    const result = audits(await editor(planted(plant)), criterion().met);
    const { failures } = result[plant.audit];
    assert.ok(failures.length > 0, 'the planted fault went unnoticed');
    if (plant.failure) assert.ok(failures.includes(plant.failure), JSON.stringify(failures));
  });
}
