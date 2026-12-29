// The two parts of an email say the same in the shapes below, each with a marker word and built as the Email preview
// builds it. A marker stands in both parts or in neither. In the named shapes one the page draws stands in both, or a
// finding says that the block's words are left out. An address after a link's words is the text part's way of carrying
// the link.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderPageShape } from '../src/canvas/page-render.js';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { readerState } from '../src/model/bound-display.js';

const SITE = 'https://plots.example/', PICTURE = `${SITE}a.png`, HREF = `${SITE}Willow`;
const MARKERS = /\b(?:Alder|Birch|Cedar|Damson|Elder|Fir|Hazel|Holly|Juniper|Larch|Maple|Oak|Pine|Rowan|Willow)\b/g;
/** @param {string} part @returns {string[]} */
const markers = (part) => [...new Set(part.match(MARKERS) ?? [])].sort();

const LEFT_OUT = /^(?:some words not sent in email|no text yet|not sent in email)$/;

/** @param {any} block */
const pageOf = (block) => ({ id: 's', type: 'section', blocks: [{ id: 'top', type: 'paragraph', text: 'Above' },
  { ...structuredClone(block), id: 'p' }], layout: { mode: 'place', relations: [],
  grid: { gap: 'token:gap.m', row: 'token:row.m' }, frames: { wide: { cols: 12, ref: true,
    places: { top: { area: [1, 1, 2, 13] }, p: { area: [2, 1, 3, 13] } } } } } });

/** The markers of each part, or undefined when there is no email, and whether a finding says that words are left out.
 * @param {any} block @param {any} [field] */
function parts(block, field) {
  const { section: shown, context, gaps } = readerState(pageOf(block), [], field === undefined ? {} : { story: field });
  const { fields } = context.schema;
  if (!fields.some(({ name }) => name === 'story')) fields.push({ name: 'story', title: 'Story', type: 'string' });
  const { html, envelope, findings } = inspectSection(shown, context, shown.blocks, gaps);
  const body = envelope?.multipart.plainText.body ?? '';
  const row = html.slice(html.indexOf('data-block-id="p"'));
  return html ? { html: markers(row), text: markers(body), body, row,
    told: findings.some(({ blockId, message }) => blockId === 'p' && LEFT_OUT.test(message)) } : undefined;
}

/** The markers a reader sees on the page, a picture's alt among them. @param {any} block */
function drawn(block) {
  const page = renderPageShape(/** @type {any} */ ({ id: 'x', draft: false, rev: '1', updatedAt: null, fields: [],
    sections: [pageOf(block)], readingOrder: ['top', 'p'] }));
  assert.equal(page.status, 200);
  return markers(/** @type {any} */ (page).html.replace(/<img [^>]*alt="([^"]*)"[^>]*>/g, ' $1 ')
    .replace(/<[^>]*>/g, ' '));
}

const alder = { type: 'text', text: 'Alder ' }, birch = { type: 'note', value: 'Birch' };
const cedar = { type: 'note', label: 'Cedar' }, story = { field: 'story' };
const paragraph = (/** @type {any[]} */ ...content) => ({ type: 'paragraph', content });

/** What a block has, the block, the markers both parts have, and its field's value.
 * @type {[string, any, string, any?][]} */
const SHAPES = [
  ['a callout, a piece with a value', { type: 'callout', content: [alder, birch] }, 'Alder'],
  ['a callout, a piece with a label', { type: 'callout', text: [alder, cedar] }, 'Alder'],
  ['a callout, a piece after a paragraph', { type: 'callout', content: [paragraph(alder), birch] }, 'Alder'],
  ['a callout, a picture among its words', { type: 'callout',
    content: [alder, { type: 'image', src: PICTURE, alt: 'Birch', caption: 'Cedar' }] }, 'Alder'],
  ['a callout, a card among its words', { type: 'callout',
    content: [alder, { type: 'card', title: 'Birch', body: 'Cedar' }] }, 'Alder'],
  ['a callout, a list among its words', { type: 'callout',
    content: [alder, { type: 'list', items: [{ text: 'Birch' }] }] }, 'Alder'],
  ['a callout, a piece with a heading', { type: 'callout', content: [alder, { type: 'note', heading: 'Birch' }] },
    'Alder Birch'],
  ['a piece straight in a list with a typed item', { type: 'list',
    items: [{ type: 'list-item', text: 'Alder' }, birch, cedar] }, 'Alder'],
  ['a typed list item, a piece with a value', { type: 'list', items: [{ type: 'list-item', content: [alder, birch] }] },
    'Alder'],
  ['a typed list item with a value beside its words', { type: 'list',
    items: [{ type: 'list-item', content: 'Alder', value: 'Birch' }] }, 'Alder'],
  ['a typed list item with a list in it', { type: 'list', items: [{ type: 'list-item', text: 'Alder',
    children: [{ type: 'list', items: [{ text: 'Birch' }] }] }] }, 'Alder Birch'],
  ['a typed list item with blocks beside its words', { type: 'list', items: [{ type: 'list-item', text: 'Alder',
    blocks: [{ type: 'paragraph', text: 'Birch' }] }] }, 'Alder'],
  ['a typed list item with blocks and no words', { type: 'list', items: ['Alder', { type: 'list-item',
    blocks: [{ type: 'paragraph', text: 'Birch' }, { type: 'list', items: ['Cedar'] }] }] }, 'Alder'],
  ['a quote, a piece whose text is null', { type: 'quote', content: [alder, { ...birch, text: null }] }, 'Alder'],
  ['a by-line, a piece whose text is null', { type: 'quote', text: 'Q',
    attribution: [alder, { ...cedar, text: null }] }, 'Alder'],
  ['a card title, a piece whose text is null', { type: 'cards', items: [{ title: [alder, { ...birch, text: null }] }] },
    'Alder'],
  ['a hero body, a piece whose text is null', { type: 'hero', title: 'T', body: [alder, { ...birch, text: null }] },
    'Alder'],
  ['a caption, a piece whose text is null', { type: 'image', src: PICTURE, alt: 'A',
    caption: [alder, { ...cedar, text: null }] }, 'Alder'],
  ['a button label, a piece whose text is null', { type: 'button', href: SITE,
    label: [alder, { ...cedar, text: null }] }, 'Alder'],
  ['a quote, a piece with content and a value', { type: 'quote', content: [{ ...birch, content: 'Alder' }] }, 'Alder'],
  ['a paragraph, a piece with text and an address', paragraph({ type: 'note', text: 'Alder', href: HREF }), 'Alder'],
  ['a paragraph, a marked piece that is no text', paragraph({ type: 'note', text: 'Alder',
    marks: [{ type: 'link', attrs: { href: HREF } }] }), 'Alder'],
  ['a paragraph, a piece with text and slots', paragraph({ type: 'note', text: 'Alder', slots: { title: 'Birch' } }),
    'Alder'],
  ['a paragraph, a picture with text', paragraph({ type: 'image', text: 'Alder', alt: 'Birch' }), 'Alder'],
  ['a paragraph, a list with text', paragraph({ type: 'list', text: 'Alder', items: [{ text: 'Birch' }] }), 'Alder'],
  ['a paragraph, a quote among its words', paragraph({ type: 'quote', text: 'Alder', attribution: 'Birch' }), 'Alder'],
  ['a paragraph, a piece with a field and text', paragraph({ type: 'note', text: 'Alder', binding: story }), 'Alder',
    'Birch'],
  ['a paragraph with content and a value', { type: 'paragraph', content: 'Alder', value: 'Birch' }, 'Alder'],
  ['a paragraph with content and children', { type: 'paragraph', content: 'Alder', children: ['Birch'] }, 'Alder'],
  ['a paragraph with a title in its slots', { type: 'paragraph', text: 'Alder', slots: { title: 'Birch' } }, 'Alder'],
  ['a rich text with content and runs', { type: 'rich-text', content: 'Alder', runs: ['Birch'] }, 'Alder'],
  ['a callout with content and inline', { type: 'callout', content: 'Alder', inline: 'Birch' }, 'Alder'],
  ['a quote with content and a value', { type: 'quote', content: 'Alder', value: 'Birch' }, 'Alder'],
  ['a heading with content and a value', { type: 'heading', content: 'Alder', value: 'Birch' }, 'Alder'],
  ['a callout with a title and a value', { type: 'callout', title: 'Alder', value: 'Birch' }, 'Alder'],
  ['a callout with a title and children', { type: 'callout', title: 'Alder', children: [birch] }, 'Alder'],
  ['a rich text with a title and children', { type: 'rich-text', title: 'Alder', children: ['Birch'] }, 'Alder'],
  ['a picture whose alt is a list', { type: 'image', src: PICTURE, alt: [birch], caption: 'Alder' }, 'Alder'],
  ['a picture with its alt in its content', { type: 'image', src: PICTURE,
    content: { alt: 'Birch', caption: 'Cedar' } }, ''],
  ['a picture field with a caption', { type: 'image', binding: story }, 'Alder',
    { src: PICTURE, alt: 'Alder', caption: 'Birch' }],
  ['a field with a picture among its words', { type: 'rich-text', binding: story }, 'Alder',
    { blocks: [{ type: 'image', text: 'Alder', alt: 'Birch' }] }],
  ['a paragraph with a title', { type: 'paragraph', title: 'Alder', text: 'Birch' }, 'Alder Birch'],
  ['an action with text and a label', { type: 'action', text: 'Alder', label: 'Birch', href: SITE }, 'Alder'],
];

for (const [name, block, both, field] of SHAPES) {
  test(`the text part says what the HTML part says: ${name}`, () => {
    const said = parts(block, field), want = both ? both.split(' ') : [];
    assert.ok(said, 'there is an email');
    assert.deepEqual(said.html, want, 'the HTML part');
    assert.deepEqual(said.text, want, 'the text part');
    const lost = field === undefined && !said.told ? drawn(block).filter((word) => !want.includes(word)) : [];
    assert.deepEqual(lost, [], 'words the page draws');
  });
}

/** Pieces, each of whose words has its own marker. @type {Record<string, any>} */
const PIECES = {
  'no type': { value: 'Birch', label: 'Cedar' }, 'a note': { type: 'note', value: 'Birch', label: 'Cedar',
    attrs: { id: 'Damson', label: 'Elder' } }, 'a note, text': { type: 'note', text: 'Birch', value: 'Cedar' },
  'a note, null text': { type: 'note', text: null, value: 'Birch', label: 'Cedar' },
  'text, value': { type: 'text', value: 'Birch' }, 'a note, runs': { type: 'note', runs: ['Birch'] },
  'a note, inline': { type: 'note', inline: ['Birch'] }, 'a note, children': { type: 'note', children: ['Birch'] },
  'a note, nested': { type: 'note', content: [birch, cedar] }, 'a note, heading': { type: 'note', heading: 'Birch' },
  'a note, parts': { type: 'note', items: [{ text: 'Birch' }], alt: 'Cedar', caption: 'Damson', title: 'Elder',
    href: HREF }, 'a note, slots': { type: 'note', slots: { title: 'Birch', body: 'Cedar' } },
  'a picture': { type: 'image', src: PICTURE, alt: 'Birch', caption: 'Cedar' },
  'an action': { type: 'action', label: 'Birch', href: SITE }, 'a link': { type: 'link', text: 'Birch', href: SITE },
  'a card': { type: 'card', title: 'Birch', body: 'Cedar', action: { label: 'Damson', href: SITE } },
  'a list': { type: 'list', items: [{ text: 'Birch' }] },
  'a quote': { type: 'quote', text: 'Birch', attribution: 'Cedar' },
  'a callout': { type: 'callout', title: 'Birch', text: 'Cedar' },
  'a form': { type: 'form', title: 'Birch', intro: 'Cedar' },
  'a section': { type: 'section', title: 'Birch', blocks: [paragraph({ type: 'text', text: 'Cedar' })] },
  'a field': { type: 'note', binding: { field: 'gone', fallback: 'Birch' } }, 'a paragraph': paragraph(alder, birch),
};
/** Places words can stand. @type {Record<string, (words: any[]) => any>} */
const PLACES = { __proto__: null };
for (const type of ['paragraph', 'rich-text', 'text', 'body', 'quote', 'callout', 'heading', 'link', 'button', 'action',
  'field-bound', 'list']) {
  for (const key of ['title', 'heading', 'text', 'content', 'label', 'value', 'inline', 'runs', 'children', 'blocks',
    'attribution', 'items']) {
    if ((type === 'button' || type === 'link') && key === 'content') continue;
    PLACES[`${type}.${key}`] = (words) => ({ type, href: SITE, ...(key !== 'text' && { title: 'Fir' }), [key]: words });
  }
  PLACES[`${type}.slots.body`] = (words) => ({ type, href: SITE, slots: { body: words } });
}
for (const key of ['title', 'heading', 'text', 'body', 'content', 'value', 'label']) {
  PLACES[`hero.${key}`] = (words) => ({ type: 'hero', [key]: words });
  PLACES[`cards.items.${key}`] = (words) => ({ type: 'cards', items: [{ title: 'T', [key]: words }] });
}
for (const key of ['alt', 'caption', 'text', 'label']) {
  PLACES[`image.${key}`] = (words) => ({ type: 'image', src: PICTURE, alt: 'A', [key]: words });
  PLACES[`figure.child.${key}`] = (words) => ({ type: 'figure', child: { src: PICTURE, alt: 'A', [key]: words } });
  PLACES[`hero.media.${key}`] = (words) => ({ type: 'hero', title: 'T',
    media: { src: PICTURE, alt: 'A', [key]: words } });
  PLACES[`hero.action.${key}`] = (words) => ({ type: 'hero', title: 'T',
    action: { href: SITE, label: 'G', [key]: words } });
}
for (const key of ['content', 'text', 'children', 'value', 'label']) {
  PLACES[`list.items[].${key}`] = (words) => ({ type: 'list', items: ['One', { [key]: words }] });
  PLACES[`list.items[] typed.${key}`] = (words) => ({ type: 'list',
    items: ['One', { type: 'list-item', [key]: words }] });
}

test('the text part says what the HTML part says: each of these pieces in each of these places', () => {
  /** @type {string[]} */ const differ = [];
  let emails = 0;
  for (const [place, block] of Object.entries(PLACES)) for (const [piece, value] of Object.entries(PIECES)) {
    for (const words of [[alder, value], [value]]) {
      const said = parts(block(words));
      if (!said) continue;
      emails++;
      if (`${said.html}` !== `${said.text}`) differ.push(`${place}, ${piece}: ${said.html} | ${said.text}`);
    }
  }
  assert.ok(emails > 4000, `${emails} emails`);
  assert.deepEqual(differ, []);
});

test('a field of each of these pieces says the same in both parts', () => {
  /** @type {string[]} */ const differ = [];
  let emails = 0;
  for (const type of ['paragraph', 'rich-text', 'callout', 'quote', 'field-bound']) {
    for (const [piece, value] of Object.entries(PIECES)) {
      const said = parts({ type, title: 'Fir', binding: story }, { blocks: [paragraph(alder), paragraph(value)] });
      if (!said) continue;
      emails++;
      if (`${said.html}` !== `${said.text}`) differ.push(`${type}, ${piece}: ${said.html} | ${said.text}`);
    }
  }
  assert.ok(emails > 20, `${emails} emails`);
  assert.deepEqual(differ, []);
});

/** Blocks as older pages keep them: the keys, and the marker the page draws of them.
 * @type {[Record<string, unknown>, string][]} */
const OLDER = [[{ label: 'Oak' }, 'Oak'], [{ name: 'Oak' }, 'Oak'], [{ heading: 'Oak' }, 'Oak'],
  [{ title: 'Oak' }, 'Oak'], [{ label: 'Oak', name: 'Pine' }, 'Oak'], [{ label: 'Oak', value: 'Pine' }, 'Oak'],
  [{ label: 'Pine', heading: 'Oak' }, 'Oak'], [{ text: null, label: 'Oak' }, 'Oak'],
  [{ title: ' ', label: 'Oak' }, 'Oak'],
  [{ text: 'Oak', label: 'Pine', value: 'Rowan' }, 'Oak'], [{ content: 'Oak', label: 'Pine', name: 'Rowan' }, 'Oak'],
  [{ text: null, content: null, name: 'Oak' }, 'Oak']];
/** Older blocks with more words than the page draws: the marker it draws comes with those Email had before.
 * @type {[string, Record<string, unknown>, string, string[]][]} */
const BESIDE = [];
for (const type of ['paragraph', 'rich-text', 'body', 'text']) {
  BESIDE.push([type, { title: 'Pine', label: 'Oak' }, 'Oak', ['Pine', 'Oak']],
    [type, { title: 'Pine', heading: 'Oak' }, 'Oak', ['Pine', 'Oak']],
    [type, { label: 'Oak', slots: { body: 'Pine' } }, 'Oak', ['Oak', 'Pine']],
    [type, { heading: 'Oak', slots: { body: 'Pine' } }, 'Oak', ['Oak', 'Pine']],
    [type, { heading: 'Oak', text: 'Pine' }, 'Oak', ['Oak', 'Pine']],
    [type, { heading: 'Oak', title: 'Maple', slots: { body: 'Pine' } }, 'Oak', ['Oak', 'Maple', 'Pine']],
    [type, { heading: 'Oak', text: 'Oak' }, 'Oak', ['Oak']], [type, { title: 'Oak', label: 'Oak' }, 'Oak', ['Oak']]);
}
BESIDE.push(['text', { title: 'Pine', value: 'Oak' }, 'Oak', ['Pine', 'Oak']],
  ['quote', { heading: 'Oak', slots: { body: 'Pine' } }, 'Oak', ['Oak']],
  ['quote', { heading: 'Oak', text: 'Pine' }, 'Oak', ['Oak', 'Pine']],
  ['quote', { title: 'Oak', attribution: 'Pine' }, 'Oak Pine', ['Oak', 'Pine']]);
for (const [type, keys, page, both] of BESIDE) {
  test(`both parts say what the page draws of a ${type} with ${Object.keys(keys).join(', ')}: ${both}`, () => {
    const block = { type, ...keys }, said = parts(block);
    assert.deepEqual(drawn(block), page.split(' '), 'the page');
    const row = said?.row.replace(/<[^>]*>/g, ' ');
    assert.deepEqual(row?.match(MARKERS), both, 'the HTML part');
    assert.deepEqual(body(block)?.match(MARKERS), both, 'the text part');
  });
}
for (const type of ['paragraph', 'rich-text', 'body', 'text']) {
  test(`both parts say what the page draws of an older ${type} block`, () => {
    // A text block's own value comes before its label.
    const cases = type === 'text' ? OLDER.filter(([{ value, text }]) => !value || text) : OLDER;
    for (const [keys, want] of /** @type {typeof OLDER} */ ([...cases, ...(type === 'text' ? [
      [{ value: 'Oak' }, 'Oak'], [{ value: 'Oak', label: 'Pine' }, 'Oak'], [{ value: 'Pine', heading: 'Oak' }, 'Oak'],
      [{ value: [{ type: 'text', text: 'Oak' }, birch, cedar] }, 'Oak']] : [])])) {
      const block = { type, ...keys }, said = parts(block), marks = [want], what = JSON.stringify(keys);
      assert.ok(said, what);
      assert.deepEqual(drawn(block), marks, `the page, ${what}`);
      assert.deepEqual(said.html, marks, `the HTML part, ${what}`);
      assert.deepEqual(said.text, marks, `the text part, ${what}`);
    }
  });
}

test('a piece never says its value or label where a paragraph has no other words', () => {
  const said = parts({ type: 'paragraph', content: [birch, cedar], label: 'Pine' }) ?? { html: [], text: [] };
  assert.deepEqual([said.html, said.text], [[], []]);
});

/** The text part of a block. @param {any} block */
const body = (block) => parts(block)?.body.split('Above\n\n').pop()?.trim();
const link = { type: 'text', text: 'Alder', marks: [{ type: 'link', attrs: { href: HREF } }] };

test('a link keeps its address in the text part', () => {
  assert.equal(body(paragraph(link)), `Alder (${HREF})`);
  assert.equal(body({ type: 'quote', content: [{ type: 'link', text: 'Alder', href: HREF }] }), `Alder (${HREF})`);
  assert.equal(body({ type: 'callout', content: [link] }), `Alder (${HREF})`);
  assert.equal(body({ type: 'button', label: 'Alder', href: HREF }), `Alder (${HREF})`);
  assert.equal(body({ type: 'image', src: PICTURE, alt: 'Alder', caption: 'Birch' }), '[Image: Alder]\nBirch');
});

test('a link in a typed list item keeps its address in the text part, also in a nested list', () => {
  const items = [{ type: 'list-item', text: [link] }, { type: 'list-item', content: [{ type: 'text', text: 'See ' },
    link, { type: 'text', text: ' now' }] }, { type: 'link', text: 'Alder', href: HREF }];
  assert.equal(body({ type: 'list', items }), `• Alder (${HREF})\n• See Alder (${HREF}) now\n• Alder (${HREF})`);
  assert.equal(body({ type: 'list', items: [{ text: 'One', children: [{ type: 'list', items: items.slice(0, 1) }] }] }),
    `• One\n  ◦ Alder (${HREF})`);
});

test('a list keeps every item\'s words, marker, number, box and nested list when one item holds blocks', () => {
  const held = { type: 'list-item', text: 'Own', checked: true, blocks: [paragraph('Inner'), paragraph('Last')] };
  const nested = { text: 'One', children: [{ type: 'list', items: ['Under', { text: 'Too',
    children: [{ type: 'list', ordered: true, items: ['Deep'] }] }] }] };
  assert.equal(body({ type: 'list', ordered: true, start: 3, items: [nested, held, 'Three'] }),
    '3. One\n  ◦ Under\n  ◦ Too\n    1. Deep\n4. Own\n5. Three');
  assert.equal(body({ type: 'list', task: true, items: [{ text: 'One', checked: true }, held, 'Three'] }),
    '☑ One\n☑ Own\n☐ Three');
  assert.equal(body({ type: 'list', items: [nested, held] }),
    '• One\n  ◦ Under\n  ◦ Too\n    1. Deep\n• Own');
});

test('a card says its own words, picture and action, as the HTML does, and no field\'s', () => {
  const said = parts({ type: 'cards', items: [{ title: 'Alder', binding: story,
    media: { src: PICTURE, alt: 'Birch', binding: story }, action: { label: 'Cedar', href: SITE, binding: story } }] },
  'Damson');
  assert.deepEqual([said?.html, said?.text], [['Alder', 'Birch', 'Cedar'], ['Alder', 'Birch', 'Cedar']]);
});
