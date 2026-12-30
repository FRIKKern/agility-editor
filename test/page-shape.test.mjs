// The documented page shape (docs/PAGE-SHAPE.md): PAGE_QUERY run by a real GROQ evaluator over stored page documents,
// through each Barkpark perspective, and pageShapeFindings on what it returns and on values that break it. The query
// and the key table printed there are held against PAGE_QUERY, since developers copy them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderPageShape } from '../src/canvas/page-render.js';
import { PAGE_KEYS, PAGE_QUERY, pageSection, pageShapeFindings } from '../src/core/page-shape.js';
import { createM1Page } from '../src/model/m1-page.js';
import { perspectiveDocs, QueryError, runQuery } from '../scripts/lib/dev-query.mjs';

const STAMP = '2026-12-01T10:00:00.000Z';
const FIELD = { name: 'heroTitle', title: 'Hero title', type: 'string' };

/** A stored `page` document, as Barkpark keeps it (synthetic). */
function stored(id, sections, extra = {}) {
  return { _id: id, _type: 'page', _rev: `rev-${id}`, _createdAt: STAMP, _updatedAt: STAMP, sections, fields: [],
    ...extra };
}

/** The M1 section with its compact frame derived: no places, so renderers derive them from the wide frame. */
function derivedSection(id = 's1') {
  const section = createM1Page();
  section.id = id;
  delete section.layout.frames.compact.pin;
  delete section.layout.frames.compact.places;
  return section;
}

const page = (docs, id, perspective) => runQuery(docs, PAGE_QUERY, { id }, perspective);

/** The part of docs/PAGE-SHAPE.md under one `## ` heading. */
function chapter(name) {
  const parts = readFileSync(new URL('../docs/PAGE-SHAPE.md', import.meta.url), 'utf8').split(`\n## ${name}\n`);
  assert.equal(parts.length, 2, `docs/PAGE-SHAPE.md has one "${name}"`);
  return parts[1].split('\n## ')[0];
}

/** The query a developer copies from docs/PAGE-SHAPE.md. */
function printedQuery() {
  const printed = [...chapter('The query').matchAll(/^```groq\n(.*?)\n```$/gms)].map((m) => m[1]);
  assert.equal(printed.length, 1, 'the page prints one query');
  return printed[0];
}

/** A stored page whose h1 is filled from the field `hours`, with "Closed" to show when the field has no value. */
function boundPage(extra) {
  const section = createM1Page();
  section.blocks[0].binding = { field: 'hours', fallback: 'Closed' };
  return stored('home', [section], { fields: [{ name: 'hours', title: 'Hours', type: 'string' }], ...extra });
}

/** The page's title and the words of its h1, as a visitor gets them. */
function headline(answer) {
  const { status, title, html } = renderPageShape(answer);
  return { status, title, h1: /<h1 [^>]*>([^<]*)<\/h1>/.exec(html ?? '')?.[1] };
}

test('the query printed in docs/PAGE-SHAPE.md is PAGE_QUERY, word for word', () => {
  assert.equal(printedQuery(), PAGE_QUERY);
});

test('the shape table in docs/PAGE-SHAPE.md has a row for each key of PAGE_QUERY, in its order', () => {
  const keys = [...PAGE_QUERY.matchAll(/"(\w+)": /g)].map((m) => m[1]);
  assert.ok(keys.length > 0, 'the query names its keys');
  assert.deepEqual([...chapter('The shape').matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]), keys);
});

test('the printed query gives a heading the words its field has now, as PAGE_QUERY does', async () => {
  const docs = [boundPage({ values: { hours: 'Open' } })];
  const expected = await page(docs, 'home');
  assert.deepEqual(headline(expected), { status: 200, title: 'Open', h1: 'Open' });
  const copied = await runQuery(docs, printedQuery(), { id: 'home' });
  assert.deepEqual(headline(copied), { status: 200, title: 'Open', h1: 'Open' });
  assert.deepEqual(copied, expected);
});

test('a page with no values, or null, has no values key by either query, and its heading shows the fallback',
  async () => {
    for (const extra of [{}, { values: null }]) for (const query of [printedQuery(), PAGE_QUERY]) {
      const answer = await runQuery([boundPage(extra)], query, { id: 'home' });
      assert.equal(Object.hasOwn(answer, 'values'), false, JSON.stringify(extra));
      assert.deepEqual(headline(answer), { status: 200, title: 'Closed', h1: 'Closed' });
    }
  });

test('values that are not an object are a finding, and nothing of the page is drawn', async () => {
  for (const values of [['Open'], 'Open', 5, false]) {
    const { status, findings } = renderPageShape(await page([boundPage({ values })], 'home'));
    assert.deepEqual([status, findings.map(({ code, path }) => `${code}@${path}`)], [422, ['values@values']]);
  }
});

test('a published page comes back in the documented shape, keys in order, its sections as stored', async () => {
  const section = createM1Page();
  const doc = stored('home', [section], { fields: [FIELD], _draft: false, redirects: [{ from: '/old' }] });
  const result = await page([doc], 'home');
  assert.deepEqual(Object.keys(result), PAGE_KEYS);
  assert.deepEqual(pageShapeFindings(result), []);
  assert.deepEqual(result, {
    id: 'home', draft: false, rev: 'rev-home', updatedAt: STAMP, sections: [section], fields: [FIELD],
    readingOrder: ['h1', 'p1', 'img', 'a1'],
  });
  // The same documents give the same page, byte for byte.
  assert.equal(JSON.stringify(await page([doc], 'home')), JSON.stringify(result));
});

test('drafts: published hides a draft, drafts lays it over its twin, raw reads it by its own id', async () => {
  const live = stored('home', [createM1Page()]);
  const edited = createM1Page();
  edited.blocks[0].heading = 'Welcome back';
  const draft = stored('drafts.home', [edited], { _rev: 'rev-draft' });

  assert.equal(await page([draft], 'home'), null, 'a never-published draft is not a page yet');
  assert.equal(await page([draft], 'home', 'published'), null);
  const published = await page([live, draft], 'home');
  assert.equal(published.draft, false);
  assert.equal(published.sections[0].blocks[0].heading, 'Welcome');

  for (const perspective of ['drafts', 'previewDrafts']) {
    const preview = await page([live, draft], 'home', perspective);
    assert.deepEqual([preview.id, preview.draft, preview.rev], ['home', true, 'rev-draft']);
    assert.equal(preview.sections[0].blocks[0].heading, 'Welcome back');
  }
  const onlyLive = await page([live], 'home', 'drafts');
  assert.deepEqual([onlyLive.id, onlyLive.draft], ['home', false], 'no draft: drafts reads the published page');

  assert.equal((await page([live, draft], 'home', 'raw')).draft, false);
  const raw = await page([live, draft], 'drafts.home', 'raw');
  assert.deepEqual([raw.id, raw.draft], ['drafts.home', true]);
  assert.equal(await page([live, draft], 'drafts.home'), null, 'published never answers a drafts id');

  await assert.rejects(page([live], 'home', 'everything'), (e) => e instanceof QueryError && e.status === 400);
  assert.deepEqual(perspectiveDocs([live, draft], 'drafts').map((d) => [d._id, d._originalId]),
    [['home', 'drafts.home']]);
});

test('empty: no page is null, a page with nothing stored is empty lists, never missing keys', async () => {
  assert.equal(await page([], 'home'), null);
  assert.equal(await page([stored('home', [])], 'away'), null);
  assert.equal(await page([{ ...stored('home', []), _type: 'site' }], 'home'), null, 'only _type page answers');

  const bare = { _id: 'home', _type: 'page', _rev: 'r1' };
  const empty = await page([bare], 'home');
  assert.deepEqual(empty, { id: 'home', draft: false, rev: 'r1', updatedAt: null, sections: [], fields: [],
    readingOrder: [] });
  assert.deepEqual(pageShapeFindings(empty), []);

  const blank = derivedSection();
  blank.blocks = [];
  blank.layout.frames.wide.places = {};
  const noBlocks = await page([stored('home', [blank])], 'home');
  assert.deepEqual([noBlocks.readingOrder, pageShapeFindings(noBlocks)], [[], []]);

  assert.throws(() => pageSection(null), RangeError);
  assert.throws(() => pageSection(empty), /one section, not 0/);
});

test('a derived frame comes back without places, and focal points stay on their own frame', async () => {
  const derived = derivedSection();
  const result = await page([stored('home', [derived])], 'home');
  const { wide, compact } = result.sections[0].layout.frames;
  assert.equal(Object.hasOwn(compact, 'places'), false, 'nothing derived is stored or invented');
  assert.deepEqual(compact, { cols: 8 });
  assert.deepEqual(wide.places.img.focal, [0.5, 0.4]);
  assert.equal(Object.hasOwn(wide.places.h1, 'focal'), false, 'no focal comes back as no key, not null');

  const pinned = await page([stored('home', [createM1Page()])], 'home');
  const frames = pinned.sections[0].layout.frames;
  assert.deepEqual([frames.wide.places.img.focal, frames.compact.places.img.focal], [[0.5, 0.4], [0.5, 0.5]]);
  assert.deepEqual(frames.compact.pin, { by: 'owner', reason: 'Stack the blocks in reading order.' });
});

test('readingOrder is every block in section order, then block order', async () => {
  const first = derivedSection('top');
  const second = derivedSection('bottom');
  second.blocks.reverse();
  const result = await page([stored('home', [first, second])], 'home');
  assert.deepEqual(result.readingOrder, ['h1', 'p1', 'img', 'a1', 'a1', 'img', 'p1', 'h1']);
  assert.deepEqual(pageShapeFindings(result), []);
  assert.throws(() => pageSection(result), /one section, not 2/);
});

test('pageShapeFindings names each way a value breaks the shape', async () => {
  const good = await page([stored('home', [createM1Page()], { fields: [FIELD] })], 'home');
  const codes = (value) => pageShapeFindings(value).map(({ code, path }) => `${code}@${path}`);
  assert.deepEqual(codes(undefined), ['page@']);
  assert.deepEqual(codes([]), ['page@']);
  const { readingOrder, ...noOrder } = good;
  assert.deepEqual(codes(noOrder), ['page-key@readingOrder']);
  assert.deepEqual(codes({ ...good, id: ' ', rev: '', draft: 'yes', updatedAt: 5, fields: [1] }),
    ['id@id', 'draft@draft', 'rev@rev', 'updatedAt@updatedAt', 'fields@fields']);
  assert.deepEqual(codes({ ...good, sections: {} }), ['sections@sections']);
  assert.deepEqual(codes({ ...good, readingOrder: [...readingOrder].reverse() }), ['readingOrder@readingOrder']);
  const twice = { ...good, sections: [good.sections[0], good.sections[0]], readingOrder: [...readingOrder,
    ...readingOrder] };
  assert.deepEqual(codes(twice), ['section-id@sections.1.id']);
  const broken = structuredClone(good);
  broken.sections[0].layout.frames.wide.ref = false;
  assert.deepEqual(codes(broken), ['ref@sections.0.layout.frames']);
  assert.deepEqual(codes({ ...good, sections: [null], readingOrder: [] }), ['section@sections.0']);
  assert.throws(() => pageSection(broken), /breaks its shape at sections\.0\.layout\.frames/);
  assert.deepEqual(pageSection(good), { section: good.sections[0], fields: [FIELD], rev: 'rev-home' });
});

test('a query that does not parse is a 400, one that fails as it runs a 422', async () => {
  await assert.rejects(runQuery([], '*['), (e) => e instanceof QueryError && e.type === 'queryParseError');
  await assert.rejects(runQuery([], ' '), (e) => e instanceof QueryError && e.status === 400);
  // A document that cannot be read stands in for any failure inside the evaluator.
  const unreadable = Object.defineProperty({ _id: 'home' }, '_type', { enumerable: true, get() {
    throw new Error('unreadable');
  } });
  await assert.rejects(page([unreadable], 'home', 'raw'),
    (e) => e instanceof QueryError && e.status === 422 && e.type === 'queryEvaluationError');
});

test('a malformed block list or section is a finding, never a throw', async () => {
  const good = await page([stored('home', [createM1Page()])], 'home');
  const withBlocks = (blocks) => {
    const section = { ...structuredClone(good.sections[0]), blocks };
    return { ...good, sections: [section] };
  };
  const codes = (value) => pageShapeFindings(value).map(({ code, path }) => `${code}@${path}`);
  for (const blocks of [null, 0, '', 'x', true, {}, { length: 1 }, Object.create(null)])
    assert.deepEqual(codes(withBlocks(blocks)), ['blocks@sections.0.blocks'], `blocks ${JSON.stringify(blocks)}`);
  assert.deepEqual(codes(withBlocks([null, 1, 'x', []])), [0, 1, 2, 3].map((i) => `block@sections.0.blocks.${i}`));
  // undefined is no JSON value: the data finding names it, and nothing past it is read.
  assert.deepEqual(codes(withBlocks(undefined)), ['data@sections.0.blocks']);
  assert.deepEqual(codes(withBlocks([null, undefined])), ['data@sections.0.blocks.1']);
  const [h1] = good.sections[0].blocks;
  assert.deepEqual(codes(withBlocks([{ id: 'a' }, { type: 'text' }, { ...h1 }, { ...h1 }, { type: ' ', id: 7 }])), [
    'block-type@sections.0.blocks.0.type', 'block-id@sections.0.blocks.1.id', 'block-id@sections.0.blocks.3.id',
    'block-type@sections.0.blocks.4.type', 'block-id@sections.0.blocks.4.id']);
  assert.deepEqual(codes({ ...good, sections: [null, 1, 'x', []] }),
    [0, 1, 2, 3].map((i) => `section@sections.${i}`));

  // Readable blocks, broken layout: the layout's own findings, under the section's path.
  const noFrames = structuredClone(good);
  delete noFrames.sections[0].layout.frames;
  assert.deepEqual(codes(noFrames), ['frames@sections.0.layout.frames']);
  const noLayout = structuredClone(good);
  delete noLayout.sections[0].layout;
  assert.deepEqual(codes(noLayout), ['layout@sections.0.layout']);

  // Any value at any depth of a section: a list of findings back, every time.
  const odd = [undefined, null, 0, 1, '', 'x', true, [], {}, [null], [1], [{}], [{ id: 5 }], { length: 1 }];
  const paths = [['blocks'], ['blocks', 0], ['blocks', 0, 'id'], ['blocks', 0, 'type'], ['id'], ['layout'],
    ['layout', 'grid'], ['layout', 'frames'], ['layout', 'frames', 'wide'], ['layout', 'frames', 'wide', 'places'],
    ['layout', 'frames', 'wide', 'places', 'img'], ['layout', 'frames', 'wide', 'places', 'img', 'focal'],
    ['layout', 'frames', 'compact', 'pin'], ['layout', 'relations'], ['layout', 'relations', 0]];
  for (const path of paths) for (const value of odd) {
    const broken = structuredClone(good);
    let at = broken.sections[0];
    for (const key of path.slice(0, -1)) at = at[key];
    at[path.at(-1)] = value;
    for (const shape of [broken, { ...broken, sections: value }, { ...broken, readingOrder: value }]) {
      const found = pageShapeFindings(shape);
      assert.ok(Array.isArray(found), `${path.join('.')} = ${JSON.stringify(value)}`);
    }
  }
});

test('updatedAt is an ISO 8601 timestamp with a zone, or null', async () => {
  const good = await page([stored('home', [createM1Page()])], 'home');
  const said = (updatedAt) => pageShapeFindings({ ...good, updatedAt }).map(({ code }) => code);
  for (const ok of [null, STAMP, '2026-12-01T10:00:00Z', '2026-12-01T11:00:00+01:00',
    '2024-02-29T23:59:59.123456789-05:30'])
    assert.deepEqual(said(ok), [], ok);
  for (const bad of ['not-a-date', '', '2026-12-01', '2026-12-01T10:00:00', '2026-12-01 10:00:00Z',
    ' 2026-12-01T10:00:00Z',
    '2026-02-30T10:00:00Z', '2026-13-01T10:00:00Z', '2025-02-29T10:00:00Z', '2026-12-01T24:00:00Z',
    '2026-12-01T10:60:00Z', '2026-12-01T10:00:60Z', '2026-12-01T10:00:00+24:00', '2026-12-01T10:00:00.Z',
    1764583200000, true, {}])
    assert.deepEqual(said(bad), ['updatedAt'], JSON.stringify(bad));
});

test('fields are distinct { name, title, type } fields, as the draft saves them', async () => {
  const good = await page([stored('home', [createM1Page()])], 'home');
  const said = (fields) => pageShapeFindings({ ...good, fields }).map(({ code, path }) => `${code}@${path}`);
  assert.deepEqual(said([]), []);
  assert.deepEqual(said([FIELD, { name: 'hero.image', title: 'Hero image', type: 'image' }]), []);
  const field = (over) => ({ ...FIELD, ...over });
  const without = (key) => Object.fromEntries(Object.entries(FIELD).filter(([k]) => k !== key));
  for (const bad of [{}, null, 'heroTitle', [{}], [1], [null], [FIELD, FIELD], [without('type')],
    [field({ type: 'colour' })], [field({ title: ' ' })], [without('title')], [without('name')], [field({ name: '' })],
    [field({ name: '__proto__' })], [field({ name: 'hero title' })], [field({ name: 5 })],
    Array.from({ length: 501 }, (_, i) => field({ name: `f${i}` }))])
    assert.deepEqual(said(bad), ['fields@fields'], JSON.stringify(bad)?.slice(0, 80));
});

test('holes, getters, traps and values JSON cannot hold are findings, never passes or throws', async () => {
  const good = await page([stored('home', [createM1Page()], { fields: [FIELD] })], 'home');
  const codes = (value) => {
    const found = pageShapeFindings(value);
    assert.ok(found.length > 0, 'a finding, not a pass');
    return found.map(({ code, path }) => `${code}@${path}`);
  };
  // A list with holes: an empty page with one hole in sections is not an empty page.
  assert.deepEqual(codes({ ...good, sections: Array(1), readingOrder: [] }), ['data@sections']);
  assert.deepEqual(codes({ ...good, sections: [, good.sections[0]] }), ['data@sections']);
  const holed = structuredClone(good);
  holed.sections[0].blocks.length += 1;
  assert.deepEqual(codes(holed), ['data@sections.0.blocks']);
  assert.deepEqual(codes({ ...good, fields: [FIELD, , FIELD] }), ['data@fields']);
  assert.deepEqual(codes({ ...good, readingOrder: Array(4) }), ['data@readingOrder']);
  const lastHole = structuredClone(good);
  lastHole.sections[0].layout.relations = Array(2);
  assert.deepEqual(codes(lastHole), ['data@sections.0.layout.relations']);

  // Ordinary JSON whose values cannot become words: still findings with words.
  const rel = JSON.parse(JSON.stringify(good));
  rel.sections[0].layout.relations = JSON.parse('[{ "rel": { "toString": null } }, { "rel": "lead", '
    + '"block": { "toString": null } }, { "rel": "align", "edge": "top", "blocks": ["h1", { "valueOf": null }] }]');
  const relFound = pageShapeFindings(rel);
  assert.deepEqual(relFound.map(({ code, path }) => `${code}@${path}`), ['rel@sections.0.layout.relations.0.rel',
    'lead@sections.0.layout.relations.1', 'relation-block@sections.0.layout.relations.2.blocks.1']);
  assert.match(relFound[0].message, /^\{"toString":null\} is not in the v1 vocabulary/);
  assert.match(relFound[2].message, /^\{"valueOf":null\} is not a child/);

  // A getter anywhere is never called, and is a finding where it sits.
  let called = 0;
  const getter = (target, key) => Object.defineProperty(target, key, { enumerable: true, get() {
    called++;
    throw new Error('hostile');
  } });
  assert.deepEqual(codes(getter({ ...good }, 'rev')), ['data@']);
  const deep = structuredClone(good);
  getter(deep.sections[0].blocks[0], 'id');
  assert.deepEqual(codes(deep), ['data@sections.0.blocks.0']);
  getter(deep, 'sections');
  assert.equal(called, 0, 'no getter of the caller ran');

  // Traps, class instances, cycles and numbers JSON cannot hold.
  const trap = new Proxy({ ...good }, { ownKeys() { throw new Error('trap'); } });
  assert.deepEqual(codes(trap), ['data@']);
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.deepEqual(codes(proxy), ['data@']);
  assert.deepEqual(codes({ ...good, sections: [new (class Section {})()] }), ['data@sections.0']);
  assert.deepEqual(codes(new Date()), ['data@']);
  const cycle = structuredClone(good);
  cycle.sections[0].self = cycle.sections[0];
  assert.deepEqual(codes(cycle), ['data@sections.0.self']);
  assert.deepEqual(codes({ ...good, sections: [{ ...good.sections[0], extra: NaN }] }), ['data@sections.0.extra']);
  assert.deepEqual(codes({ ...good, [Symbol('key')]: 1 }), ['data@']);
  assert.deepEqual(codes(undefined), ['page@']);

  // A page that breaks its shape this way is never rendered.
  assert.throws(() => pageSection({ ...good, sections: Array(1), readingOrder: [] }), /breaks its shape at sections/);
  assert.deepEqual(pageShapeFindings(good), []);
});
