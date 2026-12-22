// Copy my edit takes every word the author has written, whatever kind of block it stands in and whatever its field is
// called, and nothing they never wrote. What it can't take, a picture from the computer, it says.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { portableParagraph } from '../model/paragraph-runs.js';
import { TYPE_CONTRACTS } from '../model/type-contracts.js';
import { copyOf as copy, HREF, OTHER, page, rich } from '../../test-support/unsaved-copy.mjs';
import { unsavedText } from './unsaved-words.js';

const RICH = portableParagraph([{ text: 'Amber “<b>” & ' }, { text: 'birch', italic: true },
  { text: ' cedar', href: HREF }, { text: '.\ndogwood' }]);
const LINE = `Amber “<b>” & birch cedar (${HREF}).\ndogwood`;
/** Every block that can stand in another, and its copy. @type {[string, any, string][]} */ const INNER = [
  ['video', { type: 'video', title: 'Vid', caption: 'Vidcap' }, 'Vid\nVidcap'],
  ['a button readers don’t see', { type: 'action', label: 'Bad', href: 'www.col' }, 'Bad (www.col)'],
  ['a picture on the web', { type: 'figure', src: 'https://example.org/c.png', alt: 'Web' },
    'Web\nhttps://example.org/c.png'],
  ['a callout with a link', { type: 'callout', title: 'Call', content: rich('Go', HREF) },
    `Call\nGo softly (${HREF})`],
  ['a paragraph', { type: 'paragraph', content: RICH }, LINE],
];
const inside = INNER.map(([, block], i) => ({ id: `in${i}`, ...block }));
const INSIDE = INNER.map(([,, want]) => want).join('\n');

/** @type {[string, any, string][]} */ const KINDS = [...INNER,
  ['plain paragraph', { type: 'paragraph', text: 'Amber birch' }, 'Amber birch'],
  ['formatted paragraph in text', { type: 'paragraph', text: RICH }, LINE],
  ['two bold paragraphs', { type: 'paragraph', content: { blocks: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Amber', marks: [{ type: 'strong' }] }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'birch', marks: [{ type: 'link', href: HREF }] }] }] } },
  `Amber\nbirch (${HREF})`],
  ['stored as runs', { type: 'paragraph', content: [{ type: 'text', value: 'Amber ' }, { type: 'link', href: HREF,
    children: [{ type: 'text', value: 'bi' }, { type: 'em', children: [{ type: 'text', value: 'rch' }] }] }] },
  `Amber birch (${HREF})`],
  ['stored in runs', { type: 'paragraph', content: { runs: [{ text: 'Amber ' },
    { text: 'birch', marks: [{ type: 'link', href: HREF }] }] } }, `Amber birch (${HREF})`],
  ['heading', { type: 'heading', level: 2, heading: 'Amber', label: 'Hero', anchor: 'amber' }, 'Amber'],
  ['heading with only a name', { type: 'heading', label: 'Amber' }, 'Amber'],
  ['quote', { type: 'quote', text: rich('Amber'), attribution: 'Birch', cite: HREF }, `Amber softly\nBirch\n${HREF}`],
  ['a link that starts like another', { type: 'callout', title: 'Directions', content: portableParagraph([
    { text: 'See /map/south or ' }, { text: 'main map', href: '/map' }]) },
  'Directions\nSee /map/south or main map (/map)'],
  ['a link that is its own words', { type: 'paragraph',
    content: portableParagraph([{ text: HREF, italic: true, href: HREF }]) }, HREF],
  ['code inside', { type: 'columns', columns: [{ blocks: [{ type: 'code', code: 'let b', lang: 'js' }] }] }, 'let b'],
  ['runs with ids of their own', { type: 'paragraph', content: [{ type: 'text', id: 'r1', text: 'Amber' },
    { type: 'text', id: 'r2', text: 'birch', marks: [{ type: 'link', href: HREF }] }] }, `Amber\nbirch (${HREF})`],
  ['a run of a kind nobody knows', { type: 'paragraph', content: [{ type: 'text', text: 'Amber' },
    { type: 'mention', label: 'Birch' }] }, 'Amber\nBirch'],
  ['a table of named rows', { type: 'table', rows: [{ name: 'Amber', town: 'Birch' }] }, 'Amber\nBirch'],
  ['a picture whose name is its caption', { type: 'figure', src: '/a.png', alt: 'Amber', label: 'Birch' },
    'Birch\nAmber\n/a.png'],
  ['a sentence about data', { type: 'paragraph', text: 'Data: we counted, twice' }, 'Data: we counted, twice'],
  ['list', { type: 'list', items: ['Amber', { text: 'Birch', children: [{ type: 'list', items: [{
    content: rich('Cedar').blocks[0].content }] }] }] }, 'Amber\nBirch\nCedar softly'],
  ['picture in child', { type: 'figure', child: { src: 'https://example.org/child.png', alt: 'Amber' } },
    'Amber\nhttps://example.org/child.png'],
  ['picture with a refused address', { type: 'figure', src: 'ftp://example.org/a.png', alt: 'Amber', caption: 'Birch' },
    'Amber\nBirch\nftp://example.org/a.png'],
  ['button to this page', { type: 'action', label: 'Amber', href: '#s1' }, 'Amber'],
  ['form', { type: 'form', title: 'Amber', intro: 'Birch', questions: [{ label: 'Cedar', name: 'q1' }, {}],
    submit: { label: 'Dogwood', href: HREF } }, `Amber\nBirch\nCedar\nDogwood (${HREF})`],
  ['form without words of its own', { type: 'form', title: 'Amber', questions: [{}] }, 'Amber'],
  ['table with a title', { type: 'table', title: 'Amber', caption: 'Birch', head: ['Cedar'], rows: [['Dogwood', 7]] },
    'Amber\nCedar\nDogwood\n7\nBirch'],
  ['card', { type: 'card', title: 'Amber', text: 'Birch', action: { label: 'Cedar', href: '/map' } },
    'Amber\nBirch\nCedar (/map)'],
  ['hero', { type: 'hero', slots: { title: 'Amber', body: 'Birch', media: { src: '/a.png', alt: 'Cedar' },
    action: { label: 'Dogwood', href: '/map' } } }, 'Amber\nBirch\nCedar\n/a.png\nDogwood (/map)'],
  ['columns', { type: 'columns', title: 'Amber', columns: [{ blocks: inside }] }, `Amber\n${INSIDE}`],
  ['steps', { type: 'steps', steps: [{ title: 'Amber', blocks: inside }] }, `Amber\n${INSIDE}`],
  ['tabs without a name', { type: 'tabs', tabs: [{ blocks: inside }] }, INSIDE],
  ['expandable without a name', { type: 'expandable', blocks: inside }, INSIDE],
  ['toc', { type: 'toc', depth: 1, items: [{ text: 'Amber', level: 1 }, { text: 'Birch', level: 3 }] }, 'Amber\nBirch'],
  ['embed', { type: 'embed', target: HREF, title: 'Amber' }, `Amber\n${HREF}`],
  ['a kind nobody knows', { type: 'mystery', title: 'Amber', newer: { deep: ['Birch'] } }, 'Amber\nBirch'],
];
for (const [name, block, want] of KINDS) test(`${name}: every word and address, and nothing else`, () => {
  assert.deepEqual(copy(block), { text: want, picture: false });
  assert.equal(unsavedText(page({ id: 'x', ...block }, { ...OTHER, text: 'New' }), page(OTHER)), `${want}\n\nNew`,
    'several changes copy the whole page');
});

test('a word in any field of any kind of block is copied, unless the field is a known setting', () => {
  // Settings by name: what is left out is written down here, so that a new field is either copied or thought about.
  const settings = ['priority', 'size', 'style', 'tone', 'align', 'lang', 'emphasis', 'fit', 'crop', 'layout', 'kind',
    'spans'];
  /** @type {string[]} */ const lost = [];
  for (const { type, fields } of Object.values(TYPE_CONTRACTS)) {
    const block = /** @type {any} */ ({ type }), words = new Map();
    for (const path of [...fields, 'nobodyKnows']) {
      if (settings.includes(path)) continue;
      const word = `w${words.size}${type.replace('-', '')}${path.replace('.', '')}`, keys = path.split('.');
      words.set(word, path);
      if (keys.length > 1) block.slots = { ...block.slots, [keys[1]]: word };
      else block[path] = word;
    }
    const { text } = copy(block);
    for (const [word, path] of words) if (!text.includes(word)) lost.push(`${type}.${path}`);
  }
  // A name that is shown only when the block says nothing else.
  assert.deepEqual(lost, ['heading.label']);
});

test('every word is found in blocks inside blocks, however they are put together', () => {
  let seed = 7, count = 0;
  const roll = (/** @type {number} */ n) => (seed = (seed * 16807) % 2147483647) % n;
  const word = () => `w${++count}x`, run = () => [
    () => ({ type: 'text', text: word(), marks: [{ type: 'italic' }] }),
    () => ({ type: 'text', text: word(), marks: [{ type: 'link', href: `https://example.org/${word()}` }] }),
    () => ({ type: 'link', href: `/${word()}`, children: [{ type: 'mention', attrs: { label: word() } }] }),
    () => ({ type: 'em', children: [{ type: 'text', text: word() }, { type: 'chip', label: word() }] }),
    () => ({ type: 'text', content: { blocks: [{ type: 'paragraph', text: word() }] } })][roll(5)]();
  const text = () => roll(2) ? word() : { blocks: [{ type: 'paragraph', content: [run(), run()] }] };
  /** @param {number} depth @returns {any} */
  const block = (depth) => {
    const id = `b${roll(1e6)}`, blocks = () => depth ? [block(depth - 1), block(depth - 1)] : [];
    return [() => ({ id, type: 'paragraph', content: text() }),
      () => ({ id, type: 'quote', text: text(), cite: word() }),
      () => ({ id, type: 'columns', title: word(), columns: [{ blocks: blocks() }, { blocks: blocks() }] }),
      () => ({ id, type: 'tabs', tabs: [{ label: word(), blocks: blocks() }] }),
      () => ({ id, type: 'steps', steps: [{ title: word(), blocks: blocks() }] }),
      () => ({ id, type: 'table', caption: word(), rows: [[word(), text()]] }),
      () => ({ id, type: 'list', items: [word(), { content: [run(), run()],
        children: [{ type: 'list', items: [word()] }] }] }),
      () => ({ id, type: 'card', slots: { title: word(), action: { label: word(), href: `/${word()}` } } }),
      () => ({ id, type: 'hero', heading: word(), [word()]: word() })][roll(9)]();
  };
  for (let i = 0; i < 300; i++) {
    const one = block(3), copied = copy(one).text;
    const written = JSON.stringify(one).replace(/"w\d+x":/g, '').match(/w\d+x/g) ?? [];
    assert.deepEqual(written.filter((each) => copied.split(each).length !== 2), [], JSON.stringify(one).slice(0, 2000));
  }
});

test('a million letters come whole, with the word in italic', () => {
  const long = 'amber '.repeat(180000), content = portableParagraph([{ text: long }, { text: 'birch', italic: true }]);
  const { text } = copy({ type: 'paragraph', content });
  assert.equal(text.length, long.length + 5);
  assert.ok(text.endsWith('amber birch'));
});
