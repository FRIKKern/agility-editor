// A synthetic rich page for reader-side checks: a Hero, a captioned SVG image beside a heading, a list with nested and
// task items, three metrics side by side, a callout, a quote and Actions of every link kind (absolute, in-page,
// relative, page top and none yet). Every word and address is made up.

const WIDE = {
  head: [1, 2, 4, 16], intro: [4, 2, 6, 16], read: [6, 2, 8, 8], also: [6, 9, 8, 15],
  pic: [8, 2, 14, 12], plots: [8, 13, 10, 24], items: [14, 2, 18, 12], tasks: [18, 2, 20, 12],
  m1: [20, 2, 22, 9], m2: [20, 9, 22, 16], m3: [20, 16, 22, 24], note: [22, 2, 24, 12],
  quote: [24, 2, 26, 12], specs: [26, 2, 28, 8], past: [26, 9, 28, 15], top: [28, 2, 30, 8], soon: [28, 9, 30, 15],
  logo: [30, 2, 34, 8],
};

/** @returns {{ type: 'section', id: string, blocks: any[], layout: any }} */
export function richLetterSection() {
  const blocks = [
    { id: 'head', type: 'heading', level: 1, tone: 'lead', heading: 'The Allotment Letter' },
    { id: 'intro', type: 'paragraph', tone: 'lead', text: 'Seed swaps, a new compost bay and a frost-free week.' },
    { id: 'read', type: 'action', tone: 'lead', label: 'Read the full issue', href: 'https://example.com/letter' },
    { id: 'also', type: 'action', label: 'Add to calendar', href: 'https://example.com/swap.ics' },
    { id: 'pic', type: 'image', src: 'https://example.com/beds.svg', alt: '', caption: 'The east beds on Monday.' },
    { id: 'plots', type: 'heading', level: 2, heading: 'This month on the plots', anchor: 'plots' },
    { id: 'items', type: 'list', items: [
      'Seed swap on Saturday',
      { text: 'Compost bay B is open', children: [{ type: 'list', items: ['Greens only', 'No cooked food'] }] },
      'Water butts are back on'] },
    { id: 'tasks', type: 'list', task: true, items: [{ text: 'Label your trays', checked: true }, 'Bring a pot'] },
    { id: 'm1', type: 'callout', tone: 'metric', title: '42', text: 'plots tended' },
    { id: 'm2', type: 'callout', tone: 'metric', title: '3.1 t', text: 'compost made' },
    { id: 'm3', type: 'callout', tone: 'metric', title: '18', text: 'new members' },
    { id: 'note', type: 'callout', title: 'Tool library', text: 'Borrow a spade for a week, free.' },
    { id: 'quote', type: 'quote', text: 'The beans came up faster than the committee.', attribution: 'Plot 12' },
    { id: 'specs', type: 'action', label: 'See the plots', href: '#plots' },
    { id: 'past', type: 'action', label: 'Past letters', href: '/letters' },
    { id: 'top', type: 'action', label: 'Back to the top', href: '#letter' },
    { id: 'soon', type: 'action', label: 'Directions', href: '' },
    { id: 'logo', type: 'image', src: 'https://example.com/logo.svg?v=2', alt: 'Our logo, redrawn' },
  ];
  const places = Object.fromEntries(Object.entries(WIDE).map(([id, area]) => [id, { area }]));
  return {
    type: 'section', id: 'letter', blocks,
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 24, ref: true, places } }, relations: [] },
  };
}
