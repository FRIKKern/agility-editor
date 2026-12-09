// The human name of a block's type, used as a fallback in editor labels and Terminal.

const NAMES = {
  action: 'Action', button: 'Button', callout: 'Callout', card: 'Card', cards: 'Cards', divider: 'Divider',
  embed: 'Embed', figure: 'Figure', form: 'Form', heading: 'Heading', image: 'Image', link: 'Link', list: 'List',
  media: 'Media', paragraph: 'Paragraph', quote: 'Quote', table: 'Table', text: 'Text', video: 'Video',
};

/** The human name of a block type: 'Paragraph', 'Figure', 'List'; a type of words such as 'rich-text' as 'Rich text';
 * 'Block' for anything else. @param {unknown} type @returns {string} */
export function typeName(type) {
  if (typeof type !== 'string') return 'Block';
  if (Object.hasOwn(NAMES, type)) return NAMES[type];
  const words = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/i.test(type) ? type.replace(/[-_]/g, ' ').toLowerCase() : '';
  return words ? words[0].toUpperCase() + words.slice(1) : 'Block';
}

// A document field's type as an author reads it; the schema's own word stays in the saved field list.
const FIELD_TYPES = {
  string: 'Text', text: 'Long text', portableDoc: 'Rich text', image: 'Image', url: 'Link', boolean: 'Yes or no',
  number: 'Number',
};

/** The plain name of a field type: 'string' as 'Text', 'url' as 'Link'; any other type as it is.
 * @param {string} type @returns {string} */
export function fieldTypeName(type) {
  return Object.hasOwn(FIELD_TYPES, type) ? FIELD_TYPES[type] : type;
}
