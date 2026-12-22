// A long article for the browser tests: a title, then ten parts of a heading, four paragraphs and a list, about 1,540
// words and as many windows tall as a real one. All words are made up.
import { startPage } from '../scripts/lib/start-page.mjs';

export const PARTS = 10;
const WORDS = 'The ferry leaves from the old pier at seven, and those who wait know each other by their coats. '
  + 'Someone has brought bread, someone else a dog that wants to see everything twice.';
const LINES = ['Bring a warm jacket', 'Buy the ticket on board', 'The last boat goes at nine'];

/** The article's section; paragraph 3 of part n is `p<n>-3`. @param {number} [parts] */
export function longArticle(parts = PARTS) {
  const section = startPage();
  const blocks = [
    { id: 'title', type: 'heading', level: 1, heading: 'Seven islands before supper' },
    ...Array.from({ length: parts }, (_, i) => i + 1).flatMap((part) => [
      { id: `h${part}`, type: 'heading', level: 2, heading: `Island number ${part}` },
      ...[1, 2, 3, 4].map((n) => ({ id: `p${part}-${n}`, type: 'paragraph', text: `${part}.${n} ${WORDS}` })),
      { id: `l${part}`, type: 'list', items: LINES },
    ]),
  ];
  section.blocks = /** @type {typeof section.blocks} */ (blocks);
  for (const [name, from, to] of /** @type {const} */ ([['wide', 5, 21], ['compact', 1, 9]])) {
    section.layout.frames[name].places = Object.fromEntries(blocks.map(({ id }, i) =>
      [id, { area: /** @type {[number, number, number, number]} */ ([i + 1, from, i + 2, to]) }]));
  }
  return section;
}
