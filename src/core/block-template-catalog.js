/** @import { Area, Block } from '../model/types.js' */
/** @import { FieldSchema } from '../model/binding.js' */
/** @typedef {{ block: string, field: FieldSchema, initialValue: string }} TemplateField */
/** @typedef {{ key: string, block: Omit<Block, 'id'> & { type: string }, wide: Area }} Member */

const COMPACT_COLS = 8;

/** A figure over its label, 7 tracks wide. @param {string} key @param {string} title @param {number} col
 * @returns {Member} */
const metric = (key, title, col) => ({
  key, block: { type: 'callout', tone: 'metric', title, text: 'Say what this figure counts' },
  wide: [1, col, 2, col + 7],
});

// One row per block; content grows it. A spare row by a tall block keeps the others together.
export const COMPOSITIONS = [
  composition('hero', 'Hero', 'high', [
    { key: 'title', block: { type: 'heading', text: 'Introduce your page', level: 2 }, wide: [1, 1, 2, 21] },
    { key: 'intro', block: { type: 'paragraph', text: 'Explain what readers will find here.' }, wide: [2, 1, 3, 17] },
    { key: 'action', block: { type: 'action', label: 'Learn more', href: 'https://example.com/' },
      wide: [3, 1, 4, 9] },
  ]),
  composition('split-feature', 'Split feature', 'normal', [
    { key: 'title', block: { type: 'heading', text: 'Feature title', level: 2 }, wide: [1, 1, 2, 11] },
    { key: 'detail', block: { type: 'paragraph', text: 'Describe the feature.' }, wide: [2, 1, 3, 11] },
    { key: 'media', block: { type: 'figure', caption: 'Add a feature image' }, wide: [1, 12, 4, 23] },
  ]),
  composition('callout-card', 'Callout card', 'normal', [
    { key: 'message', block: { type: 'callout', title: 'Take note', text: 'Add a key detail.' }, wide: [1, 1, 2, 15] },
  ]),
  composition('metric-strip', 'Metric strip', 'normal', [
    metric('first', '00%', 1),
    metric('second', '0 min', 8),
    metric('third', '00', 15),
  ]),
  composition('list', 'List', 'normal', [
    { key: 'items', block: { type: 'list', items: ['First point', 'Second point', 'Third point'] },
      wide: [1, 1, 2, 15] },
  ]),
  composition('bound-form-group', 'Bound form group', 'normal', [
    { key: 'title', block: { type: 'heading', text: 'Form title', level: 2 }, wide: [1, 1, 2, 17] },
    { key: 'instructions', block: { type: 'paragraph', text: 'Add form instructions.' }, wide: [2, 1, 3, 17] },
    { key: 'form', block: { type: 'form', kind: 'questionnaire' }, wide: [3, 1, 4, 17] },
  ], [
    { block: 'title', field: { name: 'title', type: 'string', title: 'Form title' }, initialValue: 'Form title' },
    {
      block: 'instructions',
      field: { name: 'instructions', type: 'text', title: 'Form instructions' },
      initialValue: 'Add form instructions.',
    },
  ]),
];

function freezeMetadata(/** @type {object} */ value) {
  for (const entry of Object.values(value)) if (entry && typeof entry === 'object') freezeMetadata(entry);
  Object.freeze(value);
}

/** @param {string} id @param {string} title @param {'normal' | 'high'} priority
 * @param {Member[]} members @param {TemplateField[]} [fields]
 */
function composition(id, title, priority, members, fields) {
  let row = 1;
  const compact = members.map(({ wide: [top, , bottom] }) =>
    /** @type {Area} */ ([row, 1, row += bottom - top, COMPACT_COLS + 1]));
  const defaultSize = {
    wide: {
      rows: Math.max(...members.map(({ wide }) => wide[2])) - 1,
      cols: Math.max(...members.map(({ wide }) => wide[3])) - 1,
    },
    compact: { rows: row - 1, cols: COMPACT_COLS },
  };
  const metadata = { id, title, defaultSize, keepTogether: true, priority, ...(fields && { fields }) };
  freezeMetadata(metadata);
  const stems = members.map(({ key }) => `${id}-${key}`);
  return { metadata, members, stems, areas: { wide: members.map(({ wide }) => wide), compact } };
}
