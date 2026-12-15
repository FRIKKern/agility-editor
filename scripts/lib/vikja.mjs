// A real standalone draft. Every visible passage uses the same block and place ops as the rest of the editor.
const row = (...runs) => ({ runs: runs.map(run => typeof run === 'string' ? { text: run } : run) });
const passage = (...blocks) => ({ type: 'passage', blocks });

export function vikja() {
  const blocks = [
    { id: 'place', type: 'paragraph', text: 'Balestrand, Norway' },
    { id: 'h1', type: 'heading', level: 1, heading: 'A slower north.' },
    { id: 'p1', type: 'paragraph', text: 'Twelve rooms and a wood-fired sauna on the Sognefjord.' },
    { id: 'house', type: 'heading', level: 2, heading: 'At the house' },
    { id: 'story', type: 'paragraph', text: passage(
      row('Our ', { text: 'twelve rooms', bold: true }, ' face the water. Watch the first ferry cross the fjord '
        + 'from a window seat in the old timber house.'),
      row('Each room has a deep bath, linen sheets and a wool blanket woven just across the water.'),
      row({ text: 'Breakfast', bold: true }, ' starts at eight. We bake rye bread before dawn and serve it warm '
        + 'with brown cheese and plum jam.'),
      row('On early mornings we’ll pack a basket for the ', { text: 'walk to the quay', href: '#visit' }, '.'),
    ) },
    { id: 'visit', type: 'heading', level: 2, heading: 'Getting here' },
    { id: 'directions', type: 'paragraph', text: 'Five minutes on foot from Balestrand quay. Follow the water '
      + 'west to the little boathouse. We’ll meet you at the garden gate.' },
  ];
  const frame = (cols, areas) => ({
    cols, ...(cols === 24 ? { ref: true } : { pin: { by: 'owner', reason: 'Read down the page.' } }),
    places: Object.fromEntries(blocks.map(({ id }, i) => [id, { area: areas[i] }])),
  });
  return { type: 'section', id: 'vikja', blocks, layout: {
    mode: 'place', grid: { row: 'token:row.s', gap: 'token:gap.m' }, relations: [],
    frames: {
      wide: frame(24, [[1, 2, 2, 19], [2, 2, 3, 22], [3, 2, 4, 21], [4, 2, 5, 9], [4, 9, 5, 24],
        [5, 2, 6, 9], [5, 9, 6, 24]]),
      compact: frame(8, blocks.map((_, i) => [i + 1, 1, i + 2, 9])),
    },
  } };
}
