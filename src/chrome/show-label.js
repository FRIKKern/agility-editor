import { typeName } from '../model/block-type-name.js';

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
/** The longest block name a Show button reads out as it is, in graphemes. */
export const SHOW_NAME_MAX = 24;

/**
 * What a Differences row's Show button says, one rule for Email and Terminal. A short block name reads on the button
 * as it is: "Show Figure", "Show Return to the top". A longer one, a block's own words, reads as its type, "Show
 * Paragraph", and keeps the words in the accessible name, which starts with the visible label.
 * @param {string} name the block's name as its row shows it @param {unknown} type the block's type
 * @returns {{ label: string, name: string }}
 */
export function showLabels(name, type) {
  const short = Array.from(GRAPHEMES.segment(name)).length <= SHOW_NAME_MAX;
  const label = `Show ${short ? name : typeName(type)}`;
  return { label, name: short ? `${label} on the Web canvas` : `${label} “${name}” on the Web canvas` };
}
