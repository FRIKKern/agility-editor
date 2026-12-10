import { shortLabel } from '../model/short-label.js';

/** The longest block name a Show button reads out as it is, in graphemes; a longer one is cut short at a word. */
export const SHOW_NAME_MAX = 24;

/** A block's name cut short as its Show button cuts it, also for a row that lists several. @param {string} name */
export const shortShowName = (name) => shortLabel(name.replace(/\s+/g, ' ').trim(), SHOW_NAME_MAX);

/**
 * What a Differences row's Show button says, one rule for Email and Terminal: the name its row shows, so the button
 * and the row name one block alike. A short name reads as it is, "Show Figure"; a longer one, a block's own words, is
 * cut short at a word, "Show The Old Library, side…", by the rule every short label follows (short-label.js). The
 * accessible name holds the whole name, and starts with the visible label up to its cut.
 * @param {string} name the block's name as its row shows it @returns {{ label: string, name: string }}
 */
export function showLabels(name) {
  return { label: `Show ${shortShowName(name)}`, name: `Show ${name.replace(/\s+/g, ' ').trim()} on the Web canvas` };
}
