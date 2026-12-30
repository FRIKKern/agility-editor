// The ten `place` goldens in goldens/place/, each held to both seams: seam 1's validator (src/model/place.js) and
// seam 2's place verb (src/ops/place.js). 01 is Barkpark's own golden (#36662, api/priv/portable_doc/goldens/ops/
// place.json, synced to PortableDoc as goldens/ops/place.json), byte for byte; 02 to 10 are Agility's, in its wire
// shape: { before, op, after } pages, or { before, op, refused } for an op seam 2 must refuse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyOp, OpRefused } from '../src/ops/place.js';
import { readingOrder, validateSection } from '../src/model/place.js';
import { resolveCompactPlaces } from '../src/geometry/compact-policy.js';

const DIR = fileURLToPath(new URL('../goldens/place/', import.meta.url));
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();
/** @type {Record<string, any>} */
const GOLDENS = Object.fromEntries(FILES.map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(join(DIR, f),
  'utf8'))]));
const BARKPARK = '01-barkpark-place';
// Barkpark's place op, as #36662 sends it (seam 2 plus `derived`); `focal` is seam 1's per-frame field.
const BARKPARK_KEYS = ['area', 'derived', 'frame', 'id', 'ifRev', 'op', 'section', 'z'];
const WIRE = new Set([...BARKPARK_KEYS, 'focal']);

/** The section a golden's op names, in one of its pages. @param {any} page @param {any} op */
const sectionIn = (page, op) => {
  const found = page.blocks.filter((b) => b.type === 'section' && b.id === op.section);
  assert.equal(found.length, 1, `the page holds section ${op.section} once`);
  return found[0];
};
/** The page with its sections taken out, to show nothing outside the section moves. @param {any} page */
const rest = (page) => ({ ...page, blocks: page.blocks.filter((b) => b.type !== 'section') });
const codes = (section) => validateSection(section).map((f) => `${f.code} ${f.path}`);

// Barkpark's section names grid tokens bare ("md") and leaves out an empty relation list, where seam 1 here wants
// "token:row.md" and `relations: []`. Those three findings are on its `before` already; place adds none.
const BARKPARK_GAPS = ['grid-token layout.grid.row', 'grid-token layout.grid.gap', 'relations layout.relations'];
/** Barkpark's section in this repo's spelling of the same tokens. @param {any} s */
const spelled = (s) => {
  const out = structuredClone(s);
  out.layout.grid = { row: `token:row.${s.layout.grid.row}`, gap: `token:gap.${s.layout.grid.gap}` };
  out.layout.relations ??= [];
  return out;
};

test('there are exactly ten place goldens, and an empty folder fails', () => {
  assert.ok(FILES.length > 0, 'goldens/place/ holds no goldens');
  assert.equal(FILES.length, 10);
  assert.equal(Object.values(GOLDENS).filter((g) => g.refused).length, 1, 'one golden is refused');
});

test('every op is in Barkpark\'s place wire shape (#36662)', () => {
  assert.deepEqual(Object.keys(GOLDENS[BARKPARK].op).sort(), BARKPARK_KEYS);
  for (const [name, g] of Object.entries(GOLDENS)) {
    const { op } = g;
    assert.equal(op.op, 'place', name);
    for (const k of ['section', 'frame', 'id', 'ifRev']) assert.equal(typeof op[k], 'string', `${name}: ${k}`);
    assert.ok(Array.isArray(op.area) && op.area.length === 4 && op.area.every(Number.isInteger), `${name}: area`);
    for (const k of Object.keys(op)) assert.ok(WIRE.has(k), `${name}: ${k} is not a place field`);
    if ('z' in op) assert.ok(op.z === null || Number.isInteger(op.z), `${name}: z`);
    assert.ok(g.after ? !g.refused : g.refused, `${name}: has after or refused, not both`);
  }
});

test('on every golden seam 1 holds, place makes after exactly, and its inverse makes before', () => {
  for (const [name, g] of Object.entries(GOLDENS)) {
    if (g.refused) continue;
    const before = sectionIn(g.before, g.op), after = sectionIn(g.after, g.op);
    if (name === BARKPARK) {
      assert.deepEqual(codes(before), BARKPARK_GAPS);
      assert.deepEqual(codes(after), BARKPARK_GAPS);
      assert.deepEqual(validateSection(spelled(before)), []);
      assert.deepEqual(validateSection(spelled(after)), []);
      assert.deepEqual(applyOp(spelled(before), g.op).section, spelled(after));
    } else {
      assert.deepEqual(validateSection(before), []);
      assert.deepEqual(validateSection(after), []);
    }
    const frozen = JSON.stringify(before);
    const { section, inverse } = applyOp(before, g.op);
    assert.equal(JSON.stringify(before), frozen, 'the input is not changed');
    assert.deepEqual(section, after, name);
    assert.deepEqual(rest(g.after), rest(g.before), 'nothing outside the section changes');
    assert.deepEqual(readingOrder(section), readingOrder(before), 'block order is reading order (seam 1 rule 8)');
    if (g.inverse) assert.deepEqual(inverse, g.inverse);
    assert.deepEqual(applyOp(section, inverse).section, before, name);
  }
});

test('10: an id that is not a child, past the last column line, is refused with seam 1\'s findings', () => {
  const g = GOLDENS['10-refused-invalid'];
  const before = sectionIn(g.before, g.op), frozen = JSON.stringify(before);
  assert.deepEqual(validateSection(before), []);
  assert.throws(() => applyOp(before, g.op), (/** @type {any} */ e) => {
    assert.ok(e instanceof OpRefused);
    assert.equal(e.code, g.refused.code);
    assert.deepEqual(e.findings, g.refused.findings);
    return true;
  });
  assert.deepEqual(g.refused.findings.map((f) => f.code), ['place-orphan', 'area-width']);
  assert.equal(JSON.stringify(before), frozen, 'a refused op changes nothing');
});

/** The frame `frame` of a golden's section, before and after. @param {string} name @param {string} frame */
const frames = (name, frame) => {
  const g = GOLDENS[name];
  return [sectionIn(g.before, g.op).layout.frames[frame], sectionIn(g.after, g.op).layout.frames[frame]];
};

test('01: Barkpark\'s place pins the derived compact frame, writing the derived boxes first (seam 2 rule 1)', () => {
  const { op } = GOLDENS[BARKPARK];
  const [was, now] = frames(BARKPARK, 'compact');
  assert.equal(was.places, undefined);
  assert.deepEqual(now.places, { ...op.derived, [op.id]: { area: op.area, z: 1 } });
  assert.deepEqual(Object.keys(now.places).sort(), ['kiln-copy', 'kiln-heading']);
  assert.deepEqual(frames(BARKPARK, 'wide')[0], frames(BARKPARK, 'wide')[1]);
});

test('02 and 03: z and focal left out are kept; null takes them out', () => {
  const [, kept] = frames('02-pinned-reposition', 'wide');
  assert.deepEqual(kept.places['tide-image'], { area: [2, 6, 6, 13], focal: [0.6, 0.4], z: 0 });
  const [, cleared] = frames('03-clear-z-focal', 'wide');
  assert.deepEqual(cleared.places['orchard-image'], { area: [2, 1, 6, 13] });
});

test('04: focal is per frame (seam 1 rule 5)', () => {
  const [, compact] = frames('04-focal-per-frame', 'compact');
  assert.deepEqual(compact.places['light-image'].focal, [0.4, 0.3]);
  const [wasWide, wide] = frames('04-focal-per-frame', 'wide');
  assert.deepEqual(wide, wasWide);
  assert.deepEqual(wide.places['light-image'].focal, [0.7, 0.2]);
});

test('05: boxes overlap by explicit z, and blocks keep their order', () => {
  const g = GOLDENS['05-overlap-z'];
  const [, wide] = frames('05-overlap-z', 'wide');
  const [r0, c0, r1, c1] = wide.places['harbour-heading'].area, [s0, d0, s1, d1] = wide.places['harbour-image'].area;
  assert.ok(r0 < s1 && s0 < r1 && c0 < d1 && d0 < c1, 'the heading overlaps the image');
  assert.ok(wide.places['harbour-heading'].z > wide.places['harbour-image'].z);
  assert.deepEqual(readingOrder(sectionIn(g.after, g.op)), ['harbour-image', 'harbour-heading', 'harbour-copy']);
});

test('06: a child with no place in a pinned frame stays unplaced and stacks after the placed ones', () => {
  const g = GOLDENS['06-unplaced-child'];
  const after = sectionIn(g.after, g.op);
  assert.equal(after.layout.frames.compact.places['bakery-note'], undefined);
  const { pinned, places } = resolveCompactPlaces(after);
  assert.equal(pinned, true);
  assert.deepEqual(places['bakery-note'], { area: [4, 1, 5, 5] });
});

test('07: a place in one pinned frame keeps its pin and leaves the reference frame alone', () => {
  const [wasCompact, compact] = frames('07-multi-frame-pin', 'compact');
  assert.deepEqual(compact.pin, wasCompact.pin);
  assert.deepEqual(compact.pin, { by: 'owner', reason: 'copy first on phones' });
  assert.equal(compact.places['shop-heading'].z, 1);
  const [wasWide, wide] = frames('07-multi-frame-pin', 'wide');
  assert.equal(wide.ref, true);
  assert.deepEqual(wide, wasWide);
});

test('08: relations (lead and align) are kept across a place', () => {
  const g = GOLDENS['08-relations-kept'];
  const { relations } = sectionIn(g.after, g.op).layout;
  assert.deepEqual(relations, sectionIn(g.before, g.op).layout.relations);
  assert.deepEqual(relations.map((r) => r.rel), ['lead', 'align']);
});

test('09: placing a block that had no place undoes to area: null', () => {
  assert.deepEqual(GOLDENS['09-inverse-round-trip'].inverse,
    { area: null, frame: 'wide', id: 'library-hours', op: 'place', section: 'library' });
});
