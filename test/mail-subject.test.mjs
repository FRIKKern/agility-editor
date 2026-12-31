import { deepEqual, equal, ok } from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createInboxRow } from '../src/chrome/mail-inbox-row.js';
import { MAIL_PREVIEW_MARKUP } from '../src/chrome/mail-preview-markup.js';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { planMailPreview } from '../src/core/mail-preview.js';
import { readerState } from '../src/model/bound-display.js';

const next = 'Open tomorrow';
const page = first => ({ type: 'section', id: 's', blocks: [
  { id: 'first', type: 'heading', level: 1, ...first },
  { id: 'next', type: 'heading', level: 2, text: next },
] });
const fields = [{ name: 'news', title: 'News', type: 'string' }];
const bound = { label: 'Private', binding: { field: 'news', mode: 'text' } };

function check(first, expected, values = {}) {
  const { section, context, gaps } = readerState(page(first), fields, values);
  const { html, checkpoint, envelope } = inspectSection(section, context, section.blocks, gaps);
  const headings = JSDOM.fragment(html).querySelectorAll('h1,h2');
  const both = expected !== next;
  deepEqual([...headings].map(h => [h.localName, h.textContent]),
    both ? [['h1', expected], ['h2', next]] : [['h2', next]]);
  const panel = JSDOM.fragment(MAIL_PREVIEW_MARKUP);
  const part = name => panel.querySelector(`[data-slot=agility-mail-${name}]`);
  createInboxRow(part('snippet'), part('inbox-note')).show({ checkpoint, envelope });
  equal(part('snippet').hidden, false);
  equal(part('subject').textContent, headings[0].textContent);
  equal(envelope.headers.Subject, expected);
  deepEqual(checkpoint.subject, { text: expected, source: 'heading', blockId: both ? 'first' : 'next' });
}

test('the inbox uses the main heading drawn from its label', () => {
  check({ label: 'Closed today' }, 'Closed today');
});

test('the subject reads a structured label as the email heading does', () => {
  check({ title: 'Page', label: { type: 'doc', content: [{ text: 'North' }, { text: 'Sea' }] } }, 'NorthSea');
});

test('heading and text keep precedence over a label', () => {
  check({ heading: 'News' }, 'News');
  check({ text: 'Today', label: 'Old' }, 'Today');
  check({ heading: 'Today', text: 'Draft', label: 'Old' }, 'Today');
});

test('an absent or cleared heading leaves the subject to the next heading', () => {
  check({}, next);
  check({ text: '', label: 'Old' }, next);
});

test('a label never replaces a field, even before the preview drops missing headings', () => {
  check(bound, 'Today', { news: 'Today' });
  check({ ...bound, binding: { ...bound.binding, fallback: 'Default' } }, 'Default');
  for (const doc of [{}, { news: '' }]) {
    check(bound, next, doc);
    const { checkpoint } = planMailPreview(page(bound), { doc, schema: { type: 'page', fields } });
    equal(checkpoint.subject.blockId, 'next');
  }
});

test('a number field in text mode still stops the email', () => {
  const section = page(bound), schema = { type: 'page', fields: [{ ...fields[0], type: 'number' }] };
  const result = inspectSection(section, { schema, doc: { news: 42 } }, section.blocks);
  equal(result.html, '');
  equal(result.envelope, undefined);
  ok(result.findings.some(f => f.stops && f.message === 'the field type and binding mode must fit the block'));
});

const refused = first => {
  const section = page(first), result = inspectSection(section, {}, section.blocks);
  equal(result.html, '');
  return { stop: result.findings.find(f => f.stops), subject: result.checkpoint?.subject, checkpoint: result.checkpoint };
};

test('the subject skips labels on headings the renderer refuses', () => {
  const label = 'Private';
  for (const first of [{ level: 7, label }, { title: 'Page', label: [{ text: label }, {}] }]) {
    const { stop, subject } = refused(first);
    equal(stop.blockId, 'first');
    equal(subject.blockId, 'next');
  }
  for (const binding of [null, false, '']) {
    const { stop, subject } = refused({ label, child: { binding } });
    ok(stop.message.includes('expected a valid Document Field path'), stop.message);
    equal(subject.blockId, 'next');
  }
});

test('a heading whose own binding is no record stops before any subject is chosen', () => {
  const { stop, checkpoint } = refused({ label: 'Private', binding: null });
  ok(stop.message.includes('expected a field binding record'), stop.message);
  equal(checkpoint, undefined);
});
