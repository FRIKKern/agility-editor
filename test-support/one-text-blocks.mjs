// The pages the one-text cases start from, as blocks, and any list of paragraphs as the blocks it is saved as.
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { ABOVE, BELOW, HEAD, runsOf, textOf } from './one-text-judge.mjs';

/** A page of these blocks, one below the other in the article's column. `phone` is a layout the author arranged for
 * narrow windows: each block's rows and columns there, by its id.
 * @param {any[]} blocks @param {Record<string, number[]>} [phone] */
export function pageOf(blocks, phone) {
  /** @type {Record<string, { area: number[], focal?: number[] }>} */ const places = {};
  let row = 1;
  for (const block of blocks) {
    const rows = block.src ? 4 : 2;
    places[block.id] = { area: [row, 5, row + rows, 21], ...(block.src && { focal: [0.5, 0.5] }) };
    row += rows;
  }
  const compact = phone && { cols: 8, pin: { by: 'owner', reason: 'Arranged by hand.' },
    places: Object.fromEntries(Object.entries(phone).map(([id, area]) => [id, { area }])) };
  return { type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true,
    compactOrder: phone ? 'separate' : 'article', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places }, ...(compact && { compact }) }, relations: [] } };
}
export const heading = { id: 'h1', type: 'heading', level: 1, heading: HEAD };
/** The target paragraph with one above and one below. An empty one is not on the page until it is opened.
 * @param {any} target its words, or its fields */
export const between = (target) => [heading, { id: 'above', type: 'paragraph', text: ABOVE },
  ...target ? [{ id: 'target', type: 'paragraph', ...(typeof target === 'string' ? { text: target } : target) }] : [],
  { id: 'below', type: 'paragraph', text: BELOW }];

/** The blocks a page of these paragraphs is saved as. @param {import('./one-text-judge.mjs').Unit[]} units */
export const blocksOf = (units) => units.map((unit, i) => unit.kind === 'heading' ? { ...heading } : {
  id: `p${i}`, type: 'paragraph', ...runsOf(unit).some((run) => run.italic || run.href)
    ? { content: portableParagraph(runsOf(unit)) } : { text: textOf(unit) } });
