// M5.3's grader: every stored version of every golden section, loaded the way <bp-agility> loads it (controller.js
// setSection, which reads through model/migrate-section.js). The judge builds each stored version and the seam-1
// section it must read as on its own, from docs/SEAMS.md, and never asks the editor what the answer is.
// An audit returns failures as text, so the same audit can be run on a copy of src/ with a planted fault.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// Barkpark's spelling of each v1 grid token (docs/SEAMS.md, seam 1). A stored section may use either spelling.
const TOKEN = { row: { sm: 'token:row.s', md: 'token:row.m', lg: 'token:row.l' },
  gap: { none: 'token:gap.none', sm: 'token:gap.s', md: 'token:gap.m', lg: 'token:gap.l' } };
const BARE = Object.fromEntries(Object.values(TOKEN).flatMap((map) => Object.entries(map).map(([b, t]) => [t, b])));

/** Every .json file under goldens/, at any depth, sorted. @param {string} root */
export function goldenFiles(root) {
  const dir = join(root, 'goldens');
  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.json')).sort()
    .map((f) => relative(root, join(dir, f)));
}

/** @param {any} block */
const isPlaced = (block) => block?.type === 'section' && block.layout?.mode === 'place';

/** Every placed section in every page (before, after) of every golden. @param {string} root */
export function goldenSections(root) {
  return goldenFiles(root).flatMap((file) => {
    const golden = JSON.parse(readFileSync(join(root, file), 'utf8'));
    return ['before', 'after'].filter((page) => golden[page]).flatMap((page) => golden[page].blocks
      .map((section, index) => ({ at: `${file} ${page}.blocks.${index}`, file, section }))
      .filter(({ section }) => isPlaced(section)));
  });
}

/** The same data with every object's keys in reverse order: a section the editor saved, not Barkpark.
 * @param {any} value @returns {any} */
const reversed = (value) => Array.isArray(value) ? value.map(reversed) : value !== null && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reversed(v)])) : value;

/** @param {any} section @param {(token: string) => string} spell */
function respell(section, spell) {
  const out = structuredClone(section);
  for (const key of ['row', 'gap']) out.layout.grid[key] = spell(out.layout.grid[key]);
  return out;
}

/** The seam-1 section a stored one must read as, in the stored key order: bare names spelled as tokens in place,
 * and a left-out relation list added last. @param {any} stored */
export function expectedSeam1(stored) {
  const out = structuredClone(stored);
  for (const key of ['row', 'gap']) out.layout.grid[key] = TOKEN[key][stored.layout.grid[key]] ?? out.layout.grid[key];
  if (!Object.hasOwn(out.layout, 'relations')) out.layout.relations = [];
  return out;
}

/** Every stored version of one golden section: as the golden stores it, Barkpark's spelling with the empty relation
 * list left out and kept, the editor's seam-1 spelling, and each of those in reverse key order. @param {any} section */
export function storedVersions(section) {
  const seam1 = expectedSeam1(section);
  const barkpark = respell(seam1, (t) => BARE[t] ?? t);
  const bare = structuredClone(barkpark);
  if (Array.isArray(bare.layout.relations) && !bare.layout.relations.length) delete bare.layout.relations;
  const base = [['as stored', section], ['portabledoc-1', bare], ['portabledoc-1, relations listed', barkpark],
    ['seam-1', seam1]];
  const all = [...base, ...base.map(([name, s]) => [`${name}, keys reversed`, reversed(s)])];
  const seen = new Set();
  return all.filter(([, s]) => !seen.has(JSON.stringify(s)) && seen.add(JSON.stringify(s)))
    .map(([name, stored]) => ({ name, stored, expected: expectedSeam1(stored) }));
}

/** @param {any} value */
function deepFreeze(value) {
  if (value !== null && typeof value === 'object') Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
}

/** JSON text with every object's keys sorted, so two key orders of the same data read the same. @param {any} v */
const canon = (v) => JSON.stringify(v, (_, x) => x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x);

/** What a reader may never lose: every block in reading order, every frame with its places and pin, and every
 * relation, whatever the key order. @param {any} section */
const holdings = (section) => canon({ id: section.id, blocks: section.blocks, frames: section.layout.frames,
  relations: section.layout.relations ?? [] });

/** A controller with a host that records what it is told. @param {any} src */
export function harness(src) {
  /** @type {{ name: string, detail: any }[]} */ const events = [];
  let renders = 0;
  const ctrl = src.createController({
    getFrame: () => 'wide', isReadOnly: () => false, onRender: () => { renders++; }, onSyncChrome: () => {},
    onSyncSelection: () => {}, onFocusSelected: () => {}, onEmit: (name, detail) => events.push({ name, detail }),
  });
  return { ctrl, events, renders: () => renders };
}

/**
 * Load every stored version of every section through setSection and check what the editor holds after.
 * @param {any} src the editor's modules: createController, migrateSection, validateSection
 * @param {{ at: string, section: any }[]} sections
 */
export function auditGoldens(src, sections) {
  /** @type {string[]} */ const failures = [];
  let versions = 0;
  for (const { at, section } of sections) {
    const original = expectedSeam1(section);
    for (const { name, stored, expected } of storedVersions(section)) {
      versions++;
      const fail = (/** @type {string} */ why) => failures.push(`${at} (${name}): ${why}`);
      try {
        const text = JSON.stringify(stored);
        const input = deepFreeze(structuredClone(stored));
        const { ctrl, events } = harness(src);
        ctrl.setSection(input);
        const errors = events.filter((e) => e.name === 'error');
        if (errors.length) { fail(`refused: ${errors[0].detail?.message}`); continue; }
        const held = ctrl.section;
        if (JSON.stringify(input) !== text) fail('the stored section was changed');
        if (src.validateSection(held).length) fail(`not seam 1: ${src.validateSection(held)[0].message}`);
        for (const key of ['row', 'gap']) if (!(held.layout.grid[key] in BARE)) fail(`${key} is not a v1 token`);
        if (!Array.isArray(held.layout.relations)) fail('relations is not a list');
        if (holdings(held) !== holdings(original)) fail('lost or changed a block, place, pin or relation');
        if (JSON.stringify(held) !== JSON.stringify(expected)) fail('not the stored section in its own key order');
        const again = src.migrateSection(held);
        if (again.steps.length || JSON.stringify(again.section) !== JSON.stringify(held)) fail('not idempotent');
        ctrl.setSection(held);
        if (JSON.stringify(ctrl.section) !== JSON.stringify(held)) fail('a reload changed it');
      } catch (error) {
        fail(`threw ${error?.name}: ${error?.message}`);
      }
    }
  }
  return { versions, failures };
}
