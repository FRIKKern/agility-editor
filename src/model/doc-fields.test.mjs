import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from './m1-page.js';
import { docFields, fieldsError } from './doc-fields.js';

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

test('the saved list comes back as saved, in order, with only the field keys', () => {
  const lead = { name: 'lead', title: 'Lead', type: 'text', note: 'dropped' };
  assert.deepEqual(docFields([HEADLINE, lead], createM1Page()),
    [HEADLINE, { name: 'lead', title: 'Lead', type: 'text' }]);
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
  // A bound name the list could never hold (a path) is left for the binding audit to report.
  assert.deepEqual(docFields([], boundPage('hero.title')), []);
  assert.deepEqual(docFields([HEADLINE], null), [HEADLINE]);
});
