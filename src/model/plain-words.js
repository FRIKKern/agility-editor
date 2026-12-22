// Which words each block type has, in the order PortableDoc's own HTML shows them, for Web, where it does not draw
// the type itself (plain-block.js). It gets a block's content fields alone (content-fields.js) and reads each,
// word for word.
import { contentIn, isKnown, isOrdered, isOther, plainType } from './content-fields.js';
import { isList } from './own-data.js';
import { newOut, readItems, Walk } from './plain-read.js';
import { isInline, isWeb, joined, listed, matches, names, push, recordOf, rowsOf } from './plain-tools.js';

/** @typedef {import('./plain-read.js').Data} Data */
/** @typedef {import('./plain-read.js').Read} Read */

const isWhole = Number.isSafeInteger;
/** The types that are all words, so their plain lines leave nothing out. */
const PROSE = names(['paragraph', 'heading', 'ingress', 'eyebrow', 'pullquote', 'rich-text', 'text', 'body', 'quote',
  'blockquote', 'note', 'notes', 'footnote', 'callout', 'byline', 'card', 'cards', 'action', 'link', 'button', 'list',
  'code', 'code-tabs', 'section', 'columns', 'tabs', 'expandable', 'steps', 'toc', 'figure', 'image', 'filetree',
  'terminal', 'divider', 'custom', 'field-bound', 'hero', 'form', 'doc', 'list-item', 'listItem', 'h1', 'h2', 'h3',
  'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'bullet-list', 'numbered_list', 'ordered-list',
  'orderedList']);

/** The first field that holds something, as `text` and `content` name one thing. @param {Data} d
 * @param {readonly string[]} keys */
function first(d, keys) {
  for (let i = 0; i < keys.length; i++) if (d[keys[i]] != null && d[keys[i]] !== '') return d[keys[i]];
}
const WORDS = ['text', 'content', 'value', 'heading', 'label', 'title', 'name', 'header'];
/** @param {Data} d */
const own = (d) => first(d, WORDS);
/** @param {Data} d */
const inside = (d) => d.blocks ?? d.children ?? d.content;
/** @param {Data} d */
const slotsOf = (d) => recordOf(d.slots) ?? { __proto__: null };

/** @type {Read} */
const prose = (d, w) => w.many(own(d));
/** @type {Read} */
function quote(d, w) {
  prose(d, w);
  w.line(d.attribution, '— ');
  if (d.cite !== d.attribution) w.line(d.cite, '— ');
}
/** @type {Read} */
function note(d, w) {
  const { label, lead, body } = slotsOf(d), text = first(d, ['text', 'content', 'value', 'heading']);
  w.say(joined([w.words(d.label ?? label), w.text([d.lead ?? lead, text], ' – ')], ': '));
  w.many(body);
}
/** PortableDoc keeps a callout's later blocks in `slots.body`. @type {Read} */
function callout(d, w) {
  const text = d.text ?? d.content, { body } = slotsOf(d);
  w.line(d.title);
  w.many(text);
  if (text == null || typeof body !== 'string') w.many(body);
}
/** @type {Read} */
function card(d, w) {
  const slots = slotsOf(d), media = d.media ?? slots.media;
  w.many(d.heading ?? d.title ?? slots.title);
  w.many(d.text ?? d.body ?? d.content ?? slots.body);
  if (media) isOther(media) ? w.block(media) : picture(recordOf(media) ?? { src: media }, w);
  w.many(d.action ?? slots.action);
}
/** @type {Read} */
const action = (d, w) => w.link(w.words(d.text ?? d.label ?? d.title ?? d.children), d.href);
/** A picture, film or embed: its words, and that there was more to see. @type {Read} */
function picture(d, w) {
  const child = contentIn(d.child, w.out) ?? { __proto__: null };
  const content = contentIn(d.content, w.out) ?? { __proto__: null };
  if (d.src ?? child.src ?? content.src ?? d.target ?? d.poster) w.out.lossy = true;
  const alt = w.words(d.alt ?? child.alt ?? content.alt);
  if (alt) w.line(`Image: ${alt}`);
  else if (child.type && child.type !== 'image' && child.type !== 'figure') w.block(d.child);
  w.line(d.title);
  w.line(d.caption ?? child.caption ?? content.caption);
}
/** @type {Read} */
function list(d, w) {
  const start = isWhole(d.start) ? d.start : 1, ordered = d.ordered === true || isOrdered(d.type);
  readItems(w.out, d.items ?? d.content, (item, i) => {
    const r = recordOf(item);
    w.line(r && !isInline(r.type) ? first(r, WORDS) : item, ordered ? `${i + start}. ` : '• ');
    if (!r) return;
    if (isList(r.items)) w.block({ type: 'list', items: r.items, ordered: r.ordered });
    if (!isInline(r.type)) w.many(r.children);
  });
  if (!isList(d.content)) w.many(d.text ?? (d.items ? d.content : undefined));
}
/** @param {unknown} row @param {Walk} w */
function rowLine(row, w) {
  let text = '', words = false;
  readItems(w.out, isList(row) ? row : recordOf(row)?.cells, (item, i) => {
    const r = recordOf(item), cell = w.words(r?.header ?? item);
    text += (i ? ' | ' : '') + cell;
    words ||= cell !== '';
  });
  if (words) w.say(text);
}
/** @type {Read} */
function table(d, w) {
  w.line(d.title ?? d.caption);
  const holds = (/** @type {unknown} */ row) => isList(row) || recordOf(row);
  rowLine(holds(d.head) ? d.head : holds(d.header) ? d.header : d.columns, w);
  readItems(w.out, d.rows ?? recordOf(d.content)?.rows, (row) => rowLine(row, w));
}
/** Where all of a block's figures are from. @type {Read} */
function sources(d, w) {
  w.source(d.source);
  if (d.sourceDefault !== d.source) w.source(d.sourceDefault);
}
/** @type {Read} */
function stat(d, w) {
  w.say(joined([w.text([d.value, d.denom], ' / '), w.words(d.unit)], ' '));
  w.line(d.label);
  w.many(d.body);
  w.source(d.source);
}
/** @type {Read} */
function stage(d, w) {
  const text = w.text([d.title, d.detail], ', '), from = d.source;
  // `queue.ex:42` says where to look, so it stands as it is written, whatever it looks like.
  const web = isWeb(from), at = web || from === true ? '' : w.words(from);
  w.say(joined([w.words(d.kind), text && at ? `${text} (${at})` : text || at], ': '));
  if (web) w.source(from);
}
/** @type {Read} */
function duel(d, w) {
  w.line(d.title);
  w.each(d.rows, (row) => {
    const delta = w.words(row.delta), label = w.words(row.label);
    const sides = [w.text([d.legendA, row.valueA], ' '), w.text([d.legendB, row.valueB], ' ')];
    w.say(joined([delta ? `${label} (${delta})` : label, joined(sides, ', ')], ': '));
    w.source(row.source);
  });
  sources(d, w);
}
/** @type {Read} */
function chart(d, w) {
  w.line(d.title);
  w.line(d.caption);
  /** @type {unknown[]} */ const at = [];
  readItems(w.out, recordOf(d.axes)?.xLabels, (label) => push(at, label));
  w.each(d.series, (row) => {
    let said = '';
    readItems(w.out, row.points, (point, i) => {
      const text = w.text([i < at.length ? at[i] : '', recordOf(point)?.y ?? point], ' ');
      if (text) said += (said ? ', ' : '') + text;
    });
    w.say(joined([w.words(row.label), said], ': '));
  });
}
const GIT = /^(?:diff --git |index [\da-f]+\.\.|--- |\+\+\+ )/;
/** The changed lines without git's own header. @type {Read} */
function diff(d, w) {
  w.line(d.file);
  const rows = rowsOf(w.within(d.diff));
  let text = '';
  for (let i = 0; i < rows.length; i++) if (!matches(GIT, rows[i])) text += (text ? '\n' : '') + rows[i];
  w.line(text);
}
/** @type {Read} */
function endpoint(d, w) {
  w.join([d.method, d.path], ' ');
  w.many(d.summary ?? d.description);
  w.each(d.params, (row) => w.say(joined([w.words(row.name),
    w.text([row.in, row.type, row.required === true ? 'required' : '', row.description], ', ')], ': ')));
}
/** @type {Read} */
function moment(d, w) {
  w.line(d.overline);
  w.line(d.title);
  w.join([d.value, d.unit], ' ');
  w.many(d.body);
  w.source(d.source);
}
/** A title, a list read row by row, and a caption. @param {string} key @param {Read} read @returns {Read} */
const rows = (key, read) => (d, w) => {
  w.line(d.title);
  w.each(d[key] ?? d.items, read);
  w.line(d.caption);
  sources(d, w);
};
/** @type {Read} */
const item = (d, w) => w.many(d.text ?? d.value ?? d.label ?? inside(d));
/** The fields named, in order, each a line or blocks. @param {string[]} keys @returns {Read} */
const parts = (keys) => (d, w) => {
  for (let i = 0; i < keys.length; i++) keys[i] === 'blocks' ? w.blocks(inside(d)) : w.many(d[keys[i]]);
};
/** @type {Read} */
function columns(d, w) {
  readItems(w.out, d.columns, (item) => {
    const column = recordOf(item);
    w.blocks(column ? inside(column) : item);
  });
}

/** @type {Read} */
function form(d, w) {
  w.line(d.title);
  w.many(d.intro ?? d.text ?? d.description);
  w.each(d.questions, (row) => {
    /** @type {string[]} */ const choices = [];
    readItems(w.out, row.options, (item) => push(choices, w.words(first(recordOf(item) ?? { text: item }, WORDS))));
    w.say(joined([w.words(row.prompt ?? row.label ?? row.question),
      w.words(row.value) || w.words(row.placeholder) || joined(choices, ' / ')], ': '));
  });
  w.many(recordOf(d.submit)?.label ?? d.submit);
}

/** @type {Readonly<Record<string, Read>>} */
const READ = Object.freeze(Object.assign(Object.create(null), {
  paragraph: prose, heading: prose, ingress: prose, eyebrow: prose, pullquote: prose, 'rich-text': prose, text: prose,
  body: prose, quote, blockquote: quote, note, notes: rows('items', note), footnote: rows('notes', prose), callout,
  byline(d, w) {
    /** @type {string[]} */ const parts = [];
    readItems(w.out, d.items, (item) => push(parts, w.words(item)));
    // Its text is a string by definition.
    if (typeof d.text === 'string') w.line(d.text);
    w.say(joined(parts, ' · '));
  },
  card, hero: card, action, link: action, button: action, list, table, columns, custom: prose, 'field-bound': prose,
  cards(d, w) {
    if (d.slots) card({ slots: d.slots }, w);
    w.each(d.items, card);
    w.many(d.text ?? d.content);
  },
  divider() {}, image: picture, figure: picture, video: picture, media: picture, asciicast: picture, embed: picture,
  audio: picture, gallery: rows('items', picture), section: parts(['title', 'heading', 'blocks']),
  terminal: parts(['title', 'blocks', 'footer']),
  toc: rows('items', prose), tabs: rows('tabs', parts(['label', 'title', 'blocks'])),
  doc: parts(['text', 'blocks']), 'list-item': item, listItem: item,
  expandable: parts(['summary', 'blocks']), steps: rows('steps', parts(['title', 'text', 'blocks'])),
  form, heatmap: parts(['title', 'caption']),
  stat, stats: rows('items', stat), 'stat-grid': rows('items', stat), stage, pipeline: rows('nodes', stage), duel,
  chart, diff, 'api-endpoint': endpoint, lineage: rows('nodes', moment),
  'bar-chart': rows('bars', (d, w) => w.join([d.label, d.value], ': ')),
  'gauge-list': rows('rows', (d, w) => w.say(joined([w.words(d.label), w.text([d.value, d.note], ', ')], ': '))),
  code: (d, w) => w.line(d.code ?? d.value ?? own(d)), equation: (d, w) => w.line(d.tex ?? own(d)),
  'code-tabs': rows('tabs', (d, w) => { w.line(d.label); w.line(first(d, ['code', 'text', 'content', 'value'])); }),
  diagram: (d, w) => { w.line(d.title); w.line(first(d, ['source', 'code', 'text', 'content'])); w.line(d.caption); },
  filetree: (d, w) => { w.line(d.title); w.line(first(d, ['text', 'content', 'value'])); w.line(d.legend); },
}));

/** How a type is read; undefined for one nobody knows. @param {string} type @returns {Read | undefined} */
const readOf = (type) => isKnown(type) ? READ[plainType(type)] : undefined;
/** @param {unknown} type */
export const isProse = (type) => listed(PROSE, type);

/** The types that keep more words of their own beside the ones a field fills. */
const BESIDE = names(['quote', 'blockquote', 'callout', 'note', 'custom']);
/** A block whose field has given it `words`: they stand once, in place of what was stored. A type with other words
 * of its own keeps those; any other type is those words. @param {Data} d @param {unknown} words @returns {Data} */
export function filled(d, words) {
  const { binding: _, content: __, ...rest } = d, text = typeof words === 'boolean' ? `${words}` : words;
  if (rest.slots) rest.slots = { ...recordOf(d.slots), body: undefined };
  return isKnown(d.type) && !listed(BESIDE, d.type)
    ? { ...(d.id !== undefined && { id: d.id }), type: 'paragraph', text } : { ...rest, text };
}

/** The block's words as lines of runs, in reading order. Never throws. `short`: enough for its name.
 * @param {unknown} block @param {boolean} [short] */
export function plainLines(block, short = false) {
  const out = newOut(short);
  new Walk({ read: readOf, prose: PROSE, filled }, out).block(block);
  return out;
}
