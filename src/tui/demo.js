/** @type {import('../model/types.js').Section} */
export const demoSection = {
  type: 'section',
  id: 'Trail guide',
  blocks: [
    { id: 'title', type: 'heading', heading: 'The ridge trail', binding: { field: 'title' } },
    { id: 'summary', type: 'text', text: 'A field guide to the high country.' },
    { id: 'map', type: 'figure', caption: 'Route map' },
    { id: 'notes', type: 'text', text: 'Start at the trailhead. Follow the markers to the overlook.' },
    { id: 'checklist', type: 'text', text: 'Pack a map, water and an extra layer.' },
  ],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: {
        cols: 24,
        ref: true,
        places: {
          title: { area: [1, 1, 5, 15] },
          summary: { area: [5, 1, 9, 15] },
          map: { area: [1, 15, 9, 25] },
          notes: { area: [9, 1, 14, 15] },
          checklist: { area: [9, 15, 14, 25] },
        },
      },
      compact: { cols: 8 },
    },
    relations: [],
  },
};

/** @type {NonNullable<Parameters<typeof import('./app.js').createEditor>[1]>} */
export const demoOptions = {
  selected: 'title',
  schema: { type: 'guide', fields: [
    { name: 'title', type: 'string', title: 'Title' },
    { name: 'intro', type: 'text', title: 'Introduction' },
  ] },
  doc: { title: 'The ridge trail', intro: 'A field guide to the high country.' },
};
