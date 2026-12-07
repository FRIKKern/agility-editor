import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page, validateM1Page } from './m1-page.js';
import { isPinned, readingOrder, validateSection } from './place.js';

const findings = (section) => validateM1Page(section).map(({ code, path }) => [code, path]);

test('the canonical M1 section is valid, pinned in both frames and in reading order', () => {
  const section = createM1Page();
  assert.deepEqual(validateSection(section), []);
  assert.deepEqual(validateM1Page(section), []);
  assert.equal(section.id, 's1');
  assert.deepEqual(section.blocks.map(({ type }) => type), ['heading', 'paragraph', 'figure', 'action']);
  assert.deepEqual(readingOrder(section), ['h1', 'p1', 'img', 'a1']);
  const [hero, , figure] = section.blocks;
  assert.equal(hero.label, 'Hero');
  assert.equal(hero.heading, 'Welcome');
  assert.equal(figure.label, 'Figure');
  assert.ok(figure.alt);

  const { wide, compact } = section.layout.frames;
  assert.equal(wide.cols, 24);
  assert.equal(wide.ref, true);
  assert.ok(isPinned(wide));
  assert.equal(compact.cols, 8);
  assert.ok(compact.pin);
  assert.ok(isPinned(compact));
  assert.ok(wide.places.img.focal);
  assert.ok(compact.places.img.focal);
  assert.notDeepEqual(compact.places, wide.places);
});

test('drafts share no mutable state with each other or the canonical section', () => {
  const section = createM1Page();
  const next = createM1Page();
  const original = structuredClone(section);
  section.blocks[0].heading = 'Hello';
  section.layout.frames.wide.places.h1.area[1]++;
  section.layout.frames.compact.places.img.focal[0] = 0;
  section.layout.frames.compact.pin.reason = 'Narrow layout';
  section.layout.relations.push({ rel: 'lead', block: 'h1' });
  assert.deepEqual(next, original);
  assert.deepEqual(createM1Page(), original);
});

for (const [id, kind] of [['h1', 'heading'], ['p1', 'paragraph'], ['img', 'figure'], ['a1', 'action']]) {
  test(`a section missing its ${kind} fails even with valid Seam 1 placement`, () => {
    const section = createM1Page();
    section.blocks = section.blocks.filter((block) => block.id !== id);
    for (const frame of Object.values(section.layout.frames)) delete frame.places[id];
    assert.deepEqual(validateSection(section), []);
    assert.deepEqual(findings(section), [['m1-missing-block', 'blocks']]);
    assert.equal(validateM1Page(section)[0].message, `the M1 section needs a ${kind} block`);
  });
}

for (const name of ['wide', 'compact']) {
  test(`overlapping boxes in ${name} are reported even with different stacking levels`, () => {
    const section = createM1Page();
    const places = section.layout.frames[name].places;
    places.a1 = { area: [...places.p1.area], z: 1 };
    assert.deepEqual(validateSection(section), []);
    assert.deepEqual(findings(section), [['m1-overlap', `layout.frames.${name}.places.a1.area`]]);
  });

  test(`a derived ${name} frame fails even with a valid Seam 1 layout`, () => {
    const section = createM1Page();
    delete section.layout.frames[name].places;
    assert.deepEqual(validateSection(section), []);
    assert.deepEqual(findings(section), [['m1-unpinned-frame', `layout.frames.${name}`]]);
  });
}

test('compact must be present and have both pin metadata and a place for each block', () => {
  const section = createM1Page();
  const { compact } = section.layout.frames;
  delete compact.pin;
  delete compact.places.a1;
  assert.deepEqual(findings(section), [
    ['m1-unpinned-frame', 'layout.frames.compact.pin'],
    ['m1-missing-place', 'layout.frames.compact.places.a1'],
  ]);
  delete section.layout.frames.compact;
  assert.deepEqual(findings(section), [['m1-missing-frame', 'layout.frames.compact']]);
});

test('wide must be the reference frame, with 24 columns to compact’s 8', () => {
  const section = createM1Page();
  const { wide, compact } = section.layout.frames;
  wide.ref = false;
  wide.cols++;
  compact.ref = true;
  compact.cols++;
  assert.deepEqual(validateSection(section), []);
  assert.deepEqual(findings(section), [
    ['m1-frame-cols', 'layout.frames.wide.cols'],
    ['m1-wide-ref', 'layout.frames.wide.ref'],
    ['m1-frame-cols', 'layout.frames.compact.cols'],
  ]);
});

test('the starting copy, labels, alt text, focal point and reading order are checked', () => {
  const section = createM1Page();
  section.blocks[0].heading = 'Hello';
  section.blocks[2].alt = ' ';
  [section.blocks[0], section.blocks[1]] = [section.blocks[1], section.blocks[0]];
  delete section.layout.frames.compact.places.img.focal;
  assert.deepEqual(findings(section), [
    ['m1-reading-order', 'blocks.0'],
    ['m1-hero', 'blocks.1'],
    ['m1-figure', 'blocks.2'],
    ['m1-focal', 'layout.frames.compact.places.img.focal'],
  ]);
});

test('wide must have room to move Hero one column and widen Figure two columns', () => {
  const section = createM1Page();
  const { places } = section.layout.frames.wide;
  places.p1.area = [2, 12, 4, 14];
  places.img.area[3] = 24;
  assert.deepEqual(validateSection(section), []);
  assert.deepEqual(findings(section), [
    ['m1-edit-room', 'layout.frames.wide.places.h1.area'],
    ['m1-edit-room', 'layout.frames.wide.places.img.area'],
  ]);
});

test('malformed block lists and duplicate ids produce findings', () => {
  assert.deepEqual(findings({ blocks: {} }), [['blocks', 'blocks']]);
  assert.deepEqual(findings({ blocks: [null] }), [['block-id', 'blocks.0.id']]);
  const section = createM1Page();
  section.blocks[1].id = section.blocks[0].id;
  assert.deepEqual(findings(section), [['block-id', 'blocks.1.id']]);
});
