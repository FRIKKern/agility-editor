// What Copy my edit takes of a picture, of a block that is filled from a document field, and of the fields themselves.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyOf as copy, HREF, OTHER, page, rich } from '../../test-support/unsaved-copy.mjs';
import { unsavedWords } from './unsaved-words.js';

const DATA = 'data:image/png;base64,AAAA';

test('only the picture goes, even with spaces in it or more than one on the line', () => {
  const svg = 'data:image/svg+xml;utf8, <svg a="b">\n<path d="M1 2"/>\n</svg>';
  for (const [text, words] of [
    [DATA + ' Keep this sentence.', 'Keep this sentence.'],
    [DATA + '\nKeep\nthis too.', 'Keep\nthis too.'],
    [DATA + '\r\nYQ==\r\nLast line.', 'Last line.'],
    ['Before (' + DATA + '), then ' + svg + ' after.', 'Before (), then  after.'],
    ['data:image/svg+xml,<svg a="b" />Next\n' + DATA + ' end.', 'Next\n end.'],
    ['data:image/svg+xml,<svg>\nUnfinished.', 'Unfinished.'],
    ['DATA:image/svg+xml,%3Csvg%3E More.', 'More.'],
  ]) assert.deepEqual(copy({ type: 'paragraph', text }), { text: words, picture: true }, text);
});

test('the whole encoded SVG is left out, and changing its shape counts as a new picture', () => {
  const svg = "data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3e"
    + "%3cpath d='M1 2'/%3e%3c/svg%3e";
  const figure = (src = svg) => page({ id: 'x', type: 'figure', alt: 'Shape', src });
  const saved = /** @type {any} */ ({ rev: '1', section: figure() });
  assert.deepEqual(unsavedWords({ section: figure(svg.replace('M1', 'M3')) }, saved),
    { text: 'Shape', picture: true });
  const upper = "data:image/svg+xml,%3Csvg%20width='16'%3E%3Cpath%20d='M1%202'/%3E%3C%2Fsvg%3E";
  const text = 'Before (' + svg + ') between ' + upper + 'after.';
  assert.deepEqual(copy({ type: 'paragraph', text }), { text: 'Before () between after.', picture: true });
});

test('an unfinished encoded SVG leaves the words up to the next picture alone', () => {
  const next = "data:image/svg+xml,%3csvg a='b'%3e%3c/svg%3e";
  for (const start of ['%3Csvg%3E', '%3csvg\n']) {
    const text = 'data:image/svg+xml,' + start + 'Keep if 3 > 2.\nAnd this ' + next + ' too.';
    assert.deepEqual(copy({ type: 'paragraph', text }), { text: 'Keep if 3 > 2.\nAnd this  too.', picture: true });
  }
});

test('a declaration or a comment before the SVG is part of the picture', () => {
  for (const prefix of ['<?xml version="1.0"?>', '<!-- Shape -->']) {
    const text = 'data:image/svg+xml,' + prefix + '\n<svg width="1"/>After.';
    assert.deepEqual(copy({ type: 'paragraph', text }), { text: 'After.', picture: true });
  }
});

test('a sum after base64 stays in the copy, even if it looks like a padded ending', () => {
  for (const data of [DATA, DATA + 'A'.repeat(60), DATA + 'A'.repeat(72)]) {
    for (const words of ['Sum= 5', 'Sum=\n5']) {
      const text = 'Before ' + data + '\n' + words;
      assert.deepEqual(copy({ type: 'paragraph', text }), { text: 'Before \n' + words, picture: true });
    }
  }
});

test('base64 wrapped over several full lines ends before the next words', () => {
  for (const width of [64, 76]) {
    const line = 'AQID'.repeat(width / 4);
    const data = 'data:image/png;base64,' + (line + '\r\n').repeat(3);
    for (const last of ['', 'YQ==\r\n', 'YWI=\r\n']) {
      const text = data + last + 'Keep\nthis line.';
      assert.deepEqual(copy({ type: 'paragraph', text }), { text: 'Keep\nthis line.', picture: true });
    }
  }
});

test('changing words beside a saved picture does not make it a new picture', () => {
  const action = (href = '') => page({ id: 'x', type: 'action', label: 'Read', href });
  const saved = /** @type {any} */ ({ rev: '1', section: action(DATA) });
  assert.deepEqual(unsavedWords({ section: action(DATA + '\nMore') }, saved),
    { text: 'Read (More)', picture: false });
  assert.deepEqual(unsavedWords({ section: action('data:image/png;base64,YQ== More') }, saved),
    { text: 'Read (More)', picture: true });
  assert.deepEqual(unsavedWords({ section: saved.section, values: { note: DATA + ' New note' } }, saved),
    { text: 'note: New note', picture: false });
});

test('a megabyte of unfinished addresses after a picture is still the author’s text', () => {
  const words = 'data:image/png;'.repeat(70000);
  const { text, picture } = copy({ type: 'paragraph', text: DATA + '\n' + words });
  assert.equal(text.length, words.length);
  assert.ok(text === words && picture);
});

test('picture data never reaches the clipboard, wherever it stands, and is said to be missing', () => {
  const picture = { type: 'figure', src: DATA, alt: 'Amber' }, item = { src: DATA, alt: 'Amber' };
  for (const block of [picture, { type: 'figure', content: DATA, alt: 'Amber' }, { type: 'figure', child: item },
    { type: 'gallery', items: [item] }, { type: 'card', media: item }, { type: 'hero', slots: { media: item } },
    { type: 'columns', columns: [{ blocks: [{ id: 'c', ...picture }] }] },
    { type: 'steps', steps: [{ blocks: [{ id: 'c', ...picture }] }] },
    { type: 'tabs', tabs: [{ blocks: [{ id: 'c', ...picture }] }] },
    { type: 'mystery', newer: DATA, title: 'Amber' }, { type: 'action', label: 'Amber', href: DATA },
    { type: 'paragraph', text: `Amber ${DATA}` }]) {
    assert.deepEqual(copy(block), { text: 'Amber', picture: true }, JSON.stringify(block));
  }
  const saved = /** @type {any} */ ({ rev: '1', section: page({ id: 'x', ...picture }) });
  assert.deepEqual(unsavedWords({ section: page({ id: 'x', ...picture, alt: 'Birch' }) }, saved),
    { text: 'Birch', picture: false }, 'a picture that was there before is not a part of the edit');
});

test('a block filled from a field gives what is shown, never the words behind it', () => {
  const fields = [{ name: 'lead', title: 'Lead', type: 'text' }];
  const bound = (/** @type {any} */ block, /** @type {any} */ value) =>
    copy({ ...block, binding: { field: 'lead', ...block.binding } }, { fields, values: { lead: value } }).text;
  const sample = { type: 'paragraph', text: 'Sample' };
  assert.equal(bound(sample, 'Live'), 'Live');
  assert.equal(bound(sample, rich('Live', HREF)), `Live softly (${HREF})`);
  assert.equal(bound({ ...sample, binding: { fallback: 'Instead' } }, undefined), 'Instead');
  assert.equal(bound({ type: 'heading', heading: 'Sample', label: 'Hero', binding: { mode: 'text' } }, 'Live'), 'Live');
  assert.equal(bound({ type: 'callout', title: 'Mine', slots: { body: 'Sample' }, binding: { mode: 'rich' } },
    rich('Live')), 'Mine\nLive softly');
  assert.equal(bound({ type: 'figure', src: '/old.png', alt: 'Sample', caption: 'Mine', binding: { mode: 'media' } },
    { src: '/new.png', alt: 'Live' }), 'Live\n/new.png\nMine');
  // With no value nothing of it is shown, so there is nothing of it to copy: the page's other words are.
  assert.equal(bound(sample, undefined), 'Unchanged');
});

test('a changed field comes in words, by its path, with a title or without one', () => {
  const field = (/** @type {string} */ name, title = '', type = 'text') => ({ name, title, type });
  const section = page({ id: 'x', type: 'paragraph', text: 'Stay' });
  const fields = [field('author.name', 'Author name'), field('lead', 'Lead', 'portableDoc'), field('count', 'Count'),
    field('hero', 'Hero photo', 'image'), field('plain'), field('old', 'Old'), field('gone', 'Gone')];
  const values = { author: { name: 'Bob', town: 'Oslo' }, lead: rich('Before'), count: 2, hero: '/old.png',
    title: 'Old', old: 'Same', gone: 'Away', live: false };
  const saved = /** @type {any} */ ({ rev: '1', section, fields, values });
  const now = (/** @type {object} */ more, list = fields) =>
    unsavedWords({ section, fields: list, values: { ...values, ...more } }, saved);
  assert.deepEqual(now({ author: { name: 'Ada', town: 'Bergen' }, lead: rich('Amber', HREF), count: 3, title: 'New',
    plain: 'Birch', gone: '', live: true }, [...fields, field('extra', 'Added here')]), { picture: false,
    text: `Author name: Ada\nLead: Amber softly (${HREF})\nCount: 3\nplain: Birch\nAdded here:\nauthor.town: Bergen\n`
      + 'title: New\nlive: true' });
  assert.equal(now({ hero: { src: 'https://example.org/new.png', alt: 'Cedar' } }).text,
    'Hero photo: Cedar\nhttps://example.org/new.png');
  assert.equal(now({ sizes: [{ name: 'Ada', size: 'XL', kind: 'Wool' }] }).text, 'sizes: Ada\nXL\nWool');
  for (const hero of [DATA, { src: DATA, alt: 'Cedar' }]) {
    const { text, picture } = now({ hero });
    assert.deepEqual([text.includes('base64'), picture], [false, true]);
  }
  const both = unsavedWords({ section: page({ id: 'x', type: 'paragraph', text: 'Dogwood' }), fields,
    values: { ...values, count: 3 } }, saved);
  assert.equal(both.text, 'Dogwood\n\nCount: 3', 'the page’s own words come first');
});

test('a saved page without a section, or no saved page, is no reason to stop', () => {
  for (const saved of [undefined, { rev: '1' }])
    assert.equal(unsavedWords({ section: page(OTHER) }, /** @type {any} */ (saved)).text, 'Unchanged');
});
