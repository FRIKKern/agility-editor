// The human name of a block's type, used as a fallback in editor labels and Terminal.
// Every built-in is taken at module load, so a page that later replaces the global Object, Object.hasOwn, a RegExp
// member or a String member names no type differently, and a type that is not a string is never turned into one:
// no toString or Symbol.toPrimitive runs, and a revoked proxy throws nothing.

const apply = Reflect.apply, hasOwn = Object.hasOwn, exec = RegExp.prototype.exec;
const lowerText = String.prototype.toLowerCase, upperText = String.prototype.toUpperCase;
const sliceText = String.prototype.slice;

/** A frozen null-prototype copy of `names`. @param {Record<string, string>} names @returns {Record<string, string>} */
function table(names) {
  const out = Object.create(null);
  for (const key of Object.keys(names)) out[key] = names[key];
  return Object.freeze(out);
}

const NAMES = table({
  action: 'Action', button: 'Button', callout: 'Callout', card: 'Card', cards: 'Cards', divider: 'Divider',
  embed: 'Embed', figure: 'Image', form: 'Form', heading: 'Heading', image: 'Image', link: 'Link', list: 'List',
  media: 'Media', paragraph: 'Paragraph', quote: 'Quote', table: 'Table', text: 'Text', video: 'Video',
  'api-endpoint': 'API endpoint', asciicast: 'Terminal recording', blockquote: 'Quote', 'code-tabs': 'Code tabs',
  diff: 'Code change', duel: 'Comparison', filetree: 'File tree', footnote: 'Footnotes', 'gauge-list': 'Gauges',
  ingress: 'Lead paragraph', lineage: 'Timeline', stage: 'Step', stat: 'Key figure',
  'stat-grid': 'Key figures', stats: 'Key figures', toc: 'Contents',
});

// A type of words: letters and digits, runs joined by one `-` or `_`. ASCII only, as `i` without `u` matches it.
const WORDS = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/i;

/** The human name of a block type: 'Paragraph', 'Image', 'List'; a type of words such as 'rich-text' as 'Rich text';
 * 'Block' for anything else. @param {unknown} type @returns {string} */
export function typeName(type) {
  if (typeof type !== 'string') return 'Block';
  if (apply(hasOwn, undefined, [NAMES, type])) return NAMES[type];
  if (apply(exec, WORDS, [type]) === null) return 'Block';
  let spaced = '';
  for (let at = 0; at < type.length; at += 1) {
    const char = type[at];
    spaced += char === '-' || char === '_' ? ' ' : char;
  }
  const words = apply(lowerText, spaced, []);
  return apply(upperText, words[0], []) + apply(sliceText, words, [1]);
}

// A document field's type as an author reads it; the schema's own word stays in the saved field list.
const FIELD_TYPES = table({
  string: 'Text', text: 'Long text', portableDoc: 'Rich text', image: 'Image', url: 'Link', boolean: 'Yes or no',
  number: 'Number',
});

/** The plain name of a field type: 'string' as 'Text', 'url' as 'Link'; any other type as it is.
 * @param {string} type @returns {string} */
export function fieldTypeName(type) {
  return typeof type === 'string' && apply(hasOwn, undefined, [FIELD_TYPES, type]) ? FIELD_TYPES[type] : type;
}
