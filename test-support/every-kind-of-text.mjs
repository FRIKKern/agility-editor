// A page with every kind of text the canvas has: a title, a paragraph, a picture's caption, a button's words, a heading
// and a quote, and a line without words. Last two paragraphs that the same field fills: they aren't written in here.
import { startPage } from '../scripts/lib/start-page.mjs';

/** Which block a text is in. @type {Record<string, string>} */
export const TEXTS = { title: 'h1', paragraph: 'p1', caption: 'img', 'button words': 'a1', heading: 'h2', quote: 'q1' };
/** In the order they stand on the page. */
export const KINDS = Object.keys(TEXTS);
export const FIELD = 'ingress';
/** The step that gives the field another value, as Details makes it. @param {any} editor @param {string} value */
export const fieldChange = ({ values, section }, value) => ({ op: 'field-value', name: FIELD,
  id: section.blocks.find((/** @type {any} */ at) => at.binding?.field === FIELD).id,
  before: { value: values[FIELD] }, after: { value } });
/** @param {boolean} [article] else nothing can be added below a text by itself */
export function pageOfTexts(article = true) {
  const section = startPage(), { wide, compact } = /** @type {any} */ (section.layout.frames);
  /** @type {any[]} */ const more = [{ type: 'heading', id: 'h2', level: 2, heading: 'A part' },
    { type: 'quote', id: 'q1', text: 'Said' }, { type: 'divider', id: 'd1' },
    ...['f1', 'f2'].map((id) => ({ type: 'paragraph', id, binding: { field: FIELD } }))];
  section.layout.article = article;
  section.blocks.push(...more);
  more.forEach(({ id }, i) => {
    wide.places[id] = { area: [20 + i, 5, 21 + i, 21] };
    if (compact.places) compact.places[id] = { area: [40 + i, 1, 41 + i, 9] };
  });
  return { section, fields: [{ name: FIELD, title: 'Ingress', type: 'string' }], values: { [FIELD]: 'Value' } };
}

