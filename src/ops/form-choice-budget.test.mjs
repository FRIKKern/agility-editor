import { deepEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { mailForm, mailFormWords } from './mail-form.js';
import { formDetail } from './tui-form.js';

// Leave exactly enough space for " (X)". One more letter must cross the output limit, within the read limit.
/** @param {number} overhead @param {string} placeholder */
function survey(overhead, placeholder) {
  const room = 1_000_000 - overhead - 'Zoak / '.length - ' (X)'.length;
  const options = ['Zoak', 'a'.repeat(room)];
  return { type: 'form', questions: [{ prompt: 'Q', options, placeholder }] };
}

test('both Email budgets count the example, its space and both brackets', () => {
  const lead = 'Q: '.length;
  const markup = mailForm({ questions: [{ prompt: 'Q' }] }).length - 'Q: —'.length;
  equal(mailFormWords(survey(lead, 'X')).fields[0].length, 1_000_000);
  throws(() => mailFormWords(survey(lead, 'XY')), RangeError);
  equal(mailForm(survey(lead + markup, 'X')).length, 1_000_000);
  throws(() => mailForm(survey(lead + markup, 'XY')), RangeError);
});

test('Terminal counts the example, its space and both brackets before building the row', () => {
  const overhead = 'Q: [  ]'.length;
  equal(formDetail(survey(overhead, 'X'))?.[0].length, 1_000_000);
  deepEqual(formDetail(survey(overhead, 'XY')), ['Open the page to see this form.']);
});
