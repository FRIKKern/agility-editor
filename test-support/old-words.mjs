// Blocks as older pages keep them, for old-words.test.mjs: each key a drawing reads words from, alone and with other
// words in a second key. `after` is what the block's keys hold when `words` have been written.
import { renderPageShape } from '../src/canvas/page-render.js';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { project } from '../src/chrome/tui-project.js';
import { readerState } from '../src/model/bound-display.js';

/** `own` is what is written; `unseen`: other words, or marks, are replaced, and the author is told.
 * @typedef {{ block: any, drawn: string, field: string, unseen: boolean,
 *   after: (words: string) => Record<string, unknown> }} Case */
/** Words the page doesn't draw, but another reader would. */
const LIST = [{ type: 'text', value: 'Hidden list' }];
const SAME = [{ type: 'text', value: 'Old words' }];
const MARKED = [{ type: 'text', value: 'Old ' }, { type: 'text', value: 'words', marks: [{ type: 'strong' }] }];
const IMAGE = { type: 'figure', id: 'b', src: 'https://example.org/a.png', alt: 'A boat' };
const run = (/** @type {string} */ value) => value ? [{ type: 'text', value }] : [];

/** @param {string} field @param {object} base @returns {(keys: any, own: string, more?: object) => Case} */
const make = (field, base) => (keys, own, more = {}) => ({ block: { ...base, id: 'b', ...keys }, field,
  drawn: 'Old words', unseen: Object.keys(more).some((key) => /Hidden|marks/.test(JSON.stringify(keys[key]))),
  after: (words) => ({ [own]: words, ...Object.fromEntries(
    Object.entries(more).map(([name, value]) => [name, value === run ? run(words) : value === '' ? '' : words])) }) });
const heading = make('heading', { type: 'heading', level: 2 }), paragraph = make('text', { type: 'paragraph' });
const quote = make('quote', { type: 'quote' }), caption = make('caption', IMAGE);
const button = make('label', { type: 'action', href: 'https://example.org' });
const OLD = 'Old words';

/** The words a block has, the field they are written to, and the older places written over.
 * @type {Record<string, Case>} */
export const CASES = {
  'heading in heading': heading({ heading: OLD }, 'heading'),
  'heading in text': heading({ text: OLD }, 'heading', { text: true }),
  'heading in content': heading({ content: OLD }, 'heading'),
  'heading in label': heading({ label: OLD }, 'heading', { label: true }),
  'heading in title': heading({ title: OLD }, 'heading', { title: true }),
  'heading in name': heading({ name: OLD }, 'heading', { name: true }),
  'heading in heading and text': heading({ heading: OLD, text: 'Hidden text' }, 'heading', { text: true }),
  'heading in heading and the same text': heading({ heading: OLD, text: OLD }, 'heading', { text: true }),
  'heading in heading and a list': heading({ heading: OLD, content: LIST }, 'heading', { content: run }),
  'heading in text and a list': heading({ text: OLD, content: LIST }, 'heading', { text: true, content: run }),
  'heading in text and the same list': heading({ text: OLD, content: SAME }, 'heading', { text: true, content: run }),
  'heading in text and the same list with marks':
    heading({ text: OLD, content: MARKED }, 'heading', { text: true, content: run }),
  'heading in all three': heading({ heading: OLD, text: 'Hidden text', content: LIST }, 'heading',
    { text: true, content: run }),
  'paragraph in text': paragraph({ text: OLD }, 'text'),
  'paragraph in content': paragraph({ content: OLD }, 'text'),
  'paragraph in label': paragraph({ label: OLD }, 'text', { label: true }),
  'paragraph in title': paragraph({ title: OLD }, 'text', { title: '' }),
  'paragraph in text and a list': paragraph({ text: OLD, content: LIST }, 'text', { content: run }),
  'paragraph in content, with a number in text': paragraph({ text: 5, content: OLD }, 'text'),
  'quote in text': quote({ text: OLD }, 'text'),
  'quote in content': quote({ content: OLD }, 'content'),
  'quote in label': quote({ label: OLD }, 'text', { label: true }),
  'quote in title': quote({ title: OLD }, 'text', { title: true }),
  'quote in content, with an empty text': quote({ text: '', content: OLD }, 'text'),
  'quote in text and a list': quote({ text: OLD, content: LIST }, 'text', { content: run }),
  'caption in caption': caption({ caption: OLD }, 'caption'),
  'caption in text': caption({ text: OLD }, 'caption'),
  'caption in caption and text': caption({ caption: OLD, text: 'Unread text' }, 'caption'),
  'caption from the picture’s name': caption({ label: OLD }, 'caption'),
  'button in label': button({ label: OLD }, 'label'),
  'button in text': button({ text: OLD }, 'text'),
  'button in title': button({ title: OLD }, 'label'),
  'button in heading': button({ heading: OLD }, 'label'),
  'button in text and label': button({ text: OLD, label: 'Hidden label' }, 'text', { label: true }),
};
CASES['paragraph in content, with a number in text'].unseen = true;
/** The words are only drawn in the panel's Body. */
export const BODIES = {
  'body in label': { ...make('body', { type: 'callout', tone: 'info' })({ label: OLD }, 'text', { label: true }) },
  'body in text and a list': { ...make('body', { type: 'callout' })({ text: OLD, content: LIST }, 'text',
    { content: run }) },
};
/** What main wrote before old words could be opened. @param {any} block @param {string} field @param {string} words */
export function mainWrote(block, field, words) {
  if (field === 'heading' || field === 'text' || field === 'caption') return { [field]: words };
  if (field === 'label') return { [typeof block.text === 'string' ? 'text' : 'label']: words };
  return { [block.text == null && typeof block.content === 'string' ? 'content' : 'text']: words };
}

/** Words that aren't plain text. @type {Record<string, any>} */
export const CLOSED = {
  'heading with a list': { type: 'heading', id: 'b', level: 2, content: LIST },
  'heading with a number': { type: 'heading', id: 'b', level: 2, heading: 5, text: 'Unread text' },
  'heading with an object': { type: 'heading', id: 'b', level: 2, text: { value: 'Words' } },
  'paragraph with a list': { type: 'paragraph', id: 'b', content: LIST },
  'paragraph with a number': { type: 'paragraph', id: 'b', text: 5 },
  'quote with a list': { type: 'quote', id: 'b', content: LIST },
  'caption with a number': { ...IMAGE, caption: 5 },
  'caption with an object': { ...IMAGE, text: { value: 'Words' } },
  'button with a list': { type: 'action', id: 'b', href: 'https://example.org', label: LIST },
};
const EMPTY = ['heading', 'text', 'content', 'label'].flatMap((key) => ['heading', 'paragraph', 'quote', 'action']
  .map((type) => ({ type, id: 'b', [key]: '' })).filter(({ type }) => key !== 'heading' || type === 'heading'));
export const ALL = [...Object.values(CASES).map(({ block }) => block), ...Object.values(CLOSED), ...EMPTY,
  { type: 'heading', id: 'b', level: 2, content: [] }];

/** @param {any[]} blocks */
export function pageWith(...blocks) {
  const all = [{ type: 'heading', id: 'top', level: 1, heading: 'Top' }, ...blocks,
    { type: 'paragraph', id: 'last', text: 'Last' }];
  const places = Object.fromEntries(all.map(({ id }, i) => [id, { area: [i + 1, 1, i + 2, 13] }]));
  return { id: 's', type: 'section', blocks: structuredClone(all), layout: { mode: 'place', relations: [],
    grid: { gap: 'token:gap.m', row: 'token:row.m' }, frames: { wide: { cols: 12, ref: true, places } } } };
}

/** What /live, Email and Terminal show of a page. @param {any} source @returns {Record<string, string>} */
export function shownBy(source) {
  const page = /** @type {any} */ ({ id: 'story', draft: true, rev: 'a', updatedAt: null, sections: [source],
    fields: [], values: {},
    readingOrder: source.blocks.map((/** @type {any} */ { id }) => id) });
  const { section, context, gaps } = readerState(source, [], {});
  const mail = inspectSection(section, context, section.blocks, gaps);
  const live = renderPageShape(page);
  if (live.status !== 200 || !mail.html) throw new Error(JSON.stringify([live, mail.findings]).slice(0, 900));
  return { live: live.html, email: mail.html,
    terminal: JSON.stringify(project(section, {}, []).blocks.map(({ label, detail }) => [label, detail])) };
}

/** The words Barkpark's own page shows of a block. @param {any} block */
export function barkparkShows({ type, label, caption, text, content }) {
  if (type === 'action') return typeof label === 'string' ? label : '';
  if (type === 'figure') return typeof caption === 'string' ? caption : '';
  if (Array.isArray(content) && content.length) return content.map(({ value }) => value).join('');
  return typeof text === 'string' ? text : '';
}
