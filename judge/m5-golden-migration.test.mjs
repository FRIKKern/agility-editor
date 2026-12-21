// M5.3: every stored version of every golden migrates. Each placed section of every file under goldens/ is stored
// in every spelling it can be stored in (judge/lib/golden-migration.mjs) and loaded through the editor's own
// setSection; each hostile payload (judge/lib/hostile-sections.mjs) is refused without an exception. Then each
// planted fault, made in a throwaway copy of src/, must turn the proof red: a proof that cannot fail proves nothing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { auditGoldens, goldenFiles, goldenSections, storedVersions } from './lib/golden-migration.mjs';
import { auditHostile, HOSTILE } from './lib/hostile-sections.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// The corpus today: goldens/place (10) and goldens/layout-verbs (12), 39 placed sections in their pages. A floor,
// so a new golden only adds; a golden that drops out, or an empty corpus, fails.
const FLOOR = { files: 22, sections: 39 };
const SECTIONS = goldenSections(ROOT);

/** The editor's modules under a src/ directory. @param {string} root */
async function editor(root) {
  const load = (/** @type {string} */ path) => import(pathToFileURL(join(root, 'src', path)).href);
  const [controller, migrate, place] = await Promise.all([
    load('element/controller.js'), load('model/migrate-section.js'), load('model/place.js')]);
  return { createController: controller.createController, validateSection: place.validateSection, ...migrate };
}

/** An audit proves something only if it read something and found nothing. @param {{ failures: string[] }} result
 * @param {number} read */
function proven(result, read) {
  assert.ok(read > 0, 'nothing was read: an empty corpus fails');
  assert.deepEqual(result.failures, []);
}

test('the corpus is every golden file, each with a placed section, at or over the floor', () => {
  const files = goldenFiles(ROOT);
  assert.ok(files.length >= FLOOR.files, `${files.length} golden files, under ${FLOOR.files}`);
  assert.deepEqual([...new Set(SECTIONS.map((s) => s.file))], files, 'every golden file holds a placed section');
  assert.ok(SECTIONS.length >= FLOOR.sections, `${SECTIONS.length} sections, under ${FLOOR.sections}`);
  const versions = SECTIONS.map(({ section }) => storedVersions(section));
  assert.ok(versions.every((list) => list.length >= 4), 'each section in at least 4 distinct stored versions');
  const rows = versions.flat().map((v) => v.stored.layout.grid.row);
  assert.ok(rows.some((r) => !r.startsWith('token:')), 'Barkpark\'s bare spelling is in the corpus');
  assert.ok(rows.some((r) => r.startsWith('token:')), 'the editor\'s seam-1 spelling is in the corpus');
  assert.ok(versions.flat().some((v) => !Object.hasOwn(v.stored.layout, 'relations')), 'relations left out');
});

test('an empty corpus fails the proof', async () => {
  const src = await editor(ROOT);
  assert.throws(() => proven(auditGoldens(src, []), auditGoldens(src, []).versions), /empty corpus fails/);
  assert.throws(() => proven(auditHostile(src, []), auditHostile(src, []).payloads), /empty corpus fails/);
});

test('every stored version of every golden section loads through setSection as seam 1, keeping it all', async () => {
  const result = auditGoldens(await editor(ROOT), SECTIONS);
  proven(result, result.versions);
  assert.ok(result.versions >= FLOOR.sections * 4, `${result.versions} stored versions`);
});

test('every hostile stored section is refused cleanly by the reader and by setSection', async () => {
  const result = auditHostile(await editor(ROOT), SECTIONS);
  proven(result, result.payloads);
  assert.equal(result.payloads, HOSTILE.length * SECTIONS.length);
});

// Each fault is planted in a throwaway copy of src/ (the tree itself is never written) and must fail an audit.
const MIGRATE = 'model/migrate-section.js', READ = 'model/migrate-section-read.js';
const CONTROLLER = 'element/controller.js';
const PLANTS = [
  { name: 'Barkpark\'s "sm" gap is no longer read', audit: 'goldens', edits: [
    [MIGRATE, '[\'sm\', \'token:gap.s\'], ', '']] },
  { name: 'a left-out relation list stays left out', audit: 'goldens', edits: [
    [MIGRATE, 'put(layout, \'relations\', []);', '']] },
  { name: 'the copy sorts keys instead of keeping their order', audit: 'goldens', edits: [
    [READ, 'call(ownKeys, undefined, [object]);', 'call(ownKeys, undefined, [object]).slice().sort();']] },
  { name: 'setSection keeps the stored section unread', audit: 'goldens', edits: [
    [CONTROLLER, 'section = loaded; selected = [];', 'section = /** @type {any} */ (value); selected = [];']] },
  { name: 'corrupt blocks reach the validator and throw', audit: 'hostile', edits: [
    [MIGRATE, 'blockFindings(own(section, \'blocks\'))', '[]'],
    // The reader's last resort: an error no check names leaves as itself instead of as a refusal.
    [MIGRATE, 'return { read: undefined, error: fresh, message: fresh.message };', 'throw error;']] },
  { name: 'prototype keys are kept as data', audit: 'hostile', edits: [
    [MIGRATE, 'if (owns(UNSAFE_KEYS, key) && !placeKey)', 'if (owns(UNSAFE_KEYS, key) && !placeKey && !key)']] },
];

/** @type {string[]} */ const copies = [];
after(() => copies.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** A copy of src/ with each edit made exactly once. @param {[string, string, string][]} edits */
function planted(edits) {
  const dir = mkdtempSync(join(tmpdir(), 'm5-golden-migration-'));
  copies.push(dir);
  cpSync(join(ROOT, 'src'), join(dir, 'src'), { recursive: true, filter: (f) => !f.endsWith('.test.mjs') });
  writeFileSync(join(dir, 'package.json'), readFileSync(join(ROOT, 'package.json')));
  for (const [file, find, replace] of edits) {
    const path = join(dir, 'src', file), text = readFileSync(path, 'utf8');
    assert.equal(text.split(find).length, 2, `the plant's text is in ${file} once: ${find}`);
    writeFileSync(path, text.replace(find, () => replace));
  }
  return dir;
}

for (const plant of PLANTS) {
  test(`planted fault fails the proof: ${plant.name}`, async () => {
    const src = await editor(planted(/** @type {[string, string, string][]} */ (plant.edits)));
    const result = plant.audit === 'goldens' ? auditGoldens(src, SECTIONS) : auditHostile(src, SECTIONS);
    assert.ok(result.failures.length > 0, 'the planted fault went unnoticed');
  });
}
