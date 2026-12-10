import { typeName } from '../model/block-type-name.js';
import { createChromeButton } from './button.js';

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

/** @param {Document} doc @param {string} blockName @param {unknown} type @param {() => void} show */
export function createShowButton(doc, blockName, type, show) {
  const { label, name } = showLabels(blockName, type);
  const button = createChromeButton(doc, name, show);
  button.slot.textContent = label;
  button.slot.setAttribute('aria-label', name);
  button.slot.title = name;
  button.slot.style.cssText = 'box-sizing: border-box; max-width: 100%; height: auto;'
    + ' min-height: var(--bark-button-height); padding-block: var(--ui-spacing, 0.25rem); white-space: normal;'
    + ' overflow-wrap: anywhere; text-align: start;';
  return button;
}
