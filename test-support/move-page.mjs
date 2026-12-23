// An article with a block of each kind that the panel's line has something of its own for, to move up and down.

/** Each block has a line of its own. @returns {any} */
export function movePage() {
  const blocks = [{ id: 'h1', type: 'heading', level: 1, heading: 'Warm water' },
    { id: 'p1', type: 'paragraph', text: 'The harbour gives it.' },
    { id: 'img', type: 'figure', src: '/pier.png', alt: 'The pier', caption: 'The pier' },
    { id: 'a1', type: 'action', label: 'Read more', href: '#top' },
    { id: 'p2', type: 'paragraph', text: 'The engine takes it in.' }];
  const places = (/** @type {number} */ left, /** @type {number} */ right) =>
    Object.fromEntries(blocks.map(({ id }, i) => [id, { area: [1 + i * 4, left, 5 + i * 4, right] }]));
  return { type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true, compactOrder: 'article',
    relations: [], grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places: places(5, 21) },
      compact: { cols: 8, pin: { by: 'owner', reason: 'In reading order.' }, places: places(1, 9) } } } };
}
