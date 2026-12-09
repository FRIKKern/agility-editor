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
