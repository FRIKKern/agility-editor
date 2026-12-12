import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { FORM_NOTE, mailForm } from '../ops/mail-form.js';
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
  match(html, /<td data-block-id="rsvp"><p dir="auto">Your name: —<\/p><p dir="auto">Coming\? Yes \/ No<\/p>/);
  match(html, /<p dir="auto">Meal: Fish \/ Vegetarian<\/p><p dir="auto">Open the page to see this form\.<\/p>/);
  equal(/<(?:input|form|textarea|select|button)\b/i.test(html), false, 'never an input in mail');
  equal(/<a\b/.test(html), false, 'no link without a safe page URL');
  deepEqual(findings, [{
    blockId: 'rsvp', message: 'The form is left out of the email. Readers need to open the page to see it.',
  }]);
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
  match(linked,
    /<a href="https:\/\/example\.test\/rsvp\?a=1&amp;b=2" dir="auto">Open the page to see this form\.<\/a>$/);
  for (const href of ['/rsvp', '#rsvp', '#', 'javascript:alert(1)', '//example.test', 'mailto:x@example.test',
    'https://example.test/r\u202esvp']) {
    const html = mailForm({ ...form, href });
    equal(html.endsWith(`<p dir="auto">${FORM_NOTE}</p>`), true, href);
    equal(html.includes('<a'), false, href);
  }
  const section = page({ ...form, title: 'RSVP', intro: 'Tell us by Friday.', href: 'https://example.test/rsvp' });
  const { html, findings } = inspectSection(section, {}, section.blocks);
  equal(validateMailHtml(html).ok, true);
  match(html, /<h3 dir="auto">RSVP<\/h3><p dir="auto">Tell us by Friday\.<\/p>/);
  equal(findings[0].message, 'The form is shown as a summary with a link to the page.');
  match(mailForm({ questions: [{ prompt: '<script>' }] }), /<p dir="auto">&lt;script&gt;: —<\/p>/);
});

test('Email removes controls from form content', () => {
  const section = page({
    ...form, intro: 'Tell\u001b us', submit: { label: 'Send\u001b\u0007\u202eRSVP', href: 'https://example.test/rsvp' },
    questions: [{ prompt: 'Your\u001b\u0007\u202ename:', options: ['First\u001bname', 'Last\u0007\u202ename'] }],
  });
  const { html } = inspectSection(section, {}, section.blocks);
  equal(/[\u001b\u0007\p{Bidi_Control}]/u.test(html), false);
  equal(validateMailHtml(html).ok, true);
  match(html, /<p dir="auto">Tell us<\/p><p dir="auto">Your name: First name \/ Last name<\/p>/);
  match(html, />Open the page to see this form\.<\/a>/);
});
