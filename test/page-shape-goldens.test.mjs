// Every page in goldens/place/ and goldens/layout-verbs/ (each `before`, and each `after` an op makes), stored as a
// Barkpark `page` document, read through PAGE_QUERY by a real GROQ evaluator, held to the page shape and drawn.
// Barkpark's own goldens (place 01, layout-verbs 01 to 04) store sections in its spelling: bare grid tokens ("md")
// and no relation list when it is empty. The page shape reads them as seam 1 v1 (model/migrate-section.js); a
// section v1 cannot read is still refused with its findings. Pure Node: no browser starts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { PAGE_QUERY, pageSection, pageShapeFindings, readPageShape } from '../src/core/page-shape.js';
import { loadPage, renderPageShape } from '../src/canvas/page-render.js';
import { validateSection } from '../src/model/place.js';
import { runQuery } from '../scripts/lib/dev-query.mjs';

const STAMP = '2026-12-01T10:00:00.000Z';
const FOLDERS = ['place', 'layout-verbs'];

/** Every golden page: one per `before`, one per `after`, named `<folder>/<file> <side>`. */
const PAGES = FOLDERS.flatMap((folder) => {
  const dir = new URL(`../goldens/${folder}/`, import.meta.url);
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().flatMap((file) => {
    const golden = JSON.parse(readFileSync(new URL(file, dir), 'utf8'));
    return ['before', 'after'].filter((side) => golden[side]).map((side) => ({
      name: `${folder}/${file.replace(/\.json$/, '')} ${side}`, barkpark: file.includes('-barkpark-'),
      sections: golden[side].blocks.filter((/** @type {any} */ b) => b.type === 'section'),
    }));
  });
});
const BARKPARK = PAGES.filter((p) => p.barkpark);

/** A stored `page` document, as Barkpark keeps it (synthetic). @param {string} id @param {unknown[]} sections */
const stored = (id, sections) => ({ _id: id, _type: 'page', _rev: `rev-${id}`, _createdAt: STAMP, _updatedAt: STAMP,
  sections, fields: [] });
/** PAGE_QUERY's answer for one stored page. @param {string} id @param {unknown[]} sections */
const queried = (id, sections) => runQuery([stored(id, sections)], PAGE_QUERY, { id });
const ids = (/** @type {any[]} */ sections) => sections.flatMap((s) => s.blocks.map((/** @type {any} */ b) => b.id));
const codes = (/** @type {{ code: string, path: string }[]} */ findings) => findings.map((f) => `${f.code} ${f.path}`);

/** Barkpark's section in this repo's spelling, by hand: what the migration has to give. @param {any} section */
function spelled(section) {
  const out = structuredClone(section);
  const word = { sm: 's', md: 'm', lg: 'l', none: 'none' };
  out.layout.grid = { row: `token:row.${word[section.layout.grid.row]}`,
    gap: `token:gap.${word[section.layout.grid.gap]}` };
  out.layout.relations ??= [];
  return out;
}

test('39 golden pages: 22 before and 17 after, 10 of them Barkpark\'s; an empty folder fails', () => {
  for (const folder of FOLDERS) assert.ok(PAGES.some((p) => p.name.startsWith(`${folder}/`)), `${folder} is empty`);
  assert.equal(PAGES.length, 39);
  assert.equal(PAGES.filter((p) => p.name.endsWith(' before')).length, 22);
  assert.equal(PAGES.filter((p) => p.name.endsWith(' after')).length, 17);
  assert.deepEqual(BARKPARK.map((p) => p.name), [
    'place/01-barkpark-place before', 'place/01-barkpark-place after',
    'layout-verbs/01-barkpark-relate before', 'layout-verbs/01-barkpark-relate after',
    'layout-verbs/02-barkpark-unrelate before', 'layout-verbs/02-barkpark-unrelate after',
    'layout-verbs/03-barkpark-pin-frame before', 'layout-verbs/03-barkpark-pin-frame after',
    'layout-verbs/04-barkpark-turn-into before', 'layout-verbs/04-barkpark-turn-into after']);
  for (const page of PAGES) assert.ok(page.sections.length > 0, `${page.name} holds a section`);
});

test('Barkpark\'s stored sections are in its own spelling, which seam 1\'s validator alone refuses', () => {
  for (const { name, sections } of BARKPARK) {
    for (const section of sections) {
      assert.ok(['row', 'gap'].every((k) => !section.layout.grid[k].startsWith('token:')), `${name}: bare tokens`);
      assert.ok(codes(validateSection(section)).includes('grid-token layout.grid.row'), name);
    }
  }
  assert.ok(BARKPARK.some(({ sections }) => sections.some((s) => !Object.hasOwn(s.layout, 'relations'))),
    'some Barkpark section leaves its empty relation list out');
});

for (const [i, { name, sections, barkpark }] of PAGES.entries()) {
  test(`${name}: PAGE_QUERY -> pageShapeFindings [] -> renderPageShape 200`, async () => {
    const id = `golden-${i}`;
    const frozen = JSON.stringify(sections);
    const page = await queried(id, sections);
    assert.deepEqual(page.sections, sections, 'PAGE_QUERY gives the sections as stored');
    assert.deepEqual(pageShapeFindings(page), []);
    const { page: read } = readPageShape(page);
    assert.ok(read);
    for (const section of read.sections) assert.deepEqual(validateSection(section), [], 'read as seam 1 v1');
    assert.deepEqual(read.readingOrder, ids(sections));
    if (barkpark) assert.deepEqual(read.sections, sections.map(spelled));
    else assert.deepEqual(read.sections, sections, 'a section already in seam 1 is read unchanged');
    assert.deepEqual(readPageShape(read).page, read, 'reading the read page again changes nothing');

    const drawn = renderPageShape(page);
    assert.equal(drawn.status, 200, JSON.stringify(drawn.findings));
    if (drawn.status !== 200) return;
    assert.deepEqual(drawn.findings, []);
    assert.equal(drawn.id, id);
    assert.deepEqual(drawn.readingOrder, ids(sections));
    for (const section of sections) assert.match(drawn.html, new RegExp(`data-section="${section.id}"`));
    for (const block of ids(sections)) assert.ok(drawn.html.includes(`data-block="${block}"`), `${block} is drawn`);
    // The stored spelling draws exactly what this repo's spelling of the same section draws.
    if (barkpark) assert.deepEqual(renderPageShape(await queried(id, sections.map(spelled))), drawn);
    assert.equal(pageSection(page).section.id, sections[0].id);
    assert.equal(JSON.stringify(sections), frozen, 'nothing stored is changed');
  });
}

test('fetch: loadPage asks Barkpark with PAGE_QUERY and draws a Barkpark-stored page with 200', async () => {
  const docs = BARKPARK.map(({ sections }, i) => stored(`bp-${i}`, sections));
  const config = { apiUrl: 'https://barkpark.example', dataset: 'site', apiVersion: '2025-02-19',
    perspective: 'published' };
  const fetch = async (/** @type {string} */ url) => {
    const search = new URL(url).searchParams;
    assert.equal(search.get('query'), PAGE_QUERY);
    const result = await runQuery(docs, PAGE_QUERY, { id: JSON.parse(String(search.get('$id'))) });
    return { ok: true, status: 200, json: async () => ({ result }) };
  };
  for (const [i, { name }] of BARKPARK.entries()) {
    const drawn = await loadPage(config, `bp-${i}`, { fetch });
    assert.equal(drawn.status, 200, `${name}: ${JSON.stringify(drawn.findings)}`);
  }
});

/** Barkpark's place golden as PAGE_QUERY answers it, with one change made to its stored section first.
 * @param {(section: any) => void} change */
async function broken(change) {
  const [section] = structuredClone(PAGES[0].sections);
  change(section);
  return queried('broken', [section]);
}

/** A broken page is refused with these findings by the shape, the renderer, the fetch and the reader alike.
 * @param {(section: any) => void} change @param {string[]} expected */
async function refused(change, expected) {
  const page = await broken(change);
  assert.deepEqual(codes(pageShapeFindings(page)), expected);
  assert.deepEqual(readPageShape(page).page, null);
  const drawn = renderPageShape(page);
  assert.equal(drawn.status, 422);
  assert.deepEqual(codes(drawn.findings), expected);
  assert.throws(() => pageSection(page), TypeError);
  const fetch = async () => ({ ok: true, status: 200, json: async () => ({ result: page }) });
  const loaded = await loadPage({ apiUrl: 'https://barkpark.example', dataset: 'site', apiVersion: '2025-02-19',
    perspective: 'published' }, 'broken', { fetch });
  assert.equal(loaded.status, 422);
  assert.deepEqual(codes(loaded.findings), expected);
}

test('a grid token v1 does not draw is refused, bare or spelled, never read as the default', async () => {
  assert.equal(PAGES[0].name, 'place/01-barkpark-place before');
  const row = ['grid-token sections.0.layout.grid.row'], gap = ['grid-token sections.0.layout.grid.gap'];
  await refused((s) => { s.layout.grid.row = 'xl'; }, row);
  await refused((s) => { s.layout.grid.row = 'none'; }, row);
  await refused((s) => { s.layout.grid.row = 'token:row.xl'; }, row);
  await refused((s) => { s.layout.grid.row = 'token:gap.m'; }, row);
  await refused((s) => { s.layout.grid.gap = 'token:row.s'; }, gap);
  await refused((s) => { s.layout.grid.gap = 'huge'; }, gap);
  await refused((s) => { s.layout.grid.gap = 12; }, gap);
});

test('malformed blocks are refused at their path', async () => {
  await refused((s) => { s.blocks = { a: 1 }; }, ['blocks sections.0.blocks']);
  await refused((s) => { s.blocks[0] = 'kiln'; }, ['block sections.0.blocks.0']);
  await refused((s) => { delete s.blocks[1].id; }, ['block-id sections.0.blocks.1.id']);
  await refused((s) => { s.blocks[1].id = s.blocks[0].id; }, ['block-id sections.0.blocks.1.id']);
  await refused((s) => { s.blocks[0].type = ' '; }, ['block-type sections.0.blocks.0.type']);
});

test('a prototype key anywhere in a stored section is refused, never merged', async () => {
  const poisoned = (/** @type {any} */ s) => {
    s.layout = JSON.parse(`{"__proto__":{"polluted":true},${JSON.stringify(s.layout).slice(1)}`);
  };
  await refused(poisoned, ['unsafe-key sections.0.layout.__proto__']);
  await refused((s) => { s.blocks[0].constructor = 'x'; }, ['unsafe-key sections.0.blocks.0.constructor']);
  assert.equal(/** @type {any} */ ({}).polluted, undefined);
});

test('a section newer than v1, or a relation list that is there but no list, is refused', async () => {
  // Only a place section is read in Barkpark's spelling, so a newer mode leaves its bare tokens unread too.
  await refused((s) => { s.layout.mode = 'place-v2'; }, ['mode sections.0.layout.mode',
    'grid-token sections.0.layout.grid.row', 'grid-token sections.0.layout.grid.gap',
    'relations sections.0.layout.relations']);
  await refused((s) => { s.layout.relations = [{ rel: 'orbit', from: s.blocks[0].id, to: s.blocks[1].id }]; },
    ['rel sections.0.layout.relations.0.rel']);
  await refused((s) => { s.layout.relations = null; }, ['relations sections.0.layout.relations']);
});

test('a value that is no JSON data is one finding, and nothing throws at the caller', async () => {
  const page = await queried('odd', PAGES[0].sections);
  Object.defineProperty(page.sections[0].layout.grid, 'row', { enumerable: true, get() { throw new Error('ran'); } });
  assert.deepEqual(codes(pageShapeFindings(page)), ['data sections.0.layout.grid']);
  assert.equal(renderPageShape(page).status, 422);
  const trap = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  assert.deepEqual(codes(pageShapeFindings(trap)), ['data ']);
  assert.equal(renderPageShape(trap).status, 422);
  assert.equal(renderPageShape(null).status, 404);
});

test('a trap that throws a revoked proxy is a refusal too, never a throw', async () => {
  const revoked = () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  };
  const hostile = new Proxy({}, { ownKeys() { throw revoked(); }, getPrototypeOf() { throw revoked(); } });
  const page = await queried('hostile', PAGES[0].sections);
  page.sections[0].layout = new Proxy(page.sections[0].layout, { ownKeys() { throw revoked(); } });
  for (const value of [hostile, page]) {
    assert.deepEqual(readPageShape(value).page, null);
    assert.equal(pageShapeFindings(value).length, 1);
    assert.equal(pageShapeFindings(value)[0].code, 'data');
    assert.equal(renderPageShape(value).status, 422);
    assert.throws(() => pageSection(value), TypeError);
  }
});
