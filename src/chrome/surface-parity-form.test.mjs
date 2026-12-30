import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createSurfaceParity } from './surface-parity-checks.js';
import { inspectSection } from './mail-preview-view.js';
import { formHtml, formParts } from '../canvas/form.js';
import { formBoxes, formPatch } from '../core/form-content.js';
import { readerNotes } from './standalone-proof.js';
import { publishNote } from './proof-headline.js';
import { formDetail } from '../ops/tui-form.js';

const form = { type: 'form', id: 'form', kind: 'questionnaire', title: 'Form title', intro: 'Add form instructions.' };
const page = {
  id: 'invite', type: 'section', blocks: [form],
  layout: { mode: 'place', grid: {}, frames: { wide: { cols: 24, ref: true, places: {} } } },
};

test('Email links to the public page, ahead of the form submit destination', () => {
  const section = { ...page, subject: 'Garden party', preheader: 'Please RSVP.',
    pageUrl: 'https://example.test/invite?a=1&b=2',
    blocks: [{ ...form, submit: { href: '/answers' } }] };
  const { html, findings, envelope } = inspectSection(section, {}, section.blocks);
  equal(envelope.headers.Subject, 'Garden party');
  equal(envelope.preheader.text, 'Please RSVP.');
  ok(html.startsWith(envelope.preheader.html));
  equal(envelope.multipart.plainText.body, ['Please RSVP.', '', form.title, form.intro,
    'Open the page to see this form. (https://example.test/invite?a=1&b=2)'].join('\n'));
  match(html,
    /<a href="https:\/\/example\.test\/invite\?a=1&amp;b=2" dir="auto">Open the page to see this form\.<\/a>/);
  match(html, /<h3 dir="auto">Form title<\/h3><p dir="auto">Add form instructions\.<\/p>/);
  deepEqual(findings, [{ blockId: 'form', message: 'The form is shown as a summary with a link to the page.' }]);
});

test('Email and Terminal explain what readers miss when the form has no public page', () => {
  const { html, findings, envelope } = inspectSection(page, {}, page.blocks);
  equal(envelope.multipart.plainText.body, [form.title, form.intro, 'Open the page to see this form.'].join('\n'));
  match(html, /<p dir="auto">Open the page to see this form\.<\/p>/);
  ok(!html.includes('<a '));
  deepEqual(findings, [{
    blockId: 'form', message: 'The form is left out of the email. Readers need to open the page to see it.',
  }]);
  deepEqual(formDetail(form), [form.intro, 'Open the page to see this form.']);
  const { tui } = createSurfaceParity(page)();
  equal(tui.state, 'differs');
  deepEqual(tui.differences, [
    { blockId: 'form', message: 'The form is shown as text. Open the page to see it.' },
    { blockId: 'form', message: 'Still uses starter words.', fix: undefined, fieldIndex: undefined,
      groups: undefined, stops: undefined },
  ]);
});

test('publish counts just the visible form starters, including a bound or older intro', () => {
  const visit = { type: 'form', id: 'f', title: 'Visit' };
  const bound = { ...visit, binding: { field: 'details', mode: 'text' } };
  const fields = [{ name: 'details', type: 'string' }];
  const check = (/** @type {object} */ block, details = '') =>
    createSurfaceParity({ ...page, blocks: [block] }, fields, { details })().starters;
  const edited = { ...form, title: visit.title };
  const saved = /** @type {any} */ ({ section: { ...page, blocks: [edited] } });
  match(publishNote(0, readerNotes(saved)), /1 block with starter words/);
  equal(check({ ...form, intro: '' })[0]?.fix, 'form-title');
  for (const block of [edited, { ...visit, text: form.intro }, { ...visit, description: form.intro }, bound])
    equal(check(block, form.intro)[0]?.fix, 'form-intro');
  equal(formBoxes(bound, fields)[1].locked, true);
  deepEqual(formPatch(bound, { 'form-intro': 'New' }), {});
  deepEqual(check(bound, 'Choose a date.'), []);
  deepEqual(check({ ...visit, intro: 'New', description: form.intro }), []);
  deepEqual(check(visit), []);
  for (const intro of ['Choose a date.', ''])
    deepEqual(check({ ...edited, ...formPatch(edited, { 'form-intro': intro }) }), []);
});

const pick = { type: 'single', options: ['Zoak', { label: ' Zelm ' }] };
const survey = { ...form, title: 'Survey', intro: 'Please choose.', questions: [
  pick, { ...pick, placeholder: 'Z\u202eelm' },
  { type: 'yesno', placeholder: 'Zexample' }, { type: 'yesno', placeholder: 'Yes' },
  { options: [' ', { label: '\u200b' }], placeholder: 'Zexample' },
  pick, {}, { ...pick, placeholder: 'Zexample', value: 0 },
  { options: ['Zoak / Zelm'], placeholder: 'Zoak' },
].map((question, i) => ({ ...question, id: `q${i + 1}`, prompt: `Q${i + 1}` })) };
const edited = { ...survey, ...formPatch(survey, { 'form-placeholder-0': 'Zexample' }) };
const expected = ['Zoak / Zelm (Zexample)', 'Zoak / Zelm', 'Yes / No (Zexample)', 'Yes / No',
  'Zexample', 'Zoak / Zelm', '—', '0', 'Zoak / Zelm (Zoak)'];

test('Web and the live page keep the choices when the author applies an example', () => {
  const list = formParts(edited)?.children?.find((part) => part.tag === 'dl');
  const canvas = list?.children?.map((row) => row.children?.[1].text);
  const live = formHtml(edited, { mark: '', note: 'note', escape: String });
  const published = Array.from(live.matchAll(/<dd\b[^>]*>([^<]*)<\/dd>/g), (match) => match[1]);
  deepEqual({ canvas, published }, { canvas: expected, published: expected });
});
