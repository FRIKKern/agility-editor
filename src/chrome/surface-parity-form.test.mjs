import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createSurfaceParity } from './surface-parity-checks.js';
import { inspectSection } from './mail-preview-view.js';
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
    'Open the page to fill in this form. (https://example.test/invite?a=1&b=2)'].join('\n'));
  match(html, /<a href="https:\/\/example\.test\/invite\?a=1&amp;b=2">Open the page to fill in this form\.<\/a>/);
  match(html, /<h3>Form title<\/h3><p>Add form instructions\.<\/p>/);
  deepEqual(findings, [{ blockId: 'form', message: 'The form is shown as a summary with a link to the page.' }]);
});

test('Email and Terminal explain what readers miss when the form has no public page', () => {
  const { html, findings, envelope } = inspectSection(page, {}, page.blocks);
  equal(envelope.multipart.plainText.body, [form.title, form.intro, 'Open the page to fill in this form.'].join('\n'));
  match(html, /<p>Open the page to fill in this form\.<\/p>/);
  ok(!html.includes('<a '));
  deepEqual(findings, [{
    blockId: 'form', message: 'The form is left out of the email. Readers need to open the page to fill it in.',
  }]);
  deepEqual(formDetail(form), [form.intro, 'Open the page to fill in this form.']);
  const { tui } = createSurfaceParity(page)();
  equal(tui.state, 'differs');
  // The form keeps its starter title, so #446's starter-words row follows the form's own difference.
  deepEqual(tui.differences, [{ blockId: 'form', message: 'The form is shown as text. Open the page to fill it in.' },
    { blockId: 'form', message: 'Still uses starter words.', fix: 'title' }]);
});
