import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { PAGE_GROQ_QUERY, projectPage, validateProjectedPage } from './page-projection.js';

function storedPage() {
  return {
    _id: 'page-home', _type: 'page', _rev: '7', slug: { current: 'home' }, title: 'Home',
    seo: { description: 'The home page', image: { alt: 'A triangle' } }, sections: [createM1Page()],
  };
}

test('GROQ selects one published page by slug and reads the page fields', () => {
  assert.match(PAGE_GROQ_QUERY, /_type == "page" && slug\.current == \$slug/);
  assert.ok(PAGE_GROQ_QUERY.includes('!(_id in path("drafts.**"))'));
  assert.match(PAGE_GROQ_QUERY, /\]\[0\]\{/);
  assert.deepEqual(PAGE_GROQ_QUERY.split('\n').slice(1, -1).map((line) => line.trim().replace(/,$/, '')), [
    '_id', '"slug": slug.current', 'title', 'seo', 'sections', 'globalHeader', 'globalFooter',
  ]);
});

test('projects the M1 page with its authored section and valid summaries', () => {
  const page = storedPage();
  const shape = projectPage(page);
  assert.deepEqual(shape, {
    _id: 'page-home', slug: 'home', title: 'Home', seo: page.seo, sections: page.sections,
    readingOrder: { s1: ['h1', 'p1', 'img', 'a1'] },
    frames: { s1: { wide: { cols: 24, ref: true, pinned: true }, compact: { cols: 8, ref: false, pinned: true } } },
    globalHeader: null, globalFooter: null,
  });
  assert.deepEqual(validateProjectedPage(shape), []);
});

test('summaries keep each section’s block order and distinguish derived and absent frames', () => {
  const page = storedPage();
  const derived = createM1Page(), absent = createM1Page();
  derived.id = 'derived';
  derived.blocks.reverse();
  delete derived.layout.frames.compact.places;
  absent.id = 'absent';
  delete absent.layout.frames.compact;
  page.sections.push(derived, absent);

  const shape = projectPage(page);
  assert.deepEqual(shape.readingOrder.derived, ['a1', 'img', 'p1', 'h1']);
  assert.deepEqual(shape.frames.derived.compact, { cols: 8, ref: false, pinned: false });
  assert.equal(shape.frames.absent.compact, null);
  assert.deepEqual(validateProjectedPage(shape), []);
});

test('projects frozen plain data without mutating or sharing the page or options', () => {
  const page = storedPage();
  const options = { globalHeader: createM1Page(), globalFooter: createM1Page() };
  options.globalHeader.id = 'header';
  options.globalFooter.id = 'footer';
  const before = structuredClone({ page, options });

  const shape = projectPage(page, options);
  assert.deepEqual({ page, options }, before);
  assert.deepEqual(shape.globalHeader, options.globalHeader);
  assert.deepEqual(shape.globalFooter, options.globalFooter);
  assert.notEqual(shape.globalHeader.blocks, options.globalHeader.blocks);
  assert.notEqual(shape.globalFooter, options.globalFooter);
  assert.notEqual(shape.sections[0].blocks[0], page.sections[0].blocks[0]);
  assert.notEqual(shape.seo.image, page.seo.image);
  assert.equal(Object.getPrototypeOf(shape), Object.prototype);
  assert.ok(Object.isFrozen(shape));
  assert.ok(Object.isFrozen(shape.seo.image));
  assert.ok(Object.isFrozen(shape.globalHeader.layout.frames.wide.places.h1.area));
  assert.ok(Object.isFrozen(shape.readingOrder.s1));
  assert.deepEqual(validateProjectedPage(shape), []);
});

test('accepts the query result with embedded globals and allows an explicit null override', () => {
  const queryResult = {
    ...storedPage(), slug: 'home', seo: null,
    globalHeader: { ...createM1Page(), id: 'header' }, globalFooter: { ...createM1Page(), id: 'footer' },
  };
  const shape = projectPage(queryResult, { globalFooter: null });
  assert.equal(shape.slug, 'home');
  assert.deepEqual(shape.seo, {});
  assert.deepEqual(shape.globalHeader, queryResult.globalHeader);
  assert.equal(shape.globalFooter, null);
  assert.deepEqual(validateProjectedPage(shape), []);
});

test('refuses draft ids unless explicitly projecting or validating a preview', () => {
  const page = { ...storedPage(), _id: 'drafts.page-home' };
  assert.throws(() => projectPage(page), { name: 'RangeError', message: /draft publication/ });
  const implicit = /** @type {any} */ ({ includeDrafts: 'true' });
  assert.throws(() => projectPage(page, implicit), RangeError);
  const shape = projectPage(page, { includeDrafts: true });
  assert.equal(shape._id, page._id);
  assert.deepEqual(validateProjectedPage(shape).map(({ code, path }) => [code, path]), [['draft-page', '_id']]);
  assert.deepEqual(validateProjectedPage(shape, implicit), validateProjectedPage(shape));
  assert.deepEqual(validateProjectedPage(shape, { includeDrafts: true }), []);
});

test('refuses Seam 1 faults in both body and global sections', () => {
  const broken = createM1Page();
  broken.id = 'broken';
  broken.layout.frames.wide.places.h1.area[3] = 26;
  const page = storedPage();
  assert.throws(() => projectPage({ ...page, sections: [...page.sections, broken] }),
    /sections\.1\.layout\.frames\.wide\.places\.h1\.area/);
  for (const key of ['globalHeader', 'globalFooter']) {
    assert.throws(() => projectPage(page, { [key]: broken }), new RegExp(`${key}\\.layout\\.frames\\.wide`));
  }
});

test('validation identifies malformed metadata and sections without throwing', () => {
  const valid = projectPage(storedPage());
  assert.deepEqual(validateProjectedPage(null).map(({ path }) => path), ['']);
  const faults = validateProjectedPage({
    ...valid, _id: 1, slug: { current: 'home' }, title: ' ', seo: [],
    sections: [{ ...valid.sections[0], blocks: [null] }], globalHeader: {}, globalFooter: 'footer',
  });
  assert.deepEqual(faults.map(({ path }) => path), [
    '_id', 'slug', 'title', 'seo', 'sections.0.blocks.0.id', 'globalHeader.blocks', 'globalHeader.id', 'globalFooter',
  ]);
  const duplicate = { ...valid, sections: [...valid.sections, valid.sections[0]] };
  assert.match(validateProjectedPage(duplicate)[0].path, /^sections\.1\.id$/);
});

test('validation checks section keys, reading order, frame names and pin status against the source sections', () => {
  const valid = projectPage(storedPage());
  const badKeys = { ...valid, readingOrder: {}, frames: { other: valid.frames.s1 } };
  assert.deepEqual(validateProjectedPage(badKeys).map(({ path }) => path), ['readingOrder', 'frames']);

  const shape = structuredClone(valid);
  shape.readingOrder.s1.reverse();
  shape.frames.s1.wide.pinned = false;
  shape.frames.s1.compact.cols++;
  assert.deepEqual(validateProjectedPage(shape).map(({ path }) => path), [
    'readingOrder.s1', 'frames.s1.wide', 'frames.s1.compact',
  ]);
  assert.deepEqual(validateProjectedPage({ ...valid, frames: { s1: { wide: valid.frames.s1.wide } } })
    .map(({ path }) => path), ['frames.s1']);
});
