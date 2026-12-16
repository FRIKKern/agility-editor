import { admitComposition, claimBuiltInDoor } from './composition-admission.js';

/** @typedef {import('./composition-admission.js').Member} Member */

/** The ids in use, built-ins first; a third-party composition may not take one. @type {string[]} */
const IDS = [];
// Claimed before any built-in is admitted, so the door that skips the field rule is this module's alone.
const builtIn = claimBuiltInDoor();

/** A figure over its label, 7 tracks wide. @param {string} key @param {string} title @param {number} col
 * @returns {Member} */
const metric = (key, title, col) => ({
  key, block: { type: 'callout', tone: 'metric', title, text: 'Say what this figure counts' },
  wide: [1, col, 2, col + 7],
});

/** One block, one row, `cols` tracks wide from the page's left edge; its words say what to write.
 * @param {string} id @param {string} title @param {Member['block']} block @param {number} cols */
const basic = (id, title, block, cols) =>
  composition(id, title, 'normal', [{ key: 'block', block, wide: [1, 1, 2, cols + 1] }], 'basics');

// An Optional field (a caption, a callout title, an attribution) starts empty: words left in it would publish.
// Picker order: the one-block basics, then the layouts. One row per block; content grows it. A block across several
// rows leaves a spare row only it covers, which takes its extra height on /live and keeps the others together.
export const COMPOSITIONS = [
  basic('heading', 'Heading', { type: 'heading', heading: 'Write a heading', level: 2 }, 20),
  basic('paragraph', 'Paragraph', { type: 'paragraph', text: 'Write a paragraph.' }, 16),
  basic('image', 'Image', { type: 'figure', caption: '' }, 11),
  basic('quote', 'Quote', { type: 'quote', text: 'Add a quotation', attribution: '' }, 16),
  basic('action', 'Action', { type: 'action', label: 'Name this link', href: 'https://example.com/' }, 8),
  // A Hero is the page's lead: its parts' tone draws them so (block-words.js). Its title is the level-1 heading when
  // it comes first; below another heading it is inserted at level 2 (block-templates.js), so the outline stays true.
  composition('hero', 'Hero', 'high', [
    { key: 'title', block: { type: 'heading', heading: 'Introduce your page', level: 1, tone: 'lead' },
      wide: [1, 1, 2, 21] },
    { key: 'intro', block: { type: 'paragraph', text: 'Explain what readers will find here.', tone: 'lead' },
      wide: [2, 1, 3, 17] },
    { key: 'action', block: { type: 'action', label: 'Name this link', href: 'https://example.com/', tone: 'lead' },
      wide: [3, 1, 4, 9] },
  ]),
  composition('split-feature', 'Split feature', 'normal', [
    { key: 'title', block: { type: 'heading', heading: 'Feature title', level: 2 }, wide: [1, 1, 2, 11] },
    { key: 'detail', block: { type: 'paragraph', text: 'Describe the feature.' }, wide: [2, 1, 3, 11] },
    { key: 'media', block: { type: 'figure', caption: '' }, wide: [1, 12, 4, 23] },
  ]),
  composition('callout-card', 'Callout card', 'normal', [
    { key: 'message', block: { type: 'callout', title: '', text: 'Add a key detail.' }, wide: [1, 1, 2, 15] },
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
  // A form names itself: its own title and intro are its words, edited in place like any block's.
  composition('form-group', 'Form group', 'normal', [
    { key: 'form', block: { type: 'form', kind: 'questionnaire', title: 'Form title', intro: 'Add form instructions.' },
      wide: [1, 1, 2, 17] },
  ]),
];

/** Built-ins are admitted like any composition (composition-admission.js); one that fails stops the editor loading.
 * Their field values are held to the full rules by test, so loading needs no URL parser (an embed may load bare):
 * the door that skips that rule is claimed once, above, and no other caller can claim or pass an option for it.
 * @param {string} id @param {string} title @param {'normal' | 'high'} priority
 * @param {Member[]} members @param {'basics' | 'layouts'} [group]
 */
function composition(id, title, priority, members, group = 'layouts') {
  const result = builtIn({ id, title, priority, group, members }, { taken: IDS });
  if (result.ok === false) throw new TypeError(`The ${id} template is refused: ${result.findings[0].message}`);
  IDS.push(id);
  return result.composition;
}

/** The door for a third-party composition: admitted, it lands through instantiateTemplate like a built-in.
 * @param {unknown} input */
export const admitBlockTemplate = (input) => admitComposition(input, { taken: IDS });
