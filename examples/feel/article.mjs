// The example page: a short article with a title, a picture, a quote and a list. The words and the place are made up,
// and the picture is drawn by picture.mjs, so nothing here is anybody else's.
export const PICTURE = '/media/feel-lake.jpg';

const BLOCKS = [
  [{ type: 'heading', id: 'title', level: 1, heading: 'A week without a clock' }, 3],
  [{ type: 'paragraph', id: 'lead', text: 'The cabin has one room, one window to the west, and a clock that stopped at '
    + 'ten past four some winter ago. We left it alone. By the third day nobody asked what time it was.' }, 2],
  [{ type: 'figure', id: 'lake', src: PICTURE, width: 1920, height: 1080,
    alt: 'A still lake at dusk. One window is lit in a cabin on the far shore.',
    caption: 'Late evening, or thereabouts. The light stays long after the sun has gone.' }, 4],
  [{ type: 'heading', id: 'light', level: 2, heading: 'Reading the light' }, 2],
  [{ type: 'paragraph', id: 'morning', text: 'In the morning it comes in low over the water and finds the table first, '
    + 'then the stove, then the bed. You learn to read it. When it reaches the coffee pot, somebody should be up. When '
    + 'it leaves the doorstep, the wood has to be in.' }, 2],
  [{ type: 'quote', id: 'quote', text: 'The fish don’t know it’s Tuesday.', attribution: 'Written in the cabin book' }, 3],
  [{ type: 'paragraph', id: 'days', text: 'We rowed when it was calm and read when it rained. Supper came when someone '
    + 'was hungry enough to peel the potatoes.' }, 2],
  [{ type: 'heading', id: 'bring', level: 2, heading: 'What to bring' }, 2],
  [{ type: 'list', id: 'list', items: ['Two pairs of wool socks. One is always wet.', 'A book you have read before.',
    'Matches, in a jar with a tight lid.', 'Coffee for one day more than you plan to stay.'] }, 3],
  [{ type: 'paragraph', id: 'end', text: 'On the last evening we wound the clock, mostly to hear it. It ran for an hour. '
    + 'Then it stopped again, at ten past four.' }, 2],
];

/** A new copy each time. */
export function article() {
  const places = (/** @type {number} */ from, /** @type {number} */ to) => {
    let row = 1;
    return Object.fromEntries(BLOCKS.map(([{ id }, high]) => [id, { area: [row, from, row += high, to] }]));
  };
  return structuredClone({
    type: 'section', id: 's1', blocks: BLOCKS.map(([block]) => block),
    layout: {
      mode: 'place', article: true, compactOrder: 'article', relations: [],
      grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: {
        wide: { cols: 24, ref: true, places: places(5, 21) },
        compact: { cols: 8, pin: { by: 'owner', reason: 'Stack the blocks in reading order.' }, places: places(1, 9) },
      },
    },
  });
}
