import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import {
  actionTextKey, applyBlockPatch, applySectionOp, isActionHref, isPatchBlockOp, patchBlockOp,
} from './patch-block.js';
import { OpRefused } from './place.js';

const raw = (id, set) => ({ op: 'patch-block', id, set });
const record = (data) => Object.assign(Object.create(null), data);

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

function roundTrip(section, op, set, old) {
  const { section: next, inverse } = applyBlockPatch(section, op);
  const index = section.blocks.findIndex((block) => block.id === op.id);
  const expected = structuredClone(section);
  Object.assign(expected.blocks[index], set);
  assert.deepEqual(next, expected);
  assert.deepEqual(inverse, {
    op: 'patch-block', ...(op.section !== undefined && { section: op.section }), id: op.id, set: old,
  });
  assert.notEqual(next.layout, section.layout);
  assert.notEqual(next.blocks, section.blocks);
  const undo = applyBlockPatch(next, inverse);
  assert.deepEqual(undo.section, section);
  assert.deepEqual(applyBlockPatch(undo.section, undo.inverse).section, next);
}

test('patches each M1 block type and restores its previous content', () => {
  const start = freeze(createM1Page());
  const [heading, paragraph, figure, action] = start.blocks;
  const headline = { heading: '  A different heading  ', level: 6, label: 'Title' };
  roundTrip(start, patchBlockOp({ section: 's1', id: heading.id, set: headline }), headline, {
    heading: heading.heading, level: heading.level, label: heading.label,
  });
  const body = { text: 'Read on.', label: 'Introduction' };
  roundTrip(start, raw(paragraph.id, body), body, { text: paragraph.text, label: undefined });
  const media = { alt: 'A stack of shapes', caption: '', src: '/study.png', label: 'Study' };
  roundTrip(start, raw(figure.id, media), media, {
    alt: figure.alt, caption: figure.caption, src: figure.src, label: figure.label,
  });
  const link = { label: 'Continue', href: '#details' };
  roundTrip(start, raw(action.id, link), link, { label: action.label, href: action.href });
  assert.deepEqual(start, createM1Page());
});

test('undo preserves absent fields, own undefined values, and prior content values', () => {
  const start = createM1Page();
  start.blocks[0].level = 0;
  start.blocks[1].label = undefined;
  delete start.blocks[2].caption;
  roundTrip(start, raw('h1', { level: 2 }), { level: 2 }, { level: 0 });
  roundTrip(start, raw('p1', { label: 'Body' }), { label: 'Body' }, { label: undefined });
  roundTrip(start, raw('img', { caption: 'Study' }), { caption: 'Study' }, { caption: undefined });
  const { section: next, inverse } = applyBlockPatch(start, raw('h1', { label: undefined }));
  assert.equal(Object.hasOwn(next.blocks[0], 'label'), false);
  assert.deepEqual(applyBlockPatch(next, inverse).section, start);
});

test('action edits follow the displayed text field and undo restores it', () => {
  const start = createM1Page();
  const action = start.blocks[3];
  const cases = [[undefined, 'label'], [42, 'label'], ['', 'text'], ['Existing link text', 'text']];
  for (const [text, key] of cases) {
    action.text = text;
    assert.equal(actionTextKey(action), key);
    const set = { [key]: 'Read more' };
    roundTrip(start, raw(action.id, set), set, { [key]: action[key] });
  }
});

test('a URL-only patch preserves the action text exactly', () => {
  const start = createM1Page();
  const action = start.blocks[3];
  const set = { href: '/details' };
  for (const text of ['', '   ', '  Read more  ']) {
    action.text = text;
    roundTrip(start, raw(action.id, set), set, { href: action.href });
  }
});

test('constructor detaches its set and dispatch composes patch-block with place', () => {
  const start = createM1Page();
  const set = { heading: 'Opening' };
  const patch = patchBlockOp({ id: 'h1', set });
  set.heading = 'Later';
  assert.deepEqual(patch, raw('h1', { heading: 'Opening' }));
  assert.equal(isPatchBlockOp(patch), true);
  const place = { op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 3, 4, 13] };
  assert.equal(isPatchBlockOp(place), false);
  const move = applySectionOp(start, place);
  const edit = applySectionOp(move.section, patch);
  assert.equal(edit.section.blocks[0].heading, 'Opening');
  assert.deepEqual(edit.section.layout.frames.wide.places.h1.area, place.area);
  assert.deepEqual(applySectionOp(applySectionOp(edit.section, edit.inverse).section, move.inverse).section, start);
  assert.deepEqual(applySectionOp(applySectionOp(start, patch).section, place).section, edit.section);
});

test('accepts safe URL forms and permits empty alt for an explicitly decorative figure', () => {
  const start = createM1Page();
  const png = start.blocks[2].src;
  for (const src of ['/study.png', 'https://example.test/study.png', 'http://example.test/study.png', png]) {
    assert.equal(applyBlockPatch(start, raw('img', { src })).section.blocks[2].src, src);
  }
  for (const type of ['jpeg', 'gif', 'webp', 'avif']) {
    const src = `data:image/${type};base64,AAAA`;
    assert.equal(applyBlockPatch(start, raw('img', { src })).section.blocks[2].src, src);
  }
  for (const href of ['#details', '/details', '/two%20words', 'http://example.test/', 'https://example.test/',
    'mailto:team@example.test', 'tel:+4712345678']) {
    assert.equal(isActionHref(href), true);
    assert.equal(applyBlockPatch(start, raw('a1', { href })).section.blocks[3].href, href);
  }
  start.blocks[2].decorative = 'yes';
  roundTrip(start, raw('img', { alt: '' }), { alt: '' }, { alt: start.blocks[2].alt });
  start.blocks[2].alt = '';
  const caption = { caption: 'Updated caption' };
  roundTrip(start, raw('img', caption), caption, { caption: start.blocks[2].caption });
});

test('refuses unsafe and malformed URLs', () => {
  const start = createM1Page();
  for (const value of ['javascript:run()', 'VbScRiPt:run', 'data:text/html,unsafe', 'java\tscript:run()',
    '//example.test/asset', '/\\example.test/asset', 'https:///example.test/', 'https://', 'https://[',
    '/pa\u0000th', '/pa\u009fth', '/pa%0ath', '/a"b', '/return%0Ahere', '/two words', ' https://example.test/',
    ' /trimmed ', '/boundary\t', 'mailto:', 'mailto:team', 'mailto:a@example.test?attach=/x', 'tel:12',
    'mailto:a@example.test?subject=a%0D%0Abcc:b@example.test', 'mailto:<a@example.test>']) {
    assert.equal(isActionHref(value), false, value);
    for (const [id, field] of [['img', 'src'], ['a1', 'href']]) {
      assert.throws(() => applyBlockPatch(start, raw(id, { [field]: value })), OpRefused, value);
    }
  }
  const png = start.blocks[2].src;
  assert.throws(() => applyBlockPatch(start, raw('a1', { href: png })), OpRefused);
  for (const src of ['#details', 'data:image/svg+xml;base64,AAAA', 'data:image/png;base64,',
    'data:image/png;base64,AA===', 'data:image/png;base64,A', 'data:image/png;base64,AA!A']) {
    assert.throws(() => applyBlockPatch(start, raw('img', { src })), OpRefused, src);
  }
});

test('refuses missing ids, a different section, unsupported types, and invalid changes', () => {
  const start = freeze(createM1Page());
  const valid = raw('p1', { text: 'Edit' });
  for (const op of [null, [], {}, { ...valid, op: 'place' }, { ...valid, section: 'elsewhere' },
    { ...valid, section: 1 }, { ...valid, id: '' }, { ...valid, id: undefined }, { ...valid, id: 'missing' },
    { ...valid, set: undefined }, { ...valid, set: {} }, { ...valid, set: [] },
    raw('h1', { heading: ' ' }), raw('h1', { level: '2' }), raw('h1', { level: 2.5 }), raw('h1', { level: 7 }),
    raw('h1', { level: 0 }), raw('h1', { level: undefined }), raw('h1', { text: 'Edit' }),
    raw('p1', { text: '' }), raw('p1', { label: '' }), raw('p1', { id: 'other' }), raw('p1', { type: 'heading' }),
    raw('img', { alt: '' }), raw('img', { alt: 7 }), raw('img', { caption: null }), raw('img', { href: '/other' }),
    raw('a1', { label: '' }), raw('a1', { label: undefined }), raw('a1', { href: '' }),
    raw('a1', { label: 'Edit', href: false }), raw('p1', Object.fromEntries([['__proto__', 'Edit']]))]) {
    assert.throws(() => applyBlockPatch(start, op), OpRefused);
  }
  const other = createM1Page();
  other.blocks[1].type = 'constructor';
  assert.throws(() => applyBlockPatch(other, valid), OpRefused);
  other.blocks.push({ ...other.blocks[1] });
  assert.throws(() => applyBlockPatch(other, valid), OpRefused);
  assert.throws(() => applySectionOp(start, { op: 'constructor' }), OpRefused);
  assert.deepEqual(start, createM1Page());
});

test('patching tolerates existing Seam 1 findings', () => {
  const start = createM1Page();
  start.layout.frames.wide.cols = 1;
  roundTrip(start, raw('h1', { level: 2 }), { level: 2 }, { level: 1 });
});

test('accepts null-prototype records and preserves them in the section', () => {
  const start = record(createM1Page());
  start.blocks[1] = record(start.blocks[1]);
  const request = record({ id: 'p1', set: record({ text: 'Edit' }) });
  const op = record(patchBlockOp(request));
  request.set.text = 'Later';
  assert.equal(isPatchBlockOp(op), true);
  const { section: next, inverse } = applySectionOp(start, op);
  assert.equal(Object.getPrototypeOf(next), null);
  assert.equal(Object.getPrototypeOf(next.blocks[1]), null);
  assert.equal(next.blocks[1].text, 'Edit');
  assert.deepEqual(applyBlockPatch(next, inverse).section, start);
});

test('refuses inherited, hidden, and accessor properties without reading them', () => {
  const start = createM1Page();
  const op = raw('p1', { text: 'Edit' });
  let reads = 0;
  const withGetter = (object, key) => Object.defineProperty(object, key, {
    enumerable: true, get() { reads++; throw new Error('getter was called'); },
  });
  const tag = withGetter({ ...op }, 'op');
  const inherited = Object.create(op);
  const list = Object.assign(Object.setPrototypeOf([], null), op);
  for (const candidate of [tag, inherited, list]) {
    assert.equal(isPatchBlockOp(candidate), false);
    assert.throws(() => applySectionOp(start, candidate), OpRefused);
  }
  for (const candidate of [withGetter({ ...op }, 'id'), withGetter({ ...op }, 'section'),
    withGetter({ ...op }, 'set'), raw('p1', withGetter({}, 'text')), raw('p1', Object.create(op.set)),
    raw('p1', Object.defineProperty({}, 'text', { value: 'Edit' })),
    raw('p1', { text: 'Edit', [Symbol()]: 'Edit' })]) {
    assert.throws(() => applyBlockPatch(start, candidate), OpRefused);
    assert.throws(() => patchBlockOp(candidate), OpRefused);
  }
  for (const key of ['id', 'layout', 'blocks']) {
    assert.throws(() => applyBlockPatch(withGetter({ ...start }, key), op), OpRefused);
  }
  assert.throws(() => applyBlockPatch({ ...start, blocks: [withGetter({}, 'id')] }, op), OpRefused);
  assert.throws(() => applyBlockPatch({ ...start, blocks: withGetter([...start.blocks], 1) }, op), OpRefused);
  const figure = start.blocks[2];
  withGetter(figure, 'decorative');
  assert.throws(() => applyBlockPatch(start, raw('img', { alt: '' })), OpRefused);
  assert.equal(reads, 0);
});

test('refuses sparse arrays, including nested layout arrays with holes', () => {
  const op = raw('p1', { text: 'Edit' });
  const start = createM1Page();
  const sparse = [...start.blocks];
  delete sparse[0];
  assert.throws(() => applyBlockPatch({ ...start, blocks: sparse }, op), OpRefused);
  const prototype = Object.create(Array.prototype, { 0: { value: start.blocks[0] } });
  Object.setPrototypeOf(sparse, prototype);
  assert.throws(() => applyBlockPatch({ ...start, blocks: sparse }, op), OpRefused);
  const area = start.layout.frames.wide.places.p1.area;
  delete area[1];
  Object.assign(area, { extra: 2 });
  assert.throws(() => applyBlockPatch(start, op), OpRefused);
  assert.throws(() => patchBlockOp(raw('p1', { text: Array(2 ** 32 - 1) })), OpRefused);
});
