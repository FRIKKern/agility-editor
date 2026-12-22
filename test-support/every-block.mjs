// One block of every type Agility reads, each with words in the places its readers get them from, and nested where it
// can be.
const text = (/** @type {string} */ id, /** @type {string} */ words) => ({ id, type: 'paragraph', text: words });
const image = (/** @type {string} */ id, alt = 'A harbour') => ({ id, type: 'image', alt,
  src: `https://example.org/${id}.png` });
const slots = () => ({ title: 'Slot title', body: 'Slot body', media: image('slot-media'),
  action: { type: 'action', id: 'slot-action', label: 'Slot action', href: 'https://example.org/slot' } });

/** @returns {any[]} */
export const everyBlock = () => [
  { type: 'action', label: 'Tickets', href: 'https://example.org/tickets', style: 'primary' },
  { type: 'button', label: 'Press', href: 'https://example.org/press' },
  { type: 'callout', title: 'Note', text: 'Mind the step', tone: 'info' },
  { type: 'card', slots: slots(), tone: 'info' },
  { type: 'cards', items: [{ title: 'One', text: 'First card' }, { title: 'Two', text: 'Second card' }] },
  { type: 'code', code: 'let a = 1;', lang: 'js' },
  { type: 'columns', columns: [{ blocks: [text('c1', 'Left')] }, { blocks: [text('c2', 'Right')] }] },
  { type: 'divider' }, { type: 'embed', target: 'https://example.org/embed', title: 'A map', caption: 'The way' },
  { type: 'expandable', summary: 'More', blocks: [text('e1', 'Inside'), { id: 'e2', type: 'heading', text: 'Under',
    label: 'Editor name' }, { id: 'e3', type: 'action', label: 'Go', href: 'https://example.org/go' }] },
  { type: 'eyebrow', text: 'News' }, { ...image('f1'), type: 'figure', caption: 'The harbour at dawn' },
  { type: 'form', kind: 'poll', title: 'Your name', questions: [{ id: 'q1', kind: 'text', label: 'Name' }],
    submit: { label: 'Send' } },
  { type: 'gallery', caption: 'Pictures', items: [image('g1', 'First'), image('g2', 'Second')] },
  { type: 'heading', heading: 'A heading', level: 2, label: 'Editor name' },
  { type: 'hero', heading: 'Big', text: 'Under it', slots: slots() }, image('i1'),
  { type: 'link', label: 'Read on', href: 'https://example.org/read' },
  { type: 'list', items: [{ text: 'Milk' }, { text: 'Bread' }] }, { ...image('m1'), type: 'media', caption: 'Media' },
  { type: 'paragraph', content: [{ type: 'text', text: 'Plain and ' }, { type: 'text', text: 'linked',
    marks: [{ type: 'link', href: 'https://example.org/linked' }] }] },
  { type: 'pullquote', text: 'Said twice' }, { type: 'quote', text: 'Said once', attribution: 'Nobody' },
  { type: 'rich-text', content: [{ type: 'text', text: 'Rich' }] },
  { type: 'steps', steps: [{ title: 'Start', blocks: [text('s1', 'Begin here')] }] },
  { type: 'table', columns: ['Day', 'Hours'], rows: [['Monday', '9–16'], ['Sunday', 'Closed']] },
  { type: 'tabs', tabs: [{ label: 'First tab', blocks: [text('t1', 'In the tab')] }] },
  { type: 'text', text: 'Only text' }, { type: 'toc', items: [{ label: 'Top', href: '#top' }] },
  { type: 'video', src: 'https://example.org/v.mp4', poster: 'https://example.org/v.png' },
].map((block, i) => ({ .../** @type {any} */ (block), id: `b${i}` }));

/** A stored page with these blocks, one to a row, and a short section after them. */
export function pageWith(blocks = everyBlock()) {
  const places = Object.fromEntries(blocks.map(({ id }, i) => [id, { area: [i * 2 + 1, 1, i * 2 + 3, 13] }]));
  const section = (/** @type {string} */ id, /** @type {any[]} */ list, /** @type {any} */ at) => ({ type: 'section',
    id, blocks: list, layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: { wide: { cols: 24, ref: true, places: at }, compact: { cols: 8 } } } });
  return { title: 'Every block', content: { sections: [section('all', blocks, places),
    section('later', [text('p', 'Last words')], { p: { area: [1, 1, 3, 13] } })],
  fields: [{ name: 'headline', title: 'Headline', type: 'string' }], values: { headline: 'From a field' },
  seo: { metaTitle: 'Search title' } } };
}
