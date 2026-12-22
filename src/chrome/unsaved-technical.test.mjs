// What Copy my edit must never take, technical keys and words that say a value is missing, and what only looks like
// it: a sentence that starts with "Data:", and words inside something the walk doesn't know.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyOf as copy, OTHER, page, rich } from '../../test-support/unsaved-copy.mjs';
import { unsavedWords } from './unsaved-words.js';

const says = (/** @type {any} */ block, /** @type {string} */ text, more = {}) =>
  assert.deepEqual(copy(block, more), { text, picture: false }, JSON.stringify(block));

test('technical keys stay behind, on a form from Barkpark too', () => {
  says({ type: 'form', kind: 'questionnaire', _type: 'questionnaire', title: 'Survey', intro: 'Answer.' },
    'Survey\nAnswer.');
  says({ type: 'paragraph', text: 'Hello', _type: 'paragraph', _id: 'drafts.abc', _rev: '5e47113d20a15afe', _key: 'k99',
    _createdAt: '2026-12-01T08:00:00Z', _updatedAt: '2026-12-22T10:00:00Z', _originalId: 'abc' }, 'Hello');
  says({ type: 'action', label: 'Open', href: '/open', target: '_blank', rel: 'noopener noreferrer', role: 'button',
    className: 'btn-primary', dir: 'ltr', rev: 'r42', revision: 'r43', version: '1.0', token: 'tok_secret_123',
    secret: 'hush' }, 'Open (/open)');
  says({ type: 'form', title: 'Survey', questions: [{ label: 'Email', autocomplete: 'email', inputMode: 'email',
    pattern: '.+@.+', _key: 'q1' }], submit: { label: 'Send', href: '/send', target: '_self' } },
  'Survey\nEmail\nSend (/send)');
  says({ type: 'figure', src: '/a.png', alt: 'Amber', loading: 'lazy', decoding: 'async' }, 'Amber\n/a.png');
});

test('technical keys on the pieces of a sentence don’t break it up', () => {
  says({ type: 'paragraph', content: [{ type: 'text', _key: 'a', text: 'See ' },
    { type: 'link', _key: 'b', href: '/map', target: '_blank', rel: 'noopener',
      children: [{ type: 'text', text: 'the map' }] },
  { type: 'text', text: ' now' }] },
  'See the map (/map) now');
});

test('an embed’s address and a role or a version in a plain row are the author’s own', () => {
  says({ type: 'embed', target: '/film', title: 'Amber' }, 'Amber\n/film');
  says({ type: 'table', rows: [{ name: 'Ada', role: 'Lead', version: 'Second' }] }, 'Ada\nLead\nSecond');
});

test('a document’s own technical fields stay behind', () => {
  const section = page(OTHER), saved = /** @type {any} */ ({ rev: '1', section, values: { _rev: 'a', lead: 'Old' } });
  assert.equal(unsavedWords({ section, values: { _rev: 'b', _updatedAt: '2026', token: 'tok_1',
    lead: { _type: 'person', name: 'Ada', role: 'Editor' } } }, saved).text, 'lead.name: Ada\nlead.role: Editor');
});

test('a sentence that starts with “Data:” is no picture', () => {
  for (const text of ['Data:1/2 of the team arrived.', 'Data:Q1/Q2 revenue rose 12%.', 'Data:yes; we agree.',
    'data:foo/bar is our namespace prefix', 'Data:1/2, no more, arrived.', 'Our data:north/south, east/west'])
    says({ type: 'paragraph', text }, text);
  for (const data of ['data:image/png;base64,AAAA', 'data:image/svg+xml,<svg a="b" />',
    'data:image/svg+xml;utf8, <svg a="b" />', 'DATA:image/svg+xml;charset=utf-8,%3Csvg%3E'])
    assert.deepEqual(copy({ type: 'figure', src: data, alt: 'Amber' }), { text: 'Amber', picture: true }, data);
});

test('words inside something the walk doesn’t know are taken', () => {
  const href = 'https://example.org/t';
  const paragraph = (/** @type {any[]} */ ...content) => ({ type: 'paragraph', content });
  for (const type of ['text', 'code'])
    says({ type: 'columns', columns: [{ blocks: [{ type, content: rich('InsideText', href) }] }] },
      `InsideText softly (${href})`);
  says(paragraph({ type: 'link', href, children: [{ type: 'mention', label: 'Ada' }] }), `Ada\n${href}`);
  says(paragraph({ type: 'link', attrs: { href, target: '_blank', class: 'a' }, children: [{ type: 'mention',
    attrs: { id: 'u1', label: 'Ada' } }] }), `Ada\n${href}`);
  says(paragraph({ type: 'em', children: [{ type: 'chip', label: 'Badge' }] }), 'Badge');
  says(paragraph({ type: 'em', children: [{ type: 'strong', children: [{ type: 'chip', label: 'Badge' }] }] }),
    'Badge');
  says({ type: 'paragraph', content: { runs: [{ text: 'By ' }, { type: 'chip', label: 'Badge' }] } }, 'By\nBadge');
});

test('words that say a value is missing are never copied, and nothing behind a field is', () => {
  const field = (/** @type {string} */ name, /** @type {string} */ title, /** @type {string} */ type) =>
    ({ name, title, type });
  const cta = { fields: [field('cta', 'CTA', 'url')], values: {} };
  const action = { type: 'action', label: 'Sample', href: '/old' };
  // The block's own address isn't the field's: it stays.
  for (const name of ['cta', 'gone']) says({ ...action, binding: { field: name, mode: 'text' } }, '/old', cta);
  says({ ...action, binding: { field: 'cta', mode: 'link' } }, 'Unchanged', cta);
  says({ type: 'heading', heading: 'Sample', label: 'Hero', binding: { field: 'cta', mode: 'text' } }, 'Unchanged',
    cta);
  const hero = (values = {}) => ({ fields: [field('hero', 'Hero', 'image')], values });
  const binding = { field: 'hero', mode: 'media' }, child = { src: '/old.png', alt: 'OldChildAlt' };
  says({ type: 'figure', child, caption: 'Cap', binding }, 'LiveAlt\n/new.png\nCap',
    hero({ hero: { src: '/new.png', alt: 'LiveAlt' } }));
  says({ type: 'figure', child, caption: 'Cap', binding }, 'Cap', hero());
  says({ type: 'embed', target: '/film', caption: 'Cap', binding }, '/new\nCap', hero({ hero: '/new' }));
  for (const type of ['media', 'video', 'embed'])
    says({ type, ...child, poster: '/p.png', caption: 'Cap', binding }, 'Cap', hero());
});
