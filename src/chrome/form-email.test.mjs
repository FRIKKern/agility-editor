import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { FORM_NOTE, formSummaryNote, mailForm } from '../ops/mail-form.js';
import { evaluateMailMatrix } from '../ops/mail-matrix.js';
import { validateMailHtml } from '../ops/mail-render.js';
import { inspectSection } from './mail-preview-view.js';

const form = { id: 'rsvp', type: 'form', kind: 'questionnaire', questions: [
  { id: 'q1', type: 'text', prompt: 'Your name' }, { id: 'q2', type: 'yesno', prompt: 'Coming?' },
  { id: 'q3', prompt: 'Meal:', options: ['Fish', 'Vegetarian'] },
] };
const layout = { mode: 'place', grid: {}, frames: { wide: { cols: 24, ref: true, places: {} } } };
const page = (/** @type {object} */ block) => ({
  type: 'section', id: 'invite', layout,
  blocks: [{ id: 'title', type: 'heading', text: 'Garden party', level: 2 }, block],
});

test('a page with a form renders Email: a readable summary, no input, and a parity row naming the form', () => {
  const section = page(form);
  const { html, findings } = inspectSection(section, {}, section.blocks);
  ok(html, 'Email no longer refuses the page');
  equal(validateMailHtml(html).ok, true);
  match(html, /<td data-block-id="rsvp"><p>Your name: —<\/p><p>Coming\? Yes \/ No<\/p>/);
  match(html, /<p>Meal: Fish \/ Vegetarian<\/p><p>Open the page to fill in this form\.<\/p>/);
  equal(/<(?:input|form|textarea|select|button)\b/i.test(html), false, 'never an input in mail');
  equal(/<a\b/.test(html), false, 'no link without a safe page URL');
  deepEqual(findings, [{ blockId: 'rsvp', message: 'Form shown as a summary — open the page to fill it in.' }]);
  const plain = { ...section, blocks: section.blocks.slice(0, 1) };
  const baseline = inspectSection(plain, {}, plain.blocks).html;
  for (const features of [[], ['dark-mode-token-switching']]) {
    const codes = (/** @type {string} */ mail) => {
      const { blockers, warnings } = evaluateMailMatrix({ html: mail, features, blocks: [] });
      return [blockers.map(({ code }) => code), warnings.map(({ code }) => code)];
    };
    deepEqual(codes(html), codes(baseline), `the form adds no client or dark-mode finding (${features})`);
  }
});

test('the submit action links to the published page only when the form names an absolute http(s) URL', () => {
  const linked = mailForm({ ...form, submit: { label: 'Send RSVP', href: 'https://example.test/rsvp?a=1&b=2' } });
  match(linked, /<a href="https:\/\/example\.test\/rsvp\?a=1&amp;b=2">Send RSVP on the page →<\/a>$/);
  for (const href of ['/rsvp', '#rsvp', '#', 'javascript:alert(1)', '//example.test', 'mailto:x@example.test',
    'https://example.test/r\u202esvp']) {
    const html = mailForm({ ...form, href });
    equal(html.endsWith(`<p>${FORM_NOTE}</p>`), true, href);
    equal(html.includes('<a'), false, href);
  }
  const section = page({ ...form, title: 'RSVP', intro: 'Tell us by Friday.', href: 'https://example.test/rsvp' });
  const { html, findings } = inspectSection(section, {}, section.blocks);
  equal(validateMailHtml(html).ok, true);
  match(html, /<h3>RSVP<\/h3><p>Tell us by Friday\.<\/p>/);
  equal(findings[0].message, 'Form “RSVP” shown as a summary — open the page to fill it in.');
  equal(formSummaryNote({ title: '<b>' }), 'Form “<b>” shown as a summary — open the page to fill it in.');
  match(mailForm({ questions: [{ prompt: '<script>' }] }), /<p>&lt;script&gt;: —<\/p>/);
});

test('Email removes controls from form content and submit link text', () => {
  const section = page({
    ...form, intro: 'Tell\u001b us', submit: { label: 'Send\u001b\u0007\u202eRSVP', href: 'https://example.test/rsvp' },
    questions: [{ prompt: 'Your\u001b\u0007\u202ename:', options: ['First\u001bname', 'Last\u0007\u202ename'] }],
  });
  const { html } = inspectSection(section, {}, section.blocks);
  equal(/[\u001b\u0007\p{Bidi_Control}]/u.test(html), false);
  equal(validateMailHtml(html).ok, true);
  match(html, /<p>Tell us<\/p><p>Your name: First name \/ Last name<\/p>/);
  match(html, />Send RSVP on the page →<\/a>/);
});
