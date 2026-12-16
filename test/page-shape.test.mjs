// The documented page shape (docs/PAGE-SHAPE.md): PAGE_QUERY run by a real GROQ evaluator over stored page documents,
// through each Barkpark perspective, and pageShapeFindings on what it returns and on values that break it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGE_KEYS, PAGE_QUERY, pageSection, pageShapeFindings } from '../src/core/page-shape.js';
import { createM1Page } from '../src/model/m1-page.js';
import { perspectiveDocs, QueryError, runQuery } from '../scripts/lib/dev-query.mjs';

const STAMP = '2026-12-01T10:00:00.000Z';
const FIELD = { name: 'heroTitle', type: 'string', value: 'Hello' };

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
