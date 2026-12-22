// Copy my edit takes every word the author has written, of every kind of block, formatted or not, and says what it
// can't take. Each word here is used once, so a missing one and one that comes twice are both seen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { portableParagraph } from '../model/paragraph-runs.js';
import { unsavedText, unsavedWords } from './unsaved-words.js';

const HREF = 'https://example.org/a?b=1&c=2';
const RICH = portableParagraph([{ text: 'Amber “<b>” & ' }, { text: 'birch', italic: true },
  { text: ' cedar', href: HREF }, { text: '.\ndogwood' }]);
const LINE = `Amber “<b>” & birch cedar (${HREF}).\ndogwood`;
const inner = (/** @type {string} */ text) => [{ id: 'in', type: 'paragraph', text }];
/** Name, block, and the copy. @type {[string, any, string][]} */ const KINDS = [
  ['paragraph', { type: 'paragraph', text: 'Amber birch' }, 'Amber birch'],
  ['formatted paragraph', { type: 'paragraph', content: RICH }, LINE],
  ['formatted paragraph in text', { type: 'paragraph', text: RICH }, LINE],
  ['bold, two paragraphs', { type: 'paragraph', content: { blocks: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Amber', marks: [{ type: 'strong' }] }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'birch', marks: [{ type: 'link', href: HREF }] }] }] } },
  `Amber birch\n${HREF}`],
  ['stored as runs', { type: 'paragraph', content: [{ type: 'text', value: 'Amber ' },
    { type: 'em', children: [{ type: 'text', value: 'birch' }] }] }, 'Amber birch'],
  ['heading', { type: 'heading', level: 2, heading: 'Amber' }, 'Amber'],
  ['quote', { type: 'quote', text: 'Amber', attribution: 'Birch' }, 'Amber\n— Birch'],
  ['formatted quote', { type: 'quote', text: portableParagraph([{ text: 'Amber ' }, { text: 'birch', italic: true }]),
    attribution: 'Cedar' }, 'Amber birch\n— Cedar'],
  ['callout', { type: 'callout', title: 'Amber', text: 'Birch' }, 'Amber\nBirch'],
  ['formatted callout', { type: 'callout', title: 'Elder', content: portableParagraph([{ text: 'Amber ' },
    { text: 'birch', href: HREF }]) }, `Elder\nAmber birch\n${HREF}`],
  ['list', { type: 'list', items: ['Amber', { text: 'Birch', children: [{ type: 'list', items: ['Cedar'] }] }] },
    'Amber\nBirch\nCedar'],
  ['formatted list', { type: 'list', items: [{ content: portableParagraph([{ text: 'Amber ' },
    { text: 'birch', italic: true }]).blocks[0].content }] }, 'Amber birch'],
  ['picture', { type: 'figure', src: '/media/a.png', alt: 'Amber', caption: 'Birch' }, 'Amber\nBirch'],
  ['button', { type: 'action', label: 'Amber', href: '/map' }, 'Amber (/map)'],
  ['button to this page', { type: 'action', label: 'Amber', href: '#s1' }, 'Amber'],
  ['button that readers don’t see', { type: 'action', label: 'Amber', href: 'www.birch' }, 'Amber\nwww.birch'],
  ['form', { type: 'form', title: 'Amber', intro: 'Birch', questions: [{ label: 'Cedar' }], submit: 'Dogwood' },
    'Amber\nBirch\nCedar\nDogwood'],
  ['table', { type: 'table', rows: [['Amber', 'Birch'], ['Cedar', 'Dogwood']] }, 'Amber\nBirch\nCedar\nDogwood'],
  ['cards', { type: 'cards', items: [{ title: 'Amber', text: 'Birch' }] }, 'Amber\nBirch'],
  ['card', { type: 'card', title: 'Amber', text: 'Birch', action: { label: 'Cedar', href: '/map' } },
    'Birch\nAmber\nCedar\n/map'],
  ['columns', { type: 'columns', columns: [{ blocks: inner('Amber') }] }, 'Amber'],
  ['steps', { type: 'steps', steps: [{ title: 'Amber', blocks: inner('Birch') }] }, 'Amber\nBirch'],
  ['tabs', { type: 'tabs', tabs: [{ label: 'Amber', blocks: inner('Birch') }] }, 'Amber\nBirch'],
  ['gallery', { type: 'gallery', items: [{ src: '/a.png', alt: 'Amber', caption: 'Birch' }], caption: 'Cedar' },
    'Amber\nBirch\nCedar'],
  ['video', { type: 'video', title: 'Amber', caption: 'Birch' }, 'Amber\nBirch'],
  ['a kind nobody knows', { type: 'mystery', title: 'Amber', text: 'Birch' }, 'Birch\nAmber'],
];
const page = (/** @type {any[]} */ ...blocks) => /** @type {any} */ ({ id: 's1', type: 'section', blocks });

for (const [name, block, want] of KINDS) test(`${name}: every word, a line for each part`, () => {
  const now = { id: 'x', ...block }, other = { id: 'y', type: 'paragraph', text: 'Unchanged words' };
  assert.equal(unsavedText(page(now, other), page({ id: 'x', type: 'paragraph', text: 'Old' }, other)), want);
  assert.equal(unsavedText(page(now, { ...other, text: 'New' }), page(other)), `${want}\n\nNew`,
    'several changes copy the whole page');
  const count = (/** @type {string} */ text) => ['amber', 'birch', 'cedar', 'dogwood', 'elder']
    .map((word) => text.toLowerCase().split(word).length - 1);
  assert.deepEqual(count(want), count(JSON.stringify(block)), 'each word the author wrote, once');
});

test('a million letters come whole, with the word in italic', () => {
  const long = 'amber '.repeat(180000), now = page({ id: 'x', type: 'paragraph',
    content: portableParagraph([{ text: long }, { text: 'birch', italic: true }]) });
  const text = unsavedText(now, page({ id: 'x', type: 'paragraph', text: 'Old' }));
  assert.equal(text.length, long.length + 5);
  assert.ok(text.endsWith('amber birch'));
});

test('a changed field comes in words, after its title, and not as data', () => {
  const block = { id: 'x', type: 'paragraph', text: '', binding: { field: 'lead' } };
  const field = (/** @type {string} */ name, /** @type {string} */ title, type = 'text') => ({ name, title, type });
  const fields = [field('lead', 'Lead', 'portableDoc'), field('count', 'Count', 'number'), field('old', 'Old')];
  const saved = /** @type {any} */ ({ rev: '1', section: page(block), fields,
    values: { lead: portableParagraph([{ text: 'Before' }]), count: 2, old: 'Same' } });
  const now = { section: page(block), fields: [...fields, field('new', 'Added here')],
    values: { ...saved.values, count: 3,
      lead: portableParagraph([{ text: 'Amber ' }, { text: 'birch', href: HREF }]) } };
  assert.deepEqual(unsavedWords(now, saved),
    { text: `Lead: Amber birch (${HREF})\nCount: 3\nAdded here:`, picture: false });
  const both = unsavedWords({ ...now, section: page({ id: 'x', type: 'paragraph', text: 'Cedar' }) }, saved);
  assert.equal(both.text.split('\n')[0], 'Cedar', 'the page’s own words come first');
});

test('a new picture gives its address, and one from the computer is said to be missing', () => {
  const picture = (/** @type {string} */ src) => page({ id: 'x', type: 'figure', src, alt: 'Amber' });
  const saved = /** @type {any} */ ({ rev: '1', section: picture('/media/a.png') });
  assert.deepEqual(unsavedWords({ section: picture('https://example.org/b.png') }, saved),
    { text: 'Amber\n\nhttps://example.org/b.png', picture: false });
  assert.deepEqual(unsavedWords({ section: picture('data:image/png;base64,AAAA') }, saved),
    { text: 'Amber', picture: true });
});
