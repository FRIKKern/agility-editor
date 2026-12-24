import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displaySchema } from './bound-display.js';
import { createM1Page } from './m1-page.js';
import { fieldTypeName } from './block-type-name.js';
import { compatibleTypes, docFields, fieldsError } from './doc-fields.js';

const HEADLINE = { name: 'headline', title: 'Headline', type: 'string' };

/** The M1 page with its heading bound to `field`. @param {string} field */
function boundPage(field) {
  const section = createM1Page();
  section.blocks[0] = { ...section.blocks[0], binding: { field } };
  return section;
}

test('a saved field list is a list of distinct named, titled and typed fields', () => {
  assert.equal(fieldsError([]), '');
  assert.equal(fieldsError([HEADLINE, { name: 'lead', title: 'Lead', type: 'text' }]), '');
  assert.equal(fieldsError(['_x', 'a-b', 'seo.title'].map((name) => ({ ...HEADLINE, name }))), '');
  assert.equal(fieldsError(undefined), 'Fields must be a list.');
  assert.equal(fieldsError({ headline: HEADLINE }), 'Fields must be a list.');
  for (const [fields, issue] of [
    [[null], 'field'],
    [[{ ...HEADLINE, name: '1st' }], 'field-name'],
    [[HEADLINE, HEADLINE], 'field-exists'],
    [[{ ...HEADLINE, title: ' ' }], 'field-title'],
    [[{ ...HEADLINE, type: 'colour' }], 'field-type'],
  ]) {
    assert.match(fieldsError(fields), new RegExp(`^Field ${fields.length} is not a document field \\(${issue}\\)\\.$`));
  }
});

test('the field limit rejects an oversized list before scanning its entries', () => {
  const fields = Array.from({ length: 20_000 }, (_, i) => ({ ...HEADLINE, name: `field${i}` }));
  const start = process.cpuUsage();
  const error = fieldsError(fields);
  const { user, system } = process.cpuUsage(start);
  assert.equal(error, 'A draft can have at most 500 document fields.');
  assert.ok(user + system < 100_000, `field count check used ${user + system} µs of CPU`);
  const atLimit = fields.slice(0, 500);
  assert.equal(fieldsError(atLimit), '');
  atLimit[499] = atLimit[0];
  assert.equal(fieldsError(atLimit), 'Field 500 is not a document field (field-exists).');
});

test('the saved list comes back as saved, in order, with what else a field says', () => {
  const lead = { required: true, name: 'lead', description: 'Two sentences.', title: 'Lead', type: 'text',
    options: { rows: [1, 2] }, hint: null };
  assert.deepEqual(docFields([HEADLINE, lead], createM1Page()), [HEADLINE, lead]);
  assert.equal(JSON.stringify(docFields([lead], null)), JSON.stringify([lead]), 'in its own order');
  assert.deepEqual(docFields([HEADLINE, HEADLINE, null, { name: 'x' }], createM1Page()), [HEADLINE]);
});

test('a bound block whose field the list lacks brings it back, so no binding points at a missing field', () => {
  // A draft saved before the field list was: the heading keeps its binding, and its field is listed again.
  const recovered = [{ name: 'headline', title: 'headline', type: 'string' }];
  assert.deepEqual(docFields(undefined, boundPage('headline')), recovered);
  assert.deepEqual(docFields([], boundPage('headline')), docFields(undefined, boundPage('headline')));
  // A listed field is not doubled, and keeps its saved title and type.
  const lead = { name: 'headline', title: 'Headline', type: 'text' };
  assert.deepEqual(docFields([lead], boundPage('headline')), [lead]);
  for (const name of ['_x', 'a-b', 'seo.title']) {
    assert.deepEqual(docFields([], boundPage(name)), [{ name, title: name, type: 'string' }]);
  }
  for (const name of ['constructor', 'prototype', '__proto__', 'seo.prototype', 'seo..title']) {
    assert.deepEqual(docFields([{ ...HEADLINE, name }], boundPage(name)), []);
  }
  assert.deepEqual(docFields([HEADLINE], null), [HEADLINE]);
});

test('recovery can find a field type that fits every binding to the same path', () => {
  const section = createM1Page();
  section.blocks[1].binding = { field: 'story.body' };
  section.blocks.push({ id: 'body', type: 'rich-text', binding: { field: 'story.body', mode: 'rich' } });
  assert.deepEqual(docFields([], section), [{ name: 'story.body', title: 'story.body', type: 'portableDoc' }]);
});

test('every field type a block can take has a plain name for authors', () => {
  const types = new Set(['heading', 'paragraph', 'figure', 'action', 'list', 'form', 'callout']
    .flatMap((type) => compatibleTypes({ id: 'b', type })));
  assert.ok(types.size > 2, 'blocks take several field types');
  for (const type of types) assert.notEqual(fieldTypeName(type), type, type);
  assert.deepEqual(['string', 'text', 'portableDoc', 'image', 'url'].map(fieldTypeName),
    ['Text', 'Long text', 'Rich text', 'Image', 'Link']);
  assert.equal(fieldTypeName('future'), 'future', 'an unknown type reads as it is');
});

test('standalone rich-text defaults to PortableDoc and preserves an explicit text mode', () => {
  const block = { id: 'b', type: 'rich-text', binding: { field: 'body' } };
  const text = { ...block, binding: { field: 'title', mode: 'text' } };
  assert.deepEqual(compatibleTypes(block), ['portableDoc']);
  assert.deepEqual(compatibleTypes(block, 'text'), ['string', 'text']);
  const section = { blocks: [block, text] };
  const expected = [{ name: 'body', title: 'body', type: 'portableDoc' },
    { name: 'title', title: 'title', type: 'string' }];
  assert.deepEqual(docFields([], section), expected);
  assert.deepEqual(displaySchema(section).fields, expected);
});
